import { invoke, isTauri } from "@tauri-apps/api/core";
import { MusicPhase } from "@/protocol/ludra/v1/models_pb";

export type PlaybackTarget = {
  itemId: string;
  videoId: string;
  durationSeconds: number;
  phase: MusicPhase;
  startedAtMs: number;
  pausedAtMs: number;
  clockOffsetMs: number;
};

type YouTubeInfo = {
  playerState?: number;
  currentTime?: number;
  errorCode?: number;
  videoData?: { video_id?: string };
};

type YouTubeMessage = {
  event?: string;
  info?: YouTubeInfo | number;
};

const youtubeOrigin = "https://www.youtube-nocookie.com";
const videoIdPattern = /^[\w-]{11}$/;
const driftToleranceSeconds = 0.3;
const seekCooldownMs = 1800;
const handshakeIntervalMs = 250;
const unplayableErrors = new Set([2, 5, 100, 101, 150, 153]);

export class MusicPlayer {
  onReady: (itemId: string) => void = () => {};
  onUnplayable: (itemId: string) => void = () => {};

  #frame: HTMLIFrameElement | null = null;
  #target: PlaybackTarget | null = null;
  #loadedVideoId = "";
  #loadedItemId = "";
  #ready = false;
  #playerState = -1;
  #volume = 50;
  #deafened = false;
  #adblock = false;
  #playerId = 1;
  #readyReportedItem = "";
  #errorReportedItem = "";
  #lastSeekAt = 0;
  #handshakeTimer: number | undefined;
  #startTimer: number | undefined;
  #listener = (event: MessageEvent) => this.#onMessage(event);

  sync(target: PlaybackTarget | null) {
    this.#target = target;
    if (!target || target.phase === MusicPhase.IDLE || !videoIdPattern.test(target.videoId)) {
      this.destroy();
      return;
    }

    if (!this.#frame) {
      this.#mount(target.videoId);
      return;
    }

    if (!this.#ready) {
      return;
    }

    this.#applyTarget(target);
  }

  setVolume(volume: number) {
    this.#volume = Math.min(Math.max(Math.round(volume), 0), 100);
    this.#applyVolume();
  }

  setDeafened(deafened: boolean) {
    this.#deafened = deafened;
    this.#applyVolume();
  }

