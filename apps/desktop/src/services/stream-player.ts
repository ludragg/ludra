import { invoke } from "@tauri-apps/api/core";
import type Hls from "hls.js/light";
import { MusicPhase } from "@/protocol/ludra/v1/models_pb";
import { releaseMedia, setMediaLevel } from "@/services/media-boost";
import type { FrameReport, PlaybackTarget } from "@/services/youtube-player";

const streamPattern = /^(twitch|kick):[a-z0-9_-]{3,25}$/;
const heights: [string, number][] = [
  ["highres", 4320],
  ["hd2160", 2160],
  ["hd1440", 1440],
  ["hd1080", 1080],
  ["hd720", 720],
  ["large", 480],
  ["medium", 360],
  ["small", 240],
  ["tiny", 0],
];
const checkMs = 1000;
const playingWindowMs = 3000;
const reloadAfterMs = 15000;
const retryMs = 3000;
const stallReportMs = 20000;
const stallRepeatMs = 30000;

export function isStreamId(videoId: string): boolean {
  return streamPattern.test(videoId);
}

function levelOf(height: number): string {
  return heights.find(([, minimum]) => height >= minimum)?.[0] ?? "tiny";
}

type PlayerOptions = { host?: () => HTMLElement | null };

export class StreamPlayer {
  onReady: (itemId: string) => void = () => {};
  onLive: (itemId: string) => void = () => {};
  onFrame: (report: FrameReport) => void = () => {};
  onPlaying: (playing: boolean) => void = () => {};
  onUnplayable: (itemId: string) => void = () => {};

  #options: PlayerOptions;
  #video: HTMLVideoElement | null = null;
  #hls: Hls | null = null;
  #source = "";
  #target: PlaybackTarget | null = null;
  #loaded = false;
  #readyItem = "";
  #playing = false;
  #played = false;
  #position = -1;
  #movedAt = 0;
  #stalledSince = 0;
  #reportedAt = 0;
  #volume = 100;
  #levels = new Map<string, number>();
  #wanted = "auto";
  #timer: number | undefined;
  #retry: number | undefined;
  #generation = 0;

  constructor(options: PlayerOptions = {}) {
    this.#options = options;
  }

