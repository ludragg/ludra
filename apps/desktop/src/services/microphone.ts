import { GtcrnWorkletNode, loadGtcrn } from "@sapphi-red/web-noise-suppressor";
import gtcrnWasm from "@sapphi-red/web-noise-suppressor/gtcrn.wasm?url";
import gtcrnWorklet from "@sapphi-red/web-noise-suppressor/gtcrnWorklet.js?url";
import { detach, onDeviceChange } from "@/services/audio-devices";
import { preferences } from "@/stores/preferences.svelte";

const sampleRate = 48000;
const floorDb = -60;
const gateHold = 250;

const suppressorLatency = 1530 / sampleRate;
const untouched = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };

let gtcrn: Promise<ArrayBuffer> | null = null;

export function levelPercent(rms: number): number {
  if (rms <= 0) {
    return 0;
  }
  const db = 20 * Math.log10(rms);
  return Math.max(0, Math.min(100, ((db - floorDb) / -floorDb) * 100));
}

function thresholdFor(sensitivity: number): number {
  return sensitivity > 0 ? 10 ** (((sensitivity / 100) * -floorDb + floorDb) / 20) : 0;
}

export function suppressionStrength(): number {
  return preferences.values.suppression ? preferences.values.suppressionLevel : 0;
}

async function capture(): Promise<MediaStream> {
  const { inputDevice } = preferences.values;
  if (inputDevice) {
    const chosen = await navigator.mediaDevices
      .getUserMedia({ audio: { ...untouched, deviceId: { exact: inputDevice } } })
      .catch((cause: DOMException) => {
        if (cause.name === "NotAllowedError") {
          throw cause;
        }
        return null;
      });
    if (chosen) {
      return chosen;
    }
  }
  return navigator.mediaDevices.getUserMedia({ audio: untouched });
}

export class Microphone {
  readonly context = new AudioContext({ sampleRate });
  readonly track: MediaStreamTrack;

  #stream: MediaStream;
  #source: MediaStreamAudioSourceNode;
  #dry = this.context.createGain();
  #alignment = this.context.createDelay(0.05);
  #wet = this.context.createGain();
  #volume = this.context.createGain();
  #gate = this.context.createGain();
  #analyser = this.context.createAnalyser();
  #buffer: Float32Array<ArrayBuffer>;
  #suppressor: GtcrnWorkletNode | null = null;
  #suppressorPending: Promise<GtcrnWorkletNode> | null = null;
  #suppressionGeneration = 0;
  #wantedSuppression = 0;
  #idle = false;
  #threshold = 0;
  #gateTimer: number;
  #open = true;
  #attempt = 0;
  #closed = false;
  #unwatch: () => void;