  destroy() {
    window.clearInterval(this.#handshakeTimer);
    window.clearTimeout(this.#startTimer);
    this.#handshakeTimer = undefined;
    this.#startTimer = undefined;
    window.removeEventListener("message", this.#listener);
    if (this.#frame) {
      this.#frame.remove();
      this.#frame = null;
    }
    this.#target = null;
    this.#loadedVideoId = "";
    this.#loadedItemId = "";
    this.#ready = false;
    this.#playerState = -1;
    this.#readyReportedItem = "";
    this.#errorReportedItem = "";
    this.#lastSeekAt = 0;
    this.#setAdblock(false);
  }

  #mount(videoId: string) {
    this.#setAdblock(true);
    this.#loadedVideoId = videoId;
    this.#loadedItemId = this.#target?.itemId ?? "";
    this.#ready = false;
    this.#playerState = -1;
    this.#playerId++;

    const frame = document.createElement("iframe");
    const origin = encodeURIComponent(window.location.origin);
    frame.src = `${youtubeOrigin}/embed/${videoId}?enablejsapi=1&autoplay=0&controls=0&disablekb=1&fs=0&iv_load_policy=3&modestbranding=1&playsinline=1&rel=0&origin=${origin}`;
    frame.allow = "autoplay; encrypted-media";
    frame.referrerPolicy = "strict-origin-when-cross-origin";
    frame.tabIndex = -1;
    frame.setAttribute("aria-hidden", "true");
    frame.style.position = "fixed";
    frame.style.left = "-9999px";
    frame.style.top = "-9999px";
    frame.style.width = "200px";
    frame.style.height = "200px";
    frame.style.opacity = "0";
    frame.style.pointerEvents = "none";
    frame.style.border = "0";

    window.addEventListener("message", this.#listener);
    frame.onload = () => this.#startHandshake();
    document.body.appendChild(frame);
    this.#frame = frame;
    this.#startHandshake();
  }

  #startHandshake() {
    window.clearInterval(this.#handshakeTimer);
    const ping = () => {
      if (!this.#frame?.contentWindow || this.#ready) {
        window.clearInterval(this.#handshakeTimer);
        this.#handshakeTimer = undefined;
        return;
      }
      this.#frame.contentWindow.postMessage(JSON.stringify({ event: "listening", id: this.#playerId }), youtubeOrigin);
    };
    ping();
    this.#handshakeTimer = window.setInterval(ping, handshakeIntervalMs);
  }

  #command(func: string, args: unknown[] = []) {
    if (!this.#frame?.contentWindow) {
      return;
    }
    this.#frame.contentWindow.postMessage(
      JSON.stringify({ event: "command", func, args, id: this.#playerId }),
      youtubeOrigin,
    );
  }

  #applyVolume() {
    if (!this.#ready) {
      return;
    }
    const effective = this.#deafened ? 0 : this.#volume;
    if (effective <= 0) {
      this.#command("mute");
    } else {
      this.#command("unMute");
      this.#command("setVolume", [effective]);
    }
  }

  #applyTarget(target: PlaybackTarget) {
    window.clearTimeout(this.#startTimer);
    this.#startTimer = undefined;

    if (target.phase === MusicPhase.BUFFERING) {
      if (this.#loadedVideoId !== target.videoId) {
        this.#loadedVideoId = target.videoId;
        this.#loadedItemId = target.itemId;
        this.#playerState = -1;
        this.#command("cueVideoById", [{ videoId: target.videoId, startSeconds: 0 }]);
        return;
      }
      if (this.#loadedItemId !== target.itemId) {
        this.#loadedItemId = target.itemId;
        this.#command("seekTo", [0, true]);
      }
      if (this.#playerState === 1) {
        this.#command("pauseVideo");
      }
      this.#reportReady(target.itemId);
      return;
    }

    if (target.phase === MusicPhase.PAUSED) {
      const pauseSeconds = target.pausedAtMs / 1000;
      if (this.#loadedVideoId !== target.videoId) {
        this.#loadedVideoId = target.videoId;
        this.#loadedItemId = target.itemId;
        this.#playerState = -1;
        this.#command("cueVideoById", [{ videoId: target.videoId, startSeconds: pauseSeconds }]);
        return;
      }
      this.#loadedItemId = target.itemId;
      this.#command("pauseVideo");
      this.#command("seekTo", [pauseSeconds, true]);
      this.#lastSeekAt = Date.now();
      return;
    }

    if (target.phase === MusicPhase.PLAYING) {
      const serverNow = Date.now() + target.clockOffsetMs;
      const delayMs = target.startedAtMs - serverNow;
      if (delayMs > 30) {
        if (this.#loadedVideoId !== target.videoId) {
          this.#loadedVideoId = target.videoId;
          this.#loadedItemId = target.itemId;
          this.#playerState = -1;
          this.#command("cueVideoById", [{ videoId: target.videoId, startSeconds: 0 }]);
        } else {
          this.#loadedItemId = target.itemId;
          this.#command("seekTo", [0, true]);
          this.#command("pauseVideo");
        }
        this.#startTimer = window.setTimeout(() => {
          if (this.#target?.itemId === target.itemId && this.#target.phase === MusicPhase.PLAYING) {
            this.#applyVolume();
            this.#command("playVideo");
          }
        }, delayMs);
        return;
      }

      const expectedSeconds = this.#expectedSeconds(target, serverNow);
      this.#applyVolume();
      if (this.#loadedVideoId !== target.videoId) {
        this.#loadedVideoId = target.videoId;
        this.#loadedItemId = target.itemId;
        this.#playerState = -1;
        this.#command("loadVideoById", [{ videoId: target.videoId, startSeconds: expectedSeconds }]);
        this.#lastSeekAt = Date.now();
        return;
      }
      this.#loadedItemId = target.itemId;
      if (this.#playerState !== 1 && this.#playerState !== 3) {
        this.#command("seekTo", [expectedSeconds, true]);
        this.#command("playVideo");
        this.#lastSeekAt = Date.now();
      }
    }
  }

  #onMessage(event: MessageEvent) {
    if (event.origin !== youtubeOrigin || event.source !== this.#frame?.contentWindow) {
      return;
    }

    let message: YouTubeMessage;
    try {
      message =
        typeof event.data === "string" ? (JSON.parse(event.data) as YouTubeMessage) : (event.data as YouTubeMessage);
    } catch {
      return;
    }
    if (!message || typeof message !== "object") {
      return;
    }

    if (message.event === "onReady" || (message.event === "initialDelivery" && !this.#ready)) {
      this.#markInitialized();
      if (typeof message.info === "object" && message.info) {
        this.#handleInfo(message.info);
      }
      return;
    }

    if (message.event === "onError" && typeof message.info === "number") {
      this.#handleError(message.info);
      return;
    }

    if (message.event === "onStateChange" && typeof message.info === "number") {
      this.#handleState(message.info);
      return;
    }

    if (message.event === "infoDelivery" && typeof message.info === "object" && message.info) {
      if (!this.#ready) {
        this.#markInitialized();
      }
      this.#handleInfo(message.info);
    }
  }

  #markInitialized() {
    this.#ready = true;
    window.clearInterval(this.#handshakeTimer);
    this.#handshakeTimer = undefined;
    this.#command("addEventListener", ["onStateChange"]);
    this.#command("addEventListener", ["onError"]);
    this.#applyVolume();
    if (this.#target) {
      this.#applyTarget(this.#target);
    }
  }

  #handleInfo(info: YouTubeInfo) {
    if (typeof info.errorCode === "number" && info.errorCode > 0) {
      this.#handleError(info.errorCode);
      return;
    }
    if (typeof info.videoData?.video_id === "string" && info.videoData.video_id) {
      const prevVideoId = this.#loadedVideoId;
      this.#loadedVideoId = info.videoData.video_id;
      if (this.#target && prevVideoId !== this.#target.videoId && this.#loadedVideoId === this.#target.videoId) {
        this.#lastSeekAt = 0;
      }
    }
    if (typeof info.playerState === "number") {
      this.#handleState(info.playerState);
    }
    if (typeof info.currentTime === "number") {
      this.#checkDrift(info.currentTime);
    }
  }

