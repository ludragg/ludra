import { Channel, invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

export type ScreenSource = {
  id: string;
  kind: "screen" | "window";
  name: string;
  thumbnail: string | null;
  icon: string | null;
  minimized: boolean;
};

export type CaptureOptions = {
  width: number;
  height: number;
  fps: number;
  encoder: string;
  mode: string;
  obs: boolean;
};

export type ScreenErrorCode = "unsupported" | "source-missing" | "webview" | "cancelled" | "failed";

export class ScreenError extends Error {
  constructor(
    readonly code: ScreenErrorCode,
    readonly detail = "",
  ) {
    super(detail ? `${code}: ${detail}` : code);
  }
}

function screenError(cause: unknown): ScreenError {
  if (cause instanceof ScreenError) {
    return cause;
  }
  const value = cause as { code?: unknown; detail?: unknown } | null;
  const codes: ScreenErrorCode[] = ["unsupported", "source-missing", "webview", "cancelled", "failed"];
  if (value && typeof value === "object" && codes.includes(value.code as ScreenErrorCode)) {
    return new ScreenError(value.code as ScreenErrorCode, typeof value.detail === "string" ? value.detail : "");
  }
  return new ScreenError("failed", cause instanceof Error ? cause.message : String(cause));
}

type ShareStarted = {
  session: number;
  audio: boolean;
};

type FrameInfo = {
  kind: "ludra-screen";
  session: number;
  slot: number;
  offset: number;
  format: "BGRA" | "NV12";
  width: number;
  height: number;
  timestamp: number;
};

type SharedBufferEvent = Event & {
  getBuffer(): ArrayBuffer;
  additionalData: FrameInfo | null;
};

type WebviewHost = {
  addEventListener(type: "sharedbufferreceived", listener: (event: SharedBufferEvent) => void): void;
  removeEventListener(type: "sharedbufferreceived", listener: (event: SharedBufferEvent) => void): void;
  releaseBuffer(buffer: ArrayBuffer): void;
};

type TrackGenerator<T> = MediaStreamTrack & { writable: WritableStream<T> };

declare const MediaStreamTrackGenerator: {
  new (init: { kind: "video" }): TrackGenerator<VideoFrame>;
  new (init: { kind: "audio" }): TrackGenerator<AudioData>;
};

const studioColors: VideoColorSpaceInit = {
  primaries: "bt709",
  transfer: "bt709",
  matrix: "bt709",
  fullRange: false,
};

const sampleRate = 48_000;
const channels = 2;

function host(): WebviewHost | null {
  return (window as unknown as { chrome?: { webview?: WebviewHost } }).chrome?.webview ?? null;
}

export function prepareObs(fps: number) {
  invoke("screen_prepare", { fps }).catch(() => undefined);
}

export function dismissObs() {
  invoke("screen_unprepare").catch(() => undefined);
}

export function otherObsRunning(): Promise<boolean> {
  return invoke<boolean>("screen_obs_rival").catch(() => false);
}

export function listScreenSources(): Promise<ScreenSource[]> {
  return invoke<ScreenSource[]>("screen_sources");
}

const previewWidth = 192;
const previewHeight = 108;
const previewEvery = 5000;
const maxPreviewLength = 14_000;

export class NativeScreen {
  onEnded: () => void = () => {};
  onPreview: (image: string) => void = () => {};
  #onObsFailed: (code: string) => void = () => {};
  audio = false;

  #video: TrackGenerator<VideoFrame>;
  #writer: WritableStreamDefaultWriter<VideoFrame>;
  #audio: TrackGenerator<AudioData>;
  #audioWriter: WritableStreamDefaultWriter<AudioData>;
  #audioFrames = 0;
  #host: WebviewHost;
  #stopped = false;
  #unlisten: Promise<UnlistenFn> | null = null;
  #unlistenObs: Promise<UnlistenFn> | null = null;
  #listener = (event: SharedBufferEvent) => this.#frame(event);
  #previewAt = -Infinity;
  #session = -1;

  private constructor(webview: WebviewHost) {
    this.#host = webview;
    this.#video = new MediaStreamTrackGenerator({ kind: "video" });
    this.#writer = this.#video.writable.getWriter();
    this.#audio = new MediaStreamTrackGenerator({ kind: "audio" });
    this.#audioWriter = this.#audio.writable.getWriter();
  }

  static async start(
    sourceId: string,
    options: CaptureOptions,
    onObsFailed: (code: string) => void,
  ): Promise<NativeScreen> {
    const webview = host();
    if (!webview || typeof MediaStreamTrackGenerator === "undefined") {
      throw new ScreenError("webview");
    }
    const screen = new NativeScreen(webview);
    screen.#onObsFailed = onObsFailed;
    webview.addEventListener("sharedbufferreceived", screen.#listener);
    screen.#unlisten = listen("screen-ended", () => screen.#ended());
    screen.#unlistenObs = listen<string>("screen-obs-failed", ({ payload }) => screen.#onObsFailed(payload));
    const audio = new Channel<ArrayBuffer>();
    audio.onmessage = (chunk) => screen.#sound(chunk);
    try {
      const started = await invoke<ShareStarted>("screen_start", {
        options: { source: sourceId, ...options },
        audio,
      });
      screen.#session = started.session;
      screen.audio = started.audio;
    } catch (cause) {
      const error = screenError(cause);
      screen.stop(error.code !== "cancelled");
      throw error;
    }
    return screen;
  }

  get stream(): MediaStream {
    return new MediaStream([this.#video, this.#audio]);
  }

  setWatched(watched: boolean) {
    if (!this.#stopped) {
      invoke("screen_watched", { watched }).catch(() => undefined);
    }
  }

  stop(native = true) {
    if (this.#stopped) {
      return;
    }
    this.#stopped = true;
    this.#host.removeEventListener("sharedbufferreceived", this.#listener);
    this.#unlisten?.then((unlisten) => unlisten()).catch(() => undefined);
    this.#unlistenObs?.then((unlisten) => unlisten()).catch(() => undefined);
    if (native) {
      invoke("screen_stop").catch(() => undefined);
    }
    this.#writer.close().catch(() => undefined);
    this.#audioWriter.close().catch(() => undefined);
    this.#video.stop();
    this.#audio.stop();
  }

  #ended() {
    if (!this.#stopped) {
      this.stop();
      this.onEnded();
    }
  }

  async #snapshot(frame: VideoFrame) {
    try {
      const scale = Math.min(previewWidth / frame.displayWidth, previewHeight / frame.displayHeight);
      const width = Math.max(1, Math.round(frame.displayWidth * scale));
      const height = Math.max(1, Math.round(frame.displayHeight * scale));
      const canvas = new OffscreenCanvas(width, height);
      canvas.getContext("2d")!.drawImage(frame, 0, 0, width, height);
      frame.close();
      for (const quality of [0.6, 0.4, 0.25]) {
        const blob = await canvas.convertToBlob({ type: "image/jpeg", quality });
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let binary = "";
        for (const byte of bytes) {
          binary += String.fromCharCode(byte);
        }
        const image = `data:image/jpeg;base64,${btoa(binary)}`;
        if (image.length <= maxPreviewLength) {
          if (!this.#stopped) {
            this.onPreview(image);
          }
          return;
        }
      }
    } catch {
      frame.close();
    }
  }

  #sound(chunk: ArrayBuffer) {
    if (this.#stopped || !(chunk instanceof ArrayBuffer) || chunk.byteLength === 0) {
      return;
    }
    const frames = chunk.byteLength / (channels * 4);
    const data = new AudioData({
      format: "f32",
      sampleRate,
      numberOfChannels: channels,
      numberOfFrames: frames,
      timestamp: Math.round((this.#audioFrames / sampleRate) * 1_000_000),
      data: chunk,
    });
    this.#audioFrames += frames;
    this.#audioWriter.write(data).catch(() => data.close());
  }

  #frame(event: SharedBufferEvent) {
    const info = event.additionalData;
    if (info?.kind !== "ludra-screen") {
      return;
    }
    const buffer = event.getBuffer();
    try {
      if (info.session === this.#session && !this.#stopped && (this.#writer.desiredSize ?? 1) > 0) {
        const pixels = info.width * info.height;
        const length = info.format === "NV12" ? (pixels * 3) / 2 : pixels * 4;
        const frame = new VideoFrame(new Uint8Array(buffer, info.offset, length), {
          format: info.format,
          codedWidth: info.width,
          codedHeight: info.height,
          timestamp: info.timestamp,
          colorSpace: info.format === "NV12" ? studioColors : undefined,
        });
        if (performance.now() - this.#previewAt >= previewEvery) {
          this.#previewAt = performance.now();
          this.#snapshot(frame.clone());
        }
        this.#writer.write(frame).catch(() => frame.close());
      }
    } finally {
      new Uint8Array(buffer, 0, 1)[0] = 0;
      this.#host.releaseBuffer(buffer);
    }
  }
}
