import type { IceServer } from "@/protocol/ludra/v1/models_pb";
import { SignalKind } from "@/protocol/ludra/v1/models_pb";
import { onDeviceChange, route } from "@/services/audio-devices";
import { acquireOutput, releaseOutput, useOutputDevice } from "@/services/audio-output";
import { BitrateGuard } from "@/services/bitrate-guard";
import { cameraCarrier, cameraEncoding } from "@/services/camera";
import {
  applyScreenEncoding,
  preferScreenCodecs,
  tuneVideoBitrate,
  verifyScreenEncoder,
  type ScreenQuality,
} from "@/services/screen";
import { createLimiter, volumeGain } from "@/services/volume-boost";

const encoderCheckEvery = 5000;
const restartDelay = 1500;
const restartGap = 15_000;
const recoverAfter = 4000;
const giveUpAfter = 30_000;
const switchTimeout = 20_000;

const hiddenAddress = "0.0.0.0";

function iceUfrag(sdp: string | undefined): string | null {
  return /^a=ice-ufrag:(\S+)/m.exec(sdp ?? "")?.[1] ?? null;
}

function fingerprint(sdp: string | undefined): string | null {
  return /^a=fingerprint:(.+)$/m.exec(sdp ?? "")?.[1].trim() ?? null;
}

function isHost(candidate: string): boolean {
  return candidate.includes(" typ host");
}

function scrubCandidate(candidate: string): string {
  return candidate.replace(/ raddr \S+ rport \d+/, ` raddr ${hiddenAddress} rport 0`);
}

function scrubLine(line: string): string {
  if (line.startsWith("a=candidate:")) {
    return scrubCandidate(line);
  }
  if (line.startsWith("c=IN IP")) {
    return `c=IN IP4 ${hiddenAddress}`;
  }
  if (line.startsWith("a=rtcp:")) {
    return line.replace(/ IN IP\d \S+$/, ` IN IP4 ${hiddenAddress}`);
  }
  return line;
}

export function describe(description: RTCSessionDescriptionInit | null): string {
  const sdp = (description?.sdp ?? "")
    .split("\r\n")
    .filter((line) => !(line.startsWith("a=candidate:") && isHost(line)))
    .map(scrubLine)
    .join("\r\n");
  return JSON.stringify({ type: description?.type, sdp });
}

export class PeerLink {
  onSignal: (kind: SignalKind, payload: string) => void = () => {};
  onConnected: () => void = () => {};
  onFailed: () => void = () => {};
  onLatency: (milliseconds: number) => void = () => {};
  onScreen: (stream: MediaStream | null) => void = () => {};
  onCamera: (stream: MediaStream | null) => void = () => {};
  onStatus: (connecting: boolean) => void = () => {};

  #connection: RTCPeerConnection;
  #iceServers: RTCIceServer[];
  #polite: boolean;
  #direct: boolean;
  #context = acquireOutput();
  #source: MediaStreamAudioSourceNode | null = null;
  #analyser = this.#context.createAnalyser();
  #boost = this.#context.createGain();
  #boosting = false;
  #limiter = createLimiter(this.#context);
  #remote = new Audio();
  #buffer = new Float32Array(this.#analyser.fftSize);
  #pending: RTCIceCandidateInit[] = [];
  #stats: number | undefined;
  #encoderCheck: number | undefined;
  #outputVolume = 1;
  #outputDevice = "";
  #unwatch = onDeviceChange(() => this.#reroute());
  #peerVolume = 1;
  #deafened = false;
  #voice: MediaStream | null = null;
  #screen: MediaStream | null = null;
  #screenAudio: MediaStream | null = null;
  #camera: MediaStream | null = null;
  #streams = new Map<string, MediaStream>();
  #remoteCamera = "";
  #cameraIds = new Set<string>();
  #cameraSender: RTCRtpSender | null = null;
  #cameraWanted = true;
  #cameraTuning: Promise<void> = Promise.resolve();
  #screenSenders: RTCRtpSender[] = [];
  #senderKinds = new Map<RTCRtpSender, string>();
  #screenQuality: ScreenQuality | null = null;
  #guards = new Map<RTCRtpSender, BitrateGuard>();
  #negotiating = false;
  #restartWanted = false;
  #restartTimer: number | undefined;
  #lastRestart = -restartGap;
  #linked = false;
  #switching = false;
  #connecting = true;
  #pair: string | null = null;
  #switchFrom: string | null = null;
  #recoverTimer: number | undefined;
  #giveUpTimer: number | undefined;
  #switchTimer: number | undefined;
  #makingOffer = false;
  #ignoreOffer = false;
  #retired = false;