  #handleState(state: number) {
    const prevState = this.#playerState;
    this.#playerState = state;
    const target = this.#target;
    if (!target) {
      return;
    }
    if (state === 1 && prevState !== 1 && target.phase === MusicPhase.PLAYING) {
      this.#lastSeekAt = 0;
    }
    if (target.phase === MusicPhase.BUFFERING && this.#loadedVideoId === target.videoId) {
      if (state === 5 || state === 2 || state === 1 || state === -1) {
        if (state === 1) {
          this.#command("pauseVideo");
        }
        this.#reportReady(target.itemId);
      }
    }
  }

  #expectedSeconds(target: PlaybackTarget, serverNow: number): number {
    const raw = Math.max(0, (serverNow - target.startedAtMs) / 1000);
    return target.durationSeconds > 0 ? Math.min(target.durationSeconds, raw) : raw;
  }

  #checkDrift(currentSeconds: number) {
    const target = this.#target;
    if (!target || target.phase !== MusicPhase.PLAYING || this.#playerState !== 1) {
      return;
    }
    if (this.#loadedVideoId !== target.videoId) {
      return;
    }
    const now = Date.now();
    if (now - this.#lastSeekAt < seekCooldownMs) {
      return;
    }
    const serverNow = now + target.clockOffsetMs;
    if (serverNow < target.startedAtMs) {
      return;
    }
    const expectedSeconds = this.#expectedSeconds(target, serverNow);
    if (Math.abs(currentSeconds - expectedSeconds) > driftToleranceSeconds) {
      this.#command("seekTo", [expectedSeconds, true]);
      this.#lastSeekAt = now;
    }
  }

  #reportReady(itemId: string) {
    if (!itemId || this.#readyReportedItem === itemId) {
      return;
    }
    this.#readyReportedItem = itemId;
    this.onReady(itemId);
  }

  #handleError(code: number) {
    if (!unplayableErrors.has(code) || !this.#target) {
      return;
    }
    const itemId = this.#target.itemId;
    if (!itemId || this.#errorReportedItem === itemId) {
      return;
    }
    this.#errorReportedItem = itemId;
    this.onUnplayable(itemId);
  }

  #setAdblock(enabled: boolean) {
    if (this.#adblock === enabled) {
      return;
    }
    this.#adblock = enabled;
    if (isTauri()) {
      invoke("music_adblock_set", { enabled }).catch(() => undefined);
    }
  }
}