  sync(target: PlaybackTarget | null) {
    if (!target || target.phase === MusicPhase.IDLE || !isStreamId(target.videoId)) {
      this.destroy();
      return;
    }
    if (this.#video && this.#target?.videoId === target.videoId) {
      this.#target = target;
      this.#reportReady();
      return;
    }
    this.destroy();
    const host = this.#options.host?.();
    if (!host) {
      return;
    }
    this.#target = target;
    const video = document.createElement("video");
    video.autoplay = true;
    video.playsInline = true;
    video.tabIndex = -1;
    video.setAttribute("aria-hidden", "true");
    video.style.cssText =
      "width:100%;height:100%;display:block;object-fit:contain;background:#000;pointer-events:none;opacity:0";
    setMediaLevel(video, this.#volume);
    host.appendChild(video);
    this.#video = video;
    this.#movedAt = Date.now();
    this.#timer = window.setInterval(() => this.#check(), checkMs);
    void this.#load();
  }

  positionMs(): number | null {
    return null;
  }

  send(message: Record<string, string>) {
    if (message.type === "quality") {
      this.#wanted = message.value;
      this.#applyQuality();
    }
  }

  setVolume(volume: number) {
    this.#volume = volume;
    if (this.#video) {
      setMediaLevel(this.#video, volume);
    }
  }

  destroy() {
    this.#generation++;
    window.clearInterval(this.#timer);
    window.clearTimeout(this.#retry);
    this.#detach();
    if (this.#video) {
      releaseMedia(this.#video);
    }
    this.#video?.removeAttribute("src");
    this.#video?.load();
    this.#video?.remove();
    this.#video = null;
    this.#target = null;
    this.#loaded = false;
    this.#readyItem = "";
    this.#played = false;
    this.#position = -1;
    this.#stalledSince = 0;
    this.#reportedAt = 0;
    this.#levels = new Map();
    this.#setPlaying(false);
  }

  #detach() {
    this.#hls?.destroy();
    this.#hls = null;
    if (this.#source) {
      URL.revokeObjectURL(this.#source);
      this.#source = "";
    }
  }

  async #load() {
    window.clearTimeout(this.#retry);
    const generation = this.#generation;
    const target = this.#target;
    const video = this.#video;
    if (!target || !video) {
      return;
    }
    const [master, module] = await Promise.all([
      invoke<string>("live_master", { id: target.videoId }).catch(() => ""),
      import("hls.js/light"),
    ]);
    if (generation !== this.#generation) {
      return;
    }
    this.#markLoaded();
    if (!master) {
      this.#retryLater();
      return;
    }
    const HlsPlayer = module.default;
    this.#detach();
    const hls = new HlsPlayer({
      enableWorker: false,
      lowLatencyMode: false,
      liveSyncDurationCount: 2,
      liveMaxLatencyDurationCount: 6,
      maxBufferLength: 10,
      maxMaxBufferLength: 20,
      backBufferLength: 0,
    });
    this.#hls = hls;
    this.#source = URL.createObjectURL(new Blob([master], { type: "application/vnd.apple.mpegurl" }));
    hls.on(HlsPlayer.Events.MANIFEST_PARSED, () => {
      this.#setLevels(hls.levels.map((level) => level.height));
      void video.play().catch(() => undefined);
    });
    hls.on(HlsPlayer.Events.ERROR, (_event, data) => {
      if (!data.fatal || generation !== this.#generation) {
        return;
      }
      if (data.type === HlsPlayer.ErrorTypes.MEDIA_ERROR) {
        hls.recoverMediaError();
        return;
      }
      this.#detach();
      this.#retryLater();
    });
    hls.loadSource(this.#source);
    hls.attachMedia(video);
  }

  #retryLater() {
    const generation = this.#generation;
    window.clearTimeout(this.#retry);
    this.#retry = window.setTimeout(() => {
      if (generation === this.#generation) {
        void this.#load();
      }
    }, retryMs);
  }

  #check() {
    const video = this.#video;
    if (!video) {
      return;
    }
    const now = Date.now();
    if (video.currentTime !== this.#position) {
      this.#position = video.currentTime;
      this.#movedAt = now;
    }
    if (video.paused && video.readyState > 2) {
      void video.play().catch(() => undefined);
    }
    const playing = !video.paused && now - this.#movedAt < playingWindowMs;
    this.#played ||= playing;
    if (this.#played && this.#hls && now - this.#movedAt > reloadAfterMs) {
      this.#played = false;
      this.#movedAt = now;
      this.#detach();
      void this.#load();
    }
    video.style.opacity = playing ? "1" : "0";
    this.#setPlaying(playing);
    this.#watchStall(now);
  }

  #markLoaded() {
    if (this.#loaded || !this.#target) {
      return;
    }
    this.#loaded = true;
    this.onLive(this.#target.itemId);
    this.#report();
    this.#reportReady();
  }

  #reportReady() {
    const target = this.#target;
    if (!this.#loaded || !target || target.phase !== MusicPhase.BUFFERING || this.#readyItem === target.itemId) {
      return;
    }
    this.#readyItem = target.itemId;
    this.onReady(target.itemId);
  }

  #report() {
    if (!this.#target) {
      return;
    }
    this.onFrame({
      source: "ludra-frame",
      videoId: this.#target.videoId,
      captions: [],
      storyboard: "",
      live: true,
      levels: [...this.#levels.keys()],
    });
  }

  #setLevels(levelHeights: number[]) {
    const best = new Map<string, number>();
    levelHeights
      .map((height, index) => ({ height, index }))
      .sort((a, b) => b.height - a.height)
      .forEach(({ height, index }) => {
        const id = levelOf(height);
        if (height > 0 && !best.has(id)) {
          best.set(id, index);
        }
      });
    this.#levels = best;
    this.#report();
    this.#applyQuality();
  }

  #applyQuality() {
    const hls = this.#hls;
    if (!hls || !this.#levels.size) {
      return;
    }
    const order = heights.map(([id]) => id);
    const from = order.indexOf(this.#wanted);
    const id = from < 0 ? undefined : order.slice(from).find((level) => this.#levels.has(level));
    const index = id === undefined ? -1 : (this.#levels.get(id) ?? -1);
    if (index === -1 ? !hls.autoLevelEnabled : hls.currentLevel !== index) {
      hls.currentLevel = index;
    }
  }

  #setPlaying(playing: boolean) {
    if (this.#playing !== playing) {
      this.#playing = playing;
      this.onPlaying(playing);
    }
  }

  #watchStall(now: number) {
    const target = this.#target;
    if (this.#playing || !target || target.phase !== MusicPhase.PLAYING) {
      this.#stalledSince = 0;
      return;
    }
    this.#stalledSince ||= now;
    if (now - this.#stalledSince >= stallReportMs && now - this.#reportedAt >= stallRepeatMs) {
      this.#reportedAt = now;
      this.onUnplayable(target.itemId);
    }
  }
}
