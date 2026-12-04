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
  duration?: number;
  errorCode?: number;
  muted?: boolean;
  volume?: number;
  videoData?: { video_id?: string; isLive?: boolean };
};

type YouTubeMessage = {
  event?: string;
  info?: YouTubeInfo | number;
};

const youtubeOrigin = "https://www.youtube-nocookie.com";
const allowedMessageOrigins = new Set([youtubeOrigin, "https://www.youtube.com"]);
const videoIdPattern = /^[\w-]{11}$/;
const driftToleranceSeconds = 0.35;
const largeDriftSeconds = 2;
const seekLeadSeconds = 0.25;
const baseSeekCooldownMs = 4000;
const repeatSeekWindowMs = 12000;
const startupSettleMs = 2000;
const seekSettleMs = 2500;
const realStallMs = 1500;
const volumeSyncCooldownMs = 600;
const handshakeIntervalMs = 250;
const handshakeFallbackMs = 1500;
const playWatchdogIntervalMs = 1200;
const maxPlayWatchdogAttempts = 8;
const unplayableErrors = new Set([2, 5, 100, 101, 150, 153]);

export class MusicPlayer {
  onReady: (itemId: string) => void = () => {};
  onUnplayable: (itemId: string) => void = () => {};
  onEnded: (itemId: string) => void = () => {};
  onDuration: (itemId: string, durationSeconds: number) => void = () => {};
  onLive: (itemId: string) => void = () => {};

  #frame: HTMLIFrameElement | null = null;
  #target: PlaybackTarget | null = null;
  #loadedVideoId = "";
  #loadedItemId = "";
  #ready = false;
  #liveStream = false;
  #reportedDuration = 0;
  #playerState = -1;
  #volume = 50;
  #deafened = false;
  #playerId = 1;
  #readyReportedItem = "";
  #errorReportedItem = "";
  #endedReportedItem = "";
  #lastSeekAt = 0;
  #seekSettleUntil = 0;
  #stalledSince = 0;
  #driftStrikes = 0;
  #consecutiveSeeks = 0;
  #lastVolumeFixAt = 0;
  #handshakeTimer: number | undefined;
  #handshakeFallbackTimer: number | undefined;
  #startTimer: number | undefined;
  #playWatchdog: number | undefined;
  #playWatchdogAttempts = 0;
  #listener = (event: MessageEvent) => this.#onMessage(event);

  sync(target: PlaybackTarget | null) {
    this.#target = target;
    if (!target || target.phase === MusicPhase.IDLE || !videoIdPattern.test(target.videoId)) {
      this.destroy();
      return;
    }

    if (!this.#frame) {
      this.#mount(target);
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
    window.clearTimeout(this.#handshakeFallbackTimer);
    window.clearTimeout(this.#startTimer);
    this.#stopPlaybackWatchdog();
    this.#handshakeTimer = undefined;
    this.#handshakeFallbackTimer = undefined;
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
    this.#liveStream = false;
    this.#reportedDuration = 0;
    this.#playerState = -1;
    this.#readyReportedItem = "";
    this.#errorReportedItem = "";
    this.#endedReportedItem = "";
    this.#resetSyncTracking();
    this.#lastVolumeFixAt = 0;
  }

  #effectiveDuration(target: PlaybackTarget): number {
    return target.durationSeconds > 0 ? target.durationSeconds : this.#reportedDuration;
  }

  #isLive(target: PlaybackTarget): boolean {
    return this.#liveStream || (target.durationSeconds <= 0 && this.#reportedDuration <= 0);
  }

  #resetSyncTracking() {
    this.#lastSeekAt = 0;
    this.#seekSettleUntil = 0;
    this.#stalledSince = 0;
    this.#driftStrikes = 0;
    this.#consecutiveSeeks = 0;
  }

  #mount(target: PlaybackTarget) {
    this.#loadedVideoId = target.videoId;
    this.#loadedItemId = target.itemId;
    this.#ready = false;
    this.#liveStream = false;
    this.#reportedDuration = 0;
    this.#playerState = -1;
    this.#resetSyncTracking();
    this.#playerId++;