  constructor(iceServers: IceServer[], track: MediaStreamTrack, polite: boolean, direct: boolean) {
    this.#polite = polite;
    this.#direct = direct;
    this.#iceServers = iceServers.map(({ urls, username, credential }) => ({ urls, username, credential }));
    this.#connection = new RTCPeerConnection({
      iceServers: this.#iceServers,
      iceTransportPolicy: direct ? "all" : "relay",
    });
    this.#connection.addTrack(track, new MediaStream([track]));

    this.#connection.onicecandidate = ({ candidate }) => {
      if (candidate && !isHost(candidate.candidate)) {
        const shared = candidate.toJSON();
        shared.candidate = scrubCandidate(candidate.candidate);
        this.onSignal(SignalKind.CANDIDATE, JSON.stringify(shared));
      }
    };
    this.#connection.onconnectionstatechange = () => this.#stateChanged();
    this.#connection.onnegotiationneeded = () => {
      if (this.#negotiating) {
        this.#renegotiate();
      }
    };
    this.#connection.ontrack = ({ streams, track: remote }) =>
      this.#track(streams[0] ?? new MediaStream([remote]), remote);
  }

  async offer() {
    this.#armGiveUp();
    const offer = await this.#connection.createOffer();
    offer.sdp = tuneVideoBitrate(offer.sdp ?? "");
    await this.#connection.setLocalDescription(offer);
    this.onSignal(SignalKind.OFFER, describe(offer));
  }

  replacedBy(payload: string): boolean {
    const current = fingerprint(this.#connection.remoteDescription?.sdp);
    const incoming = fingerprint((JSON.parse(payload) as RTCSessionDescriptionInit).sdp);
    return !!current && !!incoming && current !== incoming;
  }

  get retired(): boolean {
    return this.#retired;
  }

  retire() {
    this.#retired = true;
    this.onSignal = () => {};
    this.onConnected = () => {};
    this.onFailed = () => {};
    this.onLatency = () => {};
    this.onScreen = () => {};
    this.onCamera = () => {};
    this.onStatus = () => {};
  }

  setDirect(direct: boolean, restart: boolean) {
    if (this.#retired || direct === this.#direct) {
      return;
    }
    this.#direct = direct;
    this.#connection.setConfiguration({ iceServers: this.#iceServers, iceTransportPolicy: direct ? "all" : "relay" });
    if (restart) {
      this.#restartWanted = true;
      this.#beginSwitch();
      this.#scheduleRestart();
    }
  }

  #stateChanged() {
    const state = this.#connection.connectionState;
    if (state === "connected") {
      this.#negotiating = true;
      this.#linked = true;
      window.clearTimeout(this.#recoverTimer);
      window.clearTimeout(this.#giveUpTimer);
      this.#giveUpTimer = undefined;
      this.#emitStatus();
      this.onConnected();
      this.#watchLatency();
      if (this.#connection.getTransceivers().some(({ mid, sender }) => mid === null && sender.track)) {
        this.#renegotiate();
      }
      if (this.#restartWanted) {
        this.#scheduleRestart();
      }
      return;
    }
    if (state !== "disconnected" && state !== "failed") {
      return;
    }
    this.#linked = false;
    this.#emitStatus();
    if (!this.#negotiating) {
      if (state === "failed") {
        this.onFailed();
      }
      return;
    }
    this.#armGiveUp();
    window.clearTimeout(this.#recoverTimer);
    if (state === "failed") {
      this.#recover();
    } else {
      this.#recoverTimer = window.setTimeout(() => this.#recover(), recoverAfter);
    }
  }

  #recover() {
    if (this.#polite || this.#linked || this.#connection.connectionState === "closed") {
      return;
    }
    const wait = this.#lastRestart + restartGap - performance.now();
    if (wait > 0) {
      window.clearTimeout(this.#recoverTimer);
      this.#recoverTimer = window.setTimeout(() => this.#recover(), wait);
      return;
    }
    this.#restartIce();
  }

  #armGiveUp() {
    if (this.#linked || this.#giveUpTimer !== undefined) {
      return;
    }
    this.#giveUpTimer = window.setTimeout(() => {
      this.#giveUpTimer = undefined;
      if (!this.#linked && this.#connection.connectionState !== "closed") {
        this.onFailed();
      }
    }, giveUpAfter);
  }

  #beginSwitch() {
    this.#switching = true;
    this.#switchFrom = this.#pair;
    window.clearTimeout(this.#switchTimer);
    this.#switchTimer = window.setTimeout(() => this.#endSwitch(), switchTimeout);
    this.#emitStatus();
  }

  #endSwitch() {
    window.clearTimeout(this.#switchTimer);
    this.#switching = false;
    this.#emitStatus();
  }

  #emitStatus() {
    const connecting = !this.#linked || this.#switching;
    if (connecting !== this.#connecting) {
      this.#connecting = connecting;
      this.onStatus(connecting);
    }
  }

  #scheduleRestart() {
    window.clearTimeout(this.#restartTimer);
    const wait = Math.max(restartDelay, this.#lastRestart + restartGap - performance.now());
    this.#restartTimer = window.setTimeout(() => this.#restartIce(), wait);
  }

  #restartIce() {
    if (!this.#negotiating || this.#connection.connectionState === "closed") {
      return;
    }
    this.#restartWanted = false;
    this.#lastRestart = performance.now();
    this.#connection.restartIce();
  }

  async receive(kind: SignalKind, payload: string) {
    const data = JSON.parse(payload);
    this.#armGiveUp();

    if (kind === SignalKind.CANDIDATE) {
      if (!this.#connection.remoteDescription) {
        this.#pending.push(data);
        return;
      }
      await this.#connection.addIceCandidate(data).catch((cause) => {
        if (!this.#ignoreOffer) {
          throw cause;
        }
      });
      return;
    }

    const expected = kind === SignalKind.OFFER ? "offer" : kind === SignalKind.ANSWER ? "answer" : null;
    if (!expected || data.type !== expected) {
      return;
    }

    if (kind === SignalKind.OFFER) {
      const collision = this.#makingOffer || this.#connection.signalingState !== "stable";
      this.#ignoreOffer = !this.#polite && collision;
      if (this.#ignoreOffer) {
        return;
      }
      const previous = iceUfrag(this.#connection.remoteDescription?.sdp);
      const next = iceUfrag(data.sdp);
      if (previous && next && previous !== next) {
        this.#beginSwitch();
      }
    }

    await this.#connection.setRemoteDescription(data);
    for (const candidate of this.#pending.splice(0)) {
      await this.#connection.addIceCandidate(candidate);
    }

    if (kind === SignalKind.OFFER) {
      const answer = await this.#connection.createAnswer();
      answer.sdp = tuneVideoBitrate(answer.sdp ?? "");
      await this.#connection.setLocalDescription(answer);
      this.onSignal(SignalKind.ANSWER, describe(this.#connection.localDescription));
    }
    await this.#applyEncoding();
  }

  get screen(): MediaStream | null {
    return this.#screen;
  }

  get screenAudio(): MediaStream | null {
    return this.#screenAudio;
  }

  get camera(): MediaStream | null {
    return this.#camera;
  }

  async setCamera(track: MediaStreamTrack | null) {
    if (this.#cameraSender) {
      await this.#cameraSender.replaceTrack(track).catch(() => undefined);
      if (track) {
        await this.#tuneCamera();
      }
      return;
    }
    if (!track || this.#connection.connectionState === "closed") {
      return;
    }
    const transceiver = this.#connection.addTransceiver(track, {
      direction: "sendrecv",
      streams: [cameraCarrier],
      sendEncodings: [{ ...cameraEncoding(track), active: this.#cameraWanted }],
    });
    this.#cameraSender = transceiver.sender;
  }

  async setCameraWanted(wanted: boolean) {
    this.#cameraWanted = wanted;
    await this.#tuneCamera();
  }

  #tuneCamera(): Promise<void> {
    this.#cameraTuning = this.#cameraTuning.then(async () => {
      const sender = this.#cameraSender;
      const parameters = sender?.getParameters();
      const encoding = parameters?.encodings?.[0];
      if (!sender || !parameters || !encoding) {
        return;
      }
      Object.assign(encoding, sender.track ? cameraEncoding(sender.track) : {}, { active: this.#cameraWanted });
      await sender.setParameters(parameters).catch(() => undefined);
    });
    return this.#cameraTuning;
  }

  setRemoteCamera(streamId: string) {
    this.#remoteCamera = streamId;
    if (streamId) {
      this.#cameraIds.add(streamId);
    }
    this.#classify();
  }

  async setScreen(stream: MediaStream | null, quality: ScreenQuality | null, video = true) {
    this.#screenQuality = stream ? quality : null;
    window.clearInterval(this.#encoderCheck);
    this.#stopGuards();
    if (!stream || !quality) {
      await Promise.all(this.#screenSenders.map((sender) => sender.replaceTrack(null).catch(() => undefined)));
      return;
    }
    if (!video) {
      const videoSenders = this.#screenSenders.filter((sender) => this.#senderKinds.get(sender) === "video");
      await Promise.all(videoSenders.map((sender) => sender.replaceTrack(null).catch(() => undefined)));
    }
    for (const track of stream.getTracks().filter((item) => video || item.kind !== "video")) {
      const existing = this.#screenSenders.find((sender) => this.#senderKinds.get(sender) === track.kind);
      if (existing) {
        await existing.replaceTrack(track).catch(() => undefined);
        continue;
      }
      const sender = this.#connection.addTrack(track, stream);
      this.#screenSenders.push(sender);
      this.#senderKinds.set(sender, track.kind);
      const transceiver = this.#connection.getTransceivers().find((item) => item.sender === sender);
      if (transceiver && track.kind === "video") {
        preferScreenCodecs(transceiver);
      }
    }
    for (const sender of this.#screenSenders) {
      if (video && this.#senderKinds.get(sender) === "video") {
        this.#guards.set(sender, new BitrateGuard(sender, quality));
      }
    }
    await this.#applyEncoding();
    window.clearInterval(this.#encoderCheck);
    if (this.#connection.connectionState === "closed") {
      return;
    }
    this.#guards.forEach((guard) => guard.start());
    this.#encoderCheck = window.setInterval(() => {
      for (const sender of this.#screenSenders) {
        if (this.#senderKinds.get(sender) === "video" && this.#screenQuality) {
          verifyScreenEncoder(sender, this.#screenQuality);
        }
      }
    }, encoderCheckEvery);
  }

  async #applyEncoding() {
    const quality = this.#screenQuality;
    if (!quality) {
      return;
    }
    for (const sender of this.#screenSenders) {
      if (this.#senderKinds.get(sender) === "video") {
        await applyScreenEncoding(sender, quality, this.#guards.get(sender)?.cap);
      }
    }
  }

  #stopGuards() {
    this.#guards.forEach((guard) => guard.stop());
    this.#guards.clear();
  }

  level(): number {
    this.#analyser.getFloatTimeDomainData(this.#buffer);
    let sum = 0;
    for (const sample of this.#buffer) {
      sum += sample * sample;
    }
    return Math.sqrt(sum / this.#buffer.length);
  }

  setDeafened(deafened: boolean) {
    this.#deafened = deafened;
    this.#applyVolume();
  }

  setOutputVolume(percent: number) {
    this.#outputVolume = percent / 100;
    this.#applyVolume();
  }

  setPeerVolume(percent: number) {
    this.#peerVolume = volumeGain(percent);
    this.#applyVolume();
  }

  async setOutputDevice(deviceId: string) {
    this.#outputDevice = deviceId;
    await Promise.all([route(this.#remote, deviceId), useOutputDevice(deviceId)]);
  }

  close() {
    this.#unwatch();
    window.clearTimeout(this.#restartTimer);
    window.clearTimeout(this.#recoverTimer);
    window.clearTimeout(this.#giveUpTimer);
    window.clearTimeout(this.#switchTimer);
    window.clearInterval(this.#stats);
    window.clearInterval(this.#encoderCheck);
    this.#stopGuards();
    this.#connection.close();
    this.#remote.pause();
    this.#remote.srcObject = null;
    this.#source?.disconnect();
    this.#boost.disconnect();
    this.#limiter.disconnect();
    releaseOutput();
    this.#streams.clear();
    this.#classify();
  }

  async #renegotiate() {
    try {
      this.#makingOffer = true;
      const offer = await this.#connection.createOffer();
      offer.sdp = tuneVideoBitrate(offer.sdp ?? "");
      await this.#connection.setLocalDescription(offer);
      this.onSignal(SignalKind.OFFER, describe(this.#connection.localDescription));
    } catch {
      return;
    } finally {
      this.#makingOffer = false;
    }
  }

  async #reroute() {
    await route(this.#remote, this.#outputDevice, true);
    if (this.#connection.connectionState === "closed") {
      return;
    }
    if (this.#voice) {
      this.#remote.srcObject = null;
      this.#remote.srcObject = this.#voice;
      this.#remote.play().catch(() => undefined);
    }
    this.#context.resume().catch(() => undefined);
  }

  #applyVolume() {
    const volume = this.#deafened ? 0 : this.#outputVolume * this.#peerVolume;
    const boosted = volume > 1;
    this.#remote.volume = Math.min(1, volume);
    this.#remote.muted = this.#deafened || boosted;
    this.#boost.gain.value = boosted ? volume : 0;
    this.#routeBoost(boosted);
  }

  #routeBoost(boosted: boolean) {
    if (!this.#source || boosted === this.#boosting) {
      return;
    }
    this.#boosting = boosted;
    if (boosted) {
      this.#source.connect(this.#boost);
    } else {
      this.#source.disconnect(this.#boost);
    }
  }

  #track(stream: MediaStream, track: MediaStreamTrack) {
    if (!this.#voice && track.kind === "audio") {
      this.#voice = stream;
      this.#play(stream);
      return;
    }
    if (stream.id === this.#voice?.id) {
      return;
    }
    this.#streams.set(stream.id, stream);
    this.#classify();
  }

  #classify() {
    const camera = (this.#remoteCamera && this.#streams.get(this.#remoteCamera)) || null;
    const shared = [...this.#streams.values()].filter((stream) => !this.#cameraIds.has(stream.id));
    const screen = shared.find((stream) => stream.getVideoTracks().length > 0) ?? null;
    const screenAudio = shared.find((stream) => !stream.getVideoTracks().length) ?? null;
    if (camera !== this.#camera) {
      this.#camera = camera;
      this.onCamera(camera);
    }
    if (screen !== this.#screen || screenAudio !== this.#screenAudio) {
      this.#screen = screen;
      this.#screenAudio = screenAudio;
      this.onScreen(screen);
    }
  }

  #play(stream: MediaStream) {
    this.#remote.srcObject = stream;
    this.#remote.play().catch(() => undefined);
    this.#source?.disconnect();
    const source = this.#context.createMediaStreamSource(stream);
    this.#source = source;
    this.#boosting = false;
    source.connect(this.#analyser);
    this.#boost.connect(this.#limiter);
    this.#applyVolume();
  }

  #watchLatency() {
    window.clearInterval(this.#stats);
    let skipped = 0;
    const measure = async () => {
      if (!this.#switching && (document.hidden || !document.hasFocus()) && ++skipped < 3) {
        return;
      }
      skipped = 0;
      const stats = await this.#connection.getStats().catch(() => null);
      if (!stats) {
        return;
      }
      const reports = [...stats.values()];
      const pair: string | null =
        reports.find((report) => report.type === "transport" && report.selectedCandidatePairId)
          ?.selectedCandidatePairId ?? null;
      const selected = pair ? stats.get(pair) : null;
      if (selected?.currentRoundTripTime !== undefined) {
        this.onLatency(Math.round(selected.currentRoundTripTime * 1000));
      }
      this.#pair = pair;
      if (this.#switching && this.#linked && pair && pair !== this.#switchFrom) {
        this.#endSwitch();
      }
    };
    measure();
    this.#stats = window.setInterval(measure, 2000);
  }
}