  private constructor(stream: MediaStream) {
    detach(this.context);
    this.#unwatch = onDeviceChange(() => this.reopen());
    this.#stream = stream;
    this.#source = this.context.createMediaStreamSource(stream);
    this.#buffer = new Float32Array(this.#analyser.fftSize);

    for (const node of [this.#dry, this.#wet, this.#volume, this.#gate]) {
      node.channelCount = 1;
      node.channelCountMode = "explicit";
      node.channelInterpretation = "discrete";
    }

    const destination = this.context.createMediaStreamDestination();
    destination.channelCount = 1;
    this.#source.connect(this.#alignment).connect(this.#dry).connect(this.#volume);
    this.#wet.connect(this.#volume);
    this.#volume.connect(this.#analyser);
    this.#volume.connect(this.#gate).connect(destination);
    this.track = destination.stream.getAudioTracks()[0];

    let openUntil = 0;
    this.#gateTimer = window.setInterval(() => {
      const now = performance.now();
      if (this.level() > this.#threshold) {
        openUntil = now + gateHold;
      }
      const open = this.#threshold === 0 || now < openUntil;
      if (open !== this.#open) {
        this.#open = open;
        this.#gate.gain.setTargetAtTime(open ? 1 : 0, this.context.currentTime, open ? 0.005 : 0.05);
      }
    }, 20);
  }

  static async open(idle = false): Promise<Microphone> {
    const microphone = new Microphone(await capture());
    microphone.#idle = idle;
    try {
      microphone.setVolume(preferences.values.inputVolume);
      microphone.setSensitivity(preferences.values.sensitivity);
      await microphone.setSuppression(suppressionStrength());
    } catch (cause) {
      microphone.close();
      throw cause;
    }
    return microphone;
  }

  get transmitting(): boolean {
    return this.#open;
  }

  get threshold(): number {
    return this.#threshold;
  }

  level(): number {
    this.#analyser.getFloatTimeDomainData(this.#buffer);
    let sum = 0;
    for (const sample of this.#buffer) {
      sum += sample * sample;
    }
    return Math.sqrt(sum / this.#buffer.length);
  }

  async reopen() {
    const attempt = ++this.#attempt;
    this.#stream.getTracks().forEach((track) => track.stop());
    const stream = await capture().catch(() => null);
    if (!stream) {
      return;
    }
    if (attempt !== this.#attempt || this.#closed) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    this.#source.disconnect();
    this.#stream = stream;
    this.#source = this.context.createMediaStreamSource(stream);
    this.#source.connect(this.#alignment);
    if (this.#suppressor) {
      this.#source.connect(this.#suppressor);
    }
  }

  setVolume(percent: number) {
    this.#volume.gain.value = percent / 100;
  }

  setSensitivity(percent: number) {
    this.#threshold = thresholdFor(percent);
  }

  async setSuppression(percent: number) {
    this.#wantedSuppression = percent;
    await this.#applySuppression();
  }

  setIdle(idle: boolean) {
    if (this.#idle !== idle) {
      this.#idle = idle;
      void this.#applySuppression();
    }
  }

  async #applySuppression() {
    const generation = ++this.#suppressionGeneration;
    let strength = this.#idle ? 0 : this.#wantedSuppression / 100;
    if (strength > 0) {
      const ready = await this.#ensureSuppressor().then(
        () => true,
        () => false,
      );
      if (!ready) {
        strength = 0;
      }
    }
    if (generation !== this.#suppressionGeneration || this.#closed) {
      return;
    }
    if (strength === 0) {
      this.#dropSuppressor();
    }
    this.#wet.gain.value = strength;
    this.#dry.gain.value = 1 - strength;
    this.#alignment.delayTime.value = strength > 0 ? suppressorLatency : 0;
  }

  #ensureSuppressor(): Promise<GtcrnWorkletNode> {
    if (this.#suppressor) {
      return Promise.resolve(this.#suppressor);
    }
    if (!this.#suppressorPending) {
      const pending: Promise<GtcrnWorkletNode> = this.#createSuppressor().then(
        (node) => {
          if (this.#suppressorPending !== pending || this.#closed) {
            node.disconnect();
            node.destroy();
            throw new Error("suppressor dropped");
          }
          this.#source.connect(node);
          this.#suppressor = node;
          this.#suppressorPending = null;
          return node;
        },
        (cause) => {
          if (this.#suppressorPending === pending) {
            this.#suppressorPending = null;
          }
          throw cause;
        },
      );
      this.#suppressorPending = pending;
    }
    return this.#suppressorPending;
  }

  #dropSuppressor() {
    this.#suppressorPending = null;
    const node = this.#suppressor;
    if (!node) {
      return;
    }
    this.#suppressor = null;
    this.#source.disconnect(node);
    node.disconnect();
    node.destroy();
  }

  setEnabled(enabled: boolean) {
    this.track.enabled = enabled;
  }

  close() {
    this.#closed = true;
    this.#unwatch();
    window.clearInterval(this.#gateTimer);
    this.#suppressorPending = null;
    this.#suppressor?.destroy();
    for (const track of [...this.#stream.getTracks(), this.track]) {
      track.stop();
    }
    this.context.close();
  }

  async #createSuppressor(): Promise<GtcrnWorkletNode> {
    gtcrn ??= loadGtcrn({ url: gtcrnWasm }).catch((cause) => {
      gtcrn = null;
      throw cause;
    });
    const wasmBinary = await gtcrn;
    await this.context.audioWorklet.addModule(gtcrnWorklet);

    const node = new GtcrnWorkletNode(this.context, { maxChannels: 1, wasmBinary });
    node.connect(this.#wet);
    return node;
  }
}
