import { stageTransition } from "@/helpers/transition";
import { MusicAction, MusicPhase, type MusicRoomState } from "@/protocol/ludra/v1/models_pb";
import type { Client } from "@/services/client";
import { isStreamId } from "@/services/stream-player";
import { WatchPlayer } from "@/services/watch-player";
import type { CaptionTrack, FrameReport } from "@/services/youtube-player";
import { groupCall } from "@/stores/group-call.svelte";
import { MediaRoom } from "@/stores/media-room.svelte";
import { preferences } from "@/stores/preferences.svelte";

const stage: { element: HTMLElement | null } = { element: null };
const showAnywayMs = 6000;

class VideoStore extends MediaRoom {
  watching = $state(false);
  shown = $state(false);
  closing = $state(false);
  feedback = $state.raw<{ name: string; action: MusicAction; seconds: number } | null>(null);
  rolling = $state(false);
  levels = $state.raw<string[]>([]);
  captions = $state.raw<CaptionTrack[]>([]);
  caption = $state("");
  storyboard = $state("");

  #area = $state.raw<HTMLElement | null>(null);
  #itemId = "";
  #configured = false;
  #wanted = "";
  #closePopupWhenShown = false;
  #showTimer: number | undefined;

  constructor() {
    super("video", new WatchPlayer(() => stage.element));
    this.player.onFrame = (report) => this.#report(report);
    this.player.onPlaying = (playing) => (this.rolling = playing);
    this.player.onPlayable = () => this.#show();
    const unplayable = this.player.onUnplayable;
    this.player.onUnplayable = (itemId) => {
      window.clearTimeout(this.#showTimer);
      unplayable(itemId);
    };
    document.addEventListener("visibilitychange", () => this.#applyQuality());
  }

  get area(): HTMLElement | null {
    return this.#area;
  }

  set area(element: HTMLElement | null) {
    this.#area = element;
    this.#applyQuality();
  }

  get streaming(): boolean {
    return isStreamId(this.room?.current?.videoId ?? "");
  }

  get listening(): boolean {
    return this.watching;
  }

  attach(client: Client) {
    super.attach(client);
    client.onVideoState = (state) => this.apply(state);
  }

  watch(verify = false) {
    const conversationId = this.callId;
    if (!conversationId || !this.active || this.watching) {
      return;
    }
    this.watching = true;
    if (verify) {
      this.#showTimer = window.setTimeout(() => this.#show(), showAnywayMs);
    } else {
      this.shown = true;
    }
    void this.listen(conversationId, true);
  }

  async joinWatching(conversationId: string, selfId: string) {
    await groupCall.join(conversationId, selfId);
    if (this.callId === conversationId) {
      this.#wanted = conversationId;
      this.#watchWanted();
    }
  }

  unwatch() {
    if (!this.watching) {
      return;
    }
    this.#stop();
    const conversationId = this.callId;
    if (conversationId) {
      void this.listen(conversationId, false);
    }
  }

  mount(element: HTMLElement): () => void {
    stage.element = element;
    this.syncPlayer();
    return () => {
      stage.element = null;
      this.#configured = false;
      this.player.destroy();
    };
  }

  async togglePlay() {
    if (!this.isLive) {
      await super.togglePlay();
    }
  }

  setVolume(volume: number) {
    const clamped = Math.min(Math.max(Math.round(volume), 0), 100);
    preferences.set("videoVolume", clamped);
    this.player.setVolume(clamped);
  }

  toggleMute() {
    if (preferences.values.videoVolume > 0) {
      preferences.set("videoUnmutedVolume", preferences.values.videoVolume);
      this.setVolume(0);
    } else {
      this.setVolume(preferences.values.videoUnmutedVolume);
    }
  }

  setQuality(level: string) {
    preferences.set("videoQuality", level);
    this.#applyQuality();
  }

  #applyQuality() {
    if (!this.#configured) {
      return;
    }
    const shown = this.#area !== null && !document.hidden;
    this.player.send({ type: "quality", value: shown ? preferences.values.videoQuality : "tiny" });
  }

  setCaption(id: string) {
    this.caption = id;
    this.player.send({ type: "captions", value: id });
  }

  protected skipped() {
    if (this.watching && !this.popupOpen) {
      this.openPopup();
    }
  }

  protected applied(state: MusicRoomState) {
    const itemId = state.current?.itemId ?? "";
    if (itemId !== this.#itemId) {
      this.#itemId = itemId;
      this.#configured = false;
      this.#forgetFrame();
    }
    if (this.watching) {
      if (state.actorName) {
        const positionMs =
          state.phase === MusicPhase.PAUSED ? state.pausedAtMs : Number(state.serverNowMs - state.startedAtMs);
        this.feedback = { name: state.actorName, action: state.actorAction, seconds: positionMs / 1000 };
      }
      if (itemId) {
        this.closing = false;
      } else {
        this.#close();
      }
    }
    this.#watchWanted();
  }

  protected startedByMe() {
    this.#closePopupWhenShown = true;
    this.watch(!this.streaming);
    if (this.streaming) {
      this.#closePopupWhenShown = false;
      this.closePopup();
    }
  }

  protected syncPlayer() {
    if (this.closing) {
      return;
    }
    const room = this.room;
    if (!this.watching || !room?.current || room.phase === MusicPhase.IDLE) {
      this.#configured = false;
      this.player.destroy();
      return;
    }
    this.player.setVolume(preferences.values.videoVolume);
    this.player.sync({
      itemId: room.current.itemId,
      videoId: room.current.videoId,
      durationSeconds: room.current.durationSeconds,
      phase: room.phase,
      startedAtMs: Number(room.startedAtMs),
      pausedAtMs: room.pausedAtMs,
      clockOffsetMs: this.clockOffsetMs,
      live: room.current.live,
    });
  }

  protected resetCall() {
    this.#stop();
    this.#wanted = "";
    this.#itemId = "";
  }

  #watchWanted() {
    if (this.#wanted && this.#wanted === this.callId && this.room) {
      this.#wanted = "";
      this.watch();
    }
  }

  #show() {
    window.clearTimeout(this.#showTimer);
    if (!this.watching || this.shown) {
      return;
    }
    this.shown = true;
    if (this.#closePopupWhenShown) {
      this.#closePopupWhenShown = false;
      this.closePopup();
    }
  }

  #close() {
    if (this.closing) {
      return;
    }
    if (!this.shown) {
      this.unwatch();
      return;
    }
    this.closing = true;
    stageTransition(() => {
      if (this.closing) {
        this.unwatch();
      }
    });
  }

  #stop() {
    this.closing = false;
    this.watching = false;
    this.shown = false;
    this.#closePopupWhenShown = false;
    window.clearTimeout(this.#showTimer);
    this.feedback = null;
    this.#forgetFrame();
    this.#configured = false;
    this.player.destroy();
  }

  #forgetFrame() {
    this.levels = [];
    this.captions = [];
    this.caption = "";
    this.storyboard = "";
  }

  #report(report: FrameReport) {
    if (report.videoId !== this.room?.current?.videoId) {
      return;
    }
    if (!this.#configured) {
      this.#configured = true;
      this.#applyQuality();
      this.player.send({ type: "captions", value: this.caption });
    }
    this.levels = report.levels;
    this.captions = report.captions;
    this.storyboard = report.storyboard;
    if (report.live && this.room?.current) {
      this.detectedLiveItemId = this.room.current.itemId;
    }
  }
}

export const video = new VideoStore();
