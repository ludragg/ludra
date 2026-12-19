import { isStreamId, StreamPlayer } from "@/services/stream-player";
import { YouTubePlayer, type FrameReport, type PlaybackTarget } from "@/services/youtube-player";

export interface MediaPlayer {
  onReady: (itemId: string) => void;
  onUnplayable: (itemId: string) => void;
  onEnded: (itemId: string) => void;
  onDuration: (itemId: string, durationSeconds: number) => void;
  onLive: (itemId: string) => void;
  onFrame: (report: FrameReport) => void;
  onPlaying: (playing: boolean) => void;
  onPlayable: () => void;
  sync(target: PlaybackTarget | null): void;
  positionMs(): number | null;
  send(message: Record<string, string>): void;
  setVolume(volume: number): void;
  destroy(): void;
}

export class WatchPlayer implements MediaPlayer {
  onReady: (itemId: string) => void = () => {};
  onUnplayable: (itemId: string) => void = () => {};
  onEnded: (itemId: string) => void = () => {};
  onDuration: (itemId: string, durationSeconds: number) => void = () => {};
  onLive: (itemId: string) => void = () => {};
  onFrame: (report: FrameReport) => void = () => {};
  onPlaying: (playing: boolean) => void = () => {};
  onPlayable: () => void = () => {};

  #youtube: YouTubePlayer;
  #stream: StreamPlayer;
  #streaming = false;

  constructor(host: () => HTMLElement | null) {
    this.#youtube = new YouTubePlayer({ host, params: { ludra: "watch" } });
    this.#stream = new StreamPlayer({ host });
    for (const player of [this.#youtube, this.#stream]) {
      player.onReady = (itemId) => this.onReady(itemId);
      player.onLive = (itemId) => this.onLive(itemId);
      player.onFrame = (report) => this.onFrame(report);
      player.onPlaying = (playing) => this.onPlaying(playing);
      player.onUnplayable = (itemId) => this.onUnplayable(itemId);
    }
    this.#youtube.onEnded = (itemId) => this.onEnded(itemId);
    this.#youtube.onDuration = (itemId, seconds) => this.onDuration(itemId, seconds);
    this.#youtube.onPlayable = () => this.onPlayable();
  }

  sync(target: PlaybackTarget | null) {
    this.#streaming = !!target && isStreamId(target.videoId);
    (this.#streaming ? this.#youtube : this.#stream).destroy();
    (this.#streaming ? this.#stream : this.#youtube).sync(target);
  }

  positionMs(): number | null {
    return this.#streaming ? this.#stream.positionMs() : this.#youtube.positionMs();
  }

  send(message: Record<string, string>) {
    (this.#streaming ? this.#stream : this.#youtube).send(message);
  }

  setVolume(volume: number) {
    this.#youtube.setVolume(volume);
    this.#stream.setVolume(volume);
  }

  destroy() {
    this.#youtube.destroy();
    this.#stream.destroy();
    this.#streaming = false;
  }
}