    const serverNow = Date.now() + target.clockOffsetMs;
    const immediatePlay = target.phase === MusicPhase.PLAYING && target.startedAtMs - serverNow <= 30;
    const startSeconds =
      target.durationSeconds > 0 && immediatePlay ? Math.floor(this.#expectedSeconds(target, serverNow)) : 0;
    if (immediatePlay) {
      this.#seekSettleUntil = Date.now() + startupSettleMs;
    }

    const params = new URLSearchParams({
      enablejsapi: "1",
      autoplay: immediatePlay ? "1" : "0",
      controls: "0",
      disablekb: "1",
      fs: "0",
      iv_load_policy: "3",
      modestbranding: "1",
      playsinline: "1",
      rel: "0",
      origin: window.location.origin,
      widgetid: String(this.#playerId),
    });
    if (startSeconds > 0) {
      params.set("start", String(startSeconds));
    }

    const frame = document.createElement("iframe");
    frame.src = `${youtubeOrigin}/embed/${target.videoId}?${params.toString()}`;
    frame.allow = "autoplay; encrypted-media; picture-in-picture";
    frame.referrerPolicy = "strict-origin-when-cross-origin";
    frame.tabIndex = -1;
    frame.setAttribute("aria-hidden", "true");
    frame.style.position = "fixed";
    frame.style.right = "0";
    frame.style.bottom = "0";
    frame.style.width = "200px";
    frame.style.height = "200px";
    frame.style.opacity = "0.001";
    frame.style.pointerEvents = "none";
    frame.style.zIndex = "-1";
    frame.style.border = "0";

    window.addEventListener("message", this.#listener);
    frame.onload = () => {
      window.clearTimeout(this.#handshakeFallbackTimer);
      this.#handshakeFallbackTimer = undefined;
      this.#startHandshake();
    };
    document.body.appendChild(frame);
    this.#frame = frame;
    this.#handshakeFallbackTimer = window.setTimeout(() => {
      this.#handshakeFallbackTimer = undefined;
      if (!this.#ready && this.#frame === frame) {
        this.#startHandshake();
      }
    }, handshakeFallbackMs);
  }

  #startHandshake() {
    window.clearInterval(this.#handshakeTimer);
    const ping = () => {
      if (!this.#frame?.contentWindow || this.#ready) {
        window.clearInterval(this.#handshakeTimer);
        this.#handshakeTimer = undefined;
        return;
      }
      this.#frame.contentWindow.postMessage(
        JSON.stringify({ event: "listening", id: this.#playerId, channel: "widget" }),
        youtubeOrigin,
      );
    };
    ping();
    this.#handshakeTimer = window.setInterval(ping, handshakeIntervalMs);
  }

  #command(func: string, args: unknown[] = []) {
    if (!this.#frame?.contentWindow) {
      return;
    }
    this.#frame.contentWindow.postMessage(
      JSON.stringify({ event: "command", func, args, id: this.#playerId, channel: "widget" }),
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

    const trackChanged = this.#loadedVideoId !== target.videoId || this.#loadedItemId !== target.itemId;
    if (trackChanged) {
      this.#liveStream = false;
      this.#reportedDuration = 0;
      this.#resetSyncTracking();
    }
    const live = this.#isLive(target);

    if (target.phase === MusicPhase.BUFFERING) {
      this.#stopPlaybackWatchdog();
      if (this.#loadedVideoId !== target.videoId) {
        this.#loadedVideoId = target.videoId;
        this.#loadedItemId = target.itemId;
        this.#playerState = -1;
        this.#command("cueVideoById", [
          live ? { videoId: target.videoId } : { videoId: target.videoId, startSeconds: 0 },
        ]);
        return;
      }
      if (this.#loadedItemId !== target.itemId) {
        this.#loadedItemId = target.itemId;
        if (!live) {
          this.#command("seekTo", [0, true]);
        }
      }
      if (this.#playerState === 1) {
        this.#command("pauseVideo");
      }
      this.#reportReady(target.itemId);
      return;
    }

    if (target.phase === MusicPhase.PAUSED) {
      this.#stopPlaybackWatchdog();
      this.#stalledSince = 0;
      const pauseSeconds = target.pausedAtMs / 1000;
      if (this.#loadedVideoId !== target.videoId) {
        this.#loadedVideoId = target.videoId;
        this.#loadedItemId = target.itemId;
        this.#playerState = -1;
        this.#command("cueVideoById", [
          live ? { videoId: target.videoId } : { videoId: target.videoId, startSeconds: pauseSeconds },
        ]);
        return;
      }
      this.#loadedItemId = target.itemId;
      this.#command("pauseVideo");
      if (!live) {
        this.#command("seekTo", [pauseSeconds, true]);
        this.#lastSeekAt = Date.now();
        this.#seekSettleUntil = this.#lastSeekAt + seekSettleMs;
      }
      return;
    }

    if (target.phase === MusicPhase.PLAYING) {
      const serverNow = Date.now() + target.clockOffsetMs;
      const delayMs = target.startedAtMs - serverNow;
      if (delayMs > 30) {
        this.#stopPlaybackWatchdog();
        if (this.#loadedVideoId !== target.videoId) {
          this.#loadedVideoId = target.videoId;
          this.#loadedItemId = target.itemId;
          this.#playerState = -1;
          this.#command("cueVideoById", [
            live ? { videoId: target.videoId } : { videoId: target.videoId, startSeconds: 0 },
          ]);
        } else {
          this.#loadedItemId = target.itemId;
          if (this.#playerState === 1 || this.#playerState === 2) {
            if (!live) {
              this.#command("seekTo", [0, true]);
            }
            this.#command("pauseVideo");
          }
        }
        this.#startTimer = window.setTimeout(() => {
          this.#startTimer = undefined;
          if (this.#target?.itemId === target.itemId && this.#target.phase === MusicPhase.PLAYING) {
            this.#applyVolume();
            this.#seekSettleUntil = Date.now() + startupSettleMs;
            this.#command("playVideo");
            this.#ensurePlaybackWatchdog();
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
        this.#command("loadVideoById", [
          live ? { videoId: target.videoId } : { videoId: target.videoId, startSeconds: expectedSeconds },
        ]);
        this.#lastSeekAt = Date.now();
        this.#seekSettleUntil = this.#lastSeekAt + startupSettleMs;
        this.#ensurePlaybackWatchdog();
        return;
      }
      this.#loadedItemId = target.itemId;
      if (this.#playerState !== 1 && this.#playerState !== 3) {
        if (!live && (expectedSeconds > driftToleranceSeconds || this.#playerState === 2)) {
          this.#command("seekTo", [expectedSeconds, true]);
          this.#lastSeekAt = Date.now();
        }
        this.#seekSettleUntil = Date.now() + startupSettleMs;
        this.#command("playVideo");
        this.#ensurePlaybackWatchdog();
      }
    }
  }

  #ensurePlaybackWatchdog() {
    if (this.#playWatchdog !== undefined) {
      return;
    }
    this.#playWatchdogAttempts = 0;
    this.#playWatchdog = window.setInterval(() => {
      const target = this.#target;
      if (!target || target.phase !== MusicPhase.PLAYING || !this.#ready) {
        this.#stopPlaybackWatchdog();
        return;
      }
      if (this.#playerState === 1 || this.#playWatchdogAttempts >= maxPlayWatchdogAttempts) {
        this.#stopPlaybackWatchdog();
        return;
      }
      if (this.#playerState === 3) {
        return;
      }
      const serverNow = Date.now() + target.clockOffsetMs;
      if (serverNow < target.startedAtMs) {
        return;
      }
      this.#playWatchdogAttempts++;
      const live = this.#isLive(target);
      const expectedSeconds = this.#expectedSeconds(target, serverNow);
      this.#applyVolume();
      if (this.#loadedVideoId !== target.videoId) {
        this.#loadedVideoId = target.videoId;
        this.#loadedItemId = target.itemId;
        this.#command("loadVideoById", [
          live ? { videoId: target.videoId } : { videoId: target.videoId, startSeconds: expectedSeconds },
        ]);
      } else {
        if (!live && expectedSeconds > driftToleranceSeconds) {
          this.#command("seekTo", [expectedSeconds, true]);
          this.#lastSeekAt = Date.now();
        }
        this.#command("playVideo");
      }
      this.#seekSettleUntil = Date.now() + startupSettleMs;
    }, playWatchdogIntervalMs);
  }

  #stopPlaybackWatchdog() {
    window.clearInterval(this.#playWatchdog);
    this.#playWatchdog = undefined;
    this.#playWatchdogAttempts = 0;
  }

  #onMessage(event: MessageEvent) {
    if (!allowedMessageOrigins.has(event.origin) || event.source !== this.#frame?.contentWindow) {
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
    window.clearTimeout(this.#handshakeFallbackTimer);
    this.#handshakeTimer = undefined;
    this.#handshakeFallbackTimer = undefined;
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
        this.#liveStream = false;
        this.#reportedDuration = 0;
        this.#resetSyncTracking();
        this.#seekSettleUntil = Date.now() + startupSettleMs;
      }
    }
    if (info.videoData?.isLive === true) {
      this.#markLive();
    }
    if (typeof info.playerState === "number") {
      this.#handleState(info.playerState);
    }
    if (typeof info.duration === "number") {
      if (info.duration > 0 && !this.#liveStream) {
        const rounded = Math.round(info.duration);
        if (rounded !== this.#reportedDuration) {
          this.#reportedDuration = rounded;
          if (this.#target && this.#loadedVideoId === this.#target.videoId && this.#target.durationSeconds <= 0) {
            this.onDuration(this.#target.itemId, rounded);
          }
        }
      } else if (info.duration === 0 && this.#playerState === 1) {
        this.#markLive();
      }
    }
    const effectiveVolume = this.#deafened ? 0 : this.#volume;
    const shouldMute = effectiveVolume <= 0;
    const wrongMute = typeof info.muted === "boolean" && info.muted !== shouldMute;
    const wrongVolume =
      typeof info.volume === "number" && effectiveVolume > 0 && Math.abs(info.volume - effectiveVolume) > 2;
    if ((wrongMute || wrongVolume) && Date.now() - this.#lastVolumeFixAt >= volumeSyncCooldownMs) {
      this.#lastVolumeFixAt = Date.now();
      this.#applyVolume();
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
    const now = Date.now();
    if (state === 3 && target.phase === MusicPhase.PLAYING) {
      if (now >= this.#seekSettleUntil && this.#stalledSince === 0) {
        this.#stalledSince = now;
      }
    }
    if (state === 1) {
      this.#stopPlaybackWatchdog();
      if (prevState !== 1) {
        this.#applyVolume();
      }
      if (this.#stalledSince > 0) {
        const stallDuration = now - this.#stalledSince;
        this.#stalledSince = 0;
        if (stallDuration >= realStallMs && target.phase === MusicPhase.PLAYING) {
          this.#lastSeekAt = 0;
          this.#seekSettleUntil = 0;
          this.#consecutiveSeeks = 0;
          this.#driftStrikes = 0;
        }
      }
    }
    if (
      state === 0 &&
      target.phase === MusicPhase.PLAYING &&
      this.#loadedVideoId === target.videoId &&
      !this.#liveStream
    ) {
      const serverNow = now + target.clockOffsetMs;
      if (serverNow >= target.startedAtMs + 2000) {
        this.#stopPlaybackWatchdog();
        this.#reportEnded(target.itemId);
      }
    }
    if (target.phase === MusicPhase.PLAYING && (state === 5 || state === 2)) {
      const serverNow = now + target.clockOffsetMs;
      if (serverNow >= target.startedAtMs) {
        this.#ensurePlaybackWatchdog();
      }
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
    const duration = this.#effectiveDuration(target);
    return duration > 0 ? Math.min(duration, raw) : raw;
  }

  #checkDrift(currentSeconds: number) {
    const target = this.#target;
    if (!target || target.phase !== MusicPhase.PLAYING || this.#playerState !== 1) {
      return;
    }
    if (this.#loadedVideoId !== target.videoId || this.#isLive(target)) {
      return;
    }
    const now = Date.now();
    const serverNow = now + target.clockOffsetMs;
    if (serverNow < target.startedAtMs) {
      return;
    }
    const expectedSeconds = this.#expectedSeconds(target, serverNow);
    const drift = Math.abs(currentSeconds - expectedSeconds);

    if (drift <= driftToleranceSeconds) {
      this.#driftStrikes = 0;
      if (this.#consecutiveSeeks > 0 && now - this.#lastSeekAt >= 5000) {
        this.#consecutiveSeeks = 0;
      }
      return;
    }

    if (now < this.#seekSettleUntil && drift < largeDriftSeconds) {
      return;
    }

    const cooldownMs =
      this.#consecutiveSeeks === 0
        ? baseSeekCooldownMs
        : this.#consecutiveSeeks === 1
          ? baseSeekCooldownMs * 2
          : baseSeekCooldownMs * 4;
    if (this.#lastSeekAt > 0 && now - this.#lastSeekAt < cooldownMs) {
      return;
    }

    const effectiveTolerance =
      this.#consecutiveSeeks === 0 ? driftToleranceSeconds : this.#consecutiveSeeks === 1 ? 0.9 : 1.5;
    if (drift <= effectiveTolerance) {
      this.#driftStrikes = 0;
      return;
    }

    this.#driftStrikes++;
    if (drift < largeDriftSeconds && this.#driftStrikes < 2) {
      return;
    }

    const duration = this.#effectiveDuration(target);
    if (duration > 0 && expectedSeconds >= duration - 0.5) {
      return;
    }
    const targetSeconds =
      duration > 0 ? Math.min(duration, expectedSeconds + seekLeadSeconds) : expectedSeconds + seekLeadSeconds;
    this.#consecutiveSeeks =
      this.#lastSeekAt > 0 && now - this.#lastSeekAt < repeatSeekWindowMs ? this.#consecutiveSeeks + 1 : 0;
    this.#driftStrikes = 0;
    this.#lastSeekAt = now;
    this.#seekSettleUntil = now + seekSettleMs;
    this.#command("seekTo", [targetSeconds, true]);
  }

  #markLive() {
    if (this.#liveStream) {
      return;
    }
    this.#liveStream = true;
    if (this.#target && this.#loadedVideoId === this.#target.videoId) {
      this.onLive(this.#target.itemId);
    }
  }

  #reportReady(itemId: string) {
    if (!itemId || this.#readyReportedItem === itemId) {
      return;
    }
    this.#readyReportedItem = itemId;
    this.onReady(itemId);
  }

  #reportEnded(itemId: string) {
    if (!itemId || this.#endedReportedItem === itemId) {
      return;
    }
    this.#endedReportedItem = itemId;
    this.onEnded(itemId);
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
}
