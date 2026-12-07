import { t } from "@/i18n";
import { MusicAction, MusicPhase, type MusicRoomState, type MusicSearchResult } from "@/protocol/ludra/v1/models_pb";
import { ErrorCode } from "@/protocol/ludra/v1/server_pb";
import { ServerError, type Client } from "@/services/client";
import { MusicPlayer } from "@/services/music-player";
import { groupCall } from "@/stores/group-call.svelte";
import { preferences } from "@/stores/preferences.svelte";

export type MusicSnapshot = {
  conversationId: string;
  listening: boolean;
};

const tickEveryMs = 250;
const noticeDurationMs = 6000;
const errorDurationMs = 5000;
const clockSyncSamples = 4;
const clockSyncSpacingMs = 120;

class MusicStore {
  room = $state<MusicRoomState | null>(null);
  listening = $state(false);
  popupOpen = $state(false);
  positionMs = $state(0);
  query = $state("");
  results = $state<MusicSearchResult[]>([]);
  searching = $state(false);
  searched = $state(false);
  searchError = $state("");
  actionError = $state("");
  addingId = $state("");
  notice = $state("");
  thumbs = $state<Record<string, string>>({});
  detectedDuration = $state<{ itemId: string; seconds: number } | null>(null);
  detectedLiveItemId = $state("");

  active = $derived(!!this.room?.current && this.room.phase !== MusicPhase.IDLE);
  playing = $derived(this.room?.phase === MusicPhase.PLAYING);
  buffering = $derived(this.room?.phase === MusicPhase.BUFFERING);
  paused = $derived(this.room?.phase === MusicPhase.PAUSED);
  isLive = $derived(!!this.room?.current && this.detectedLiveItemId === this.room.current.itemId);
  effectiveDurationSeconds = $derived.by(() => {
    const current = this.room?.current;
    if (!current) {
      return 0;
    }
    if (current.durationSeconds > 0) {
      return current.durationSeconds;
    }
    return this.detectedDuration?.itemId === current.itemId ? this.detectedDuration.seconds : 0;
  });
  durationMs = $derived(this.effectiveDurationSeconds * 1000);
  progress = $derived(this.durationMs > 0 ? Math.min(100, Math.max(0, (this.positionMs / this.durationMs) * 100)) : 0);

  #client: Client | null = null;
  #player = new MusicPlayer();
  #clockOffsetMs = 0;
  #clockCalibrated = false;
  #clockSyncGeneration = 0;
  #tickTimer: number | undefined;
  #noticeTimer: number | undefined;
  #errorTimer: number | undefined;
  #searchGeneration = 0;
  #pendingState: MusicRoomState | null = null;
  #thumbRequests = new Map<string, Promise<void>>();

  constructor() {
    this.#player.setVolume(preferences.values.musicVolume);
    this.#player.onReady = (itemId) => this.#sendReady(itemId);
    this.#player.onUnplayable = (itemId) => this.#reportUnplayable(itemId);
    this.#player.onEnded = (itemId) => this.#reportEnded(itemId);
    this.#player.onDuration = (itemId, seconds) => {
      if (this.room?.current?.itemId === itemId && seconds > 0) {
        this.detectedDuration = { itemId, seconds };
      }
    };
    this.#player.onLive = (itemId) => {
      if (this.room?.current?.itemId === itemId) {
        this.detectedLiveItemId = itemId;
      }
    };
  }

  attach(client: Client) {
    this.#client = client;
    client.onMusicState = (state) => this.#apply(state);
    groupCall.onJoin = (conversationId) => this.#joinedCall(conversationId);
    groupCall.onLeave = () => this.#leaveCall();
    groupCall.onDeafen = (deafened) => this.#player.setDeafened(deafened);
    this.#player.setVolume(preferences.values.musicVolume);
    this.#player.setDeafened(groupCall.deafened);
  }

  detach() {
    this.#client = null;
    this.#leaveCall();
    this.#clearThumbs();
  }

  snapshot(): MusicSnapshot | null {
    const conversationId = groupCall.current?.conversationId;
    if (!conversationId || !this.listening) {
      return null;
    }
    return { conversationId, listening: true };
  }

  async restore(snapshot: MusicSnapshot) {
    if (!snapshot.listening || groupCall.current?.conversationId !== snapshot.conversationId) {
      return;
    }
    await this.setListening(true);
  }

  async search(raw: string) {
    const query = raw.trim();
    this.query = raw;
    this.searchError = "";

    if (!query) {
      this.#searchGeneration++;
      this.results = [];
      this.searching = false;
      this.searched = false;
      return;
    }

    if (!this.#client) {
      return;
    }

    const generation = ++this.#searchGeneration;
    this.searching = true;
    try {
      const results = await this.#client.searchMusic(query);
      if (generation !== this.#searchGeneration) {
        return;
      }
      this.results = results;
      this.searched = true;
      for (const item of results) {
        this.ensureThumb(item.videoId);
      }
    } catch (cause) {
      if (generation !== this.#searchGeneration) {
        return;
      }
      this.results = [];
      this.searched = true;
      this.searchError = describeSearchError(cause);
    } finally {
      if (generation === this.#searchGeneration) {
        this.searching = false;
      }
    }
  }

  clearSearch() {
    this.#searchGeneration++;
    this.query = "";
    this.results = [];
    this.searching = false;
    this.searched = false;
    this.searchError = "";
  }

  async setListening(next: boolean) {
    const conversationId = groupCall.current?.conversationId;
    if (!this.#client || !conversationId) {
      return;
    }
    const previous = this.listening;
    this.listening = next;
    if (!next) {
      this.#clockSyncGeneration++;
      this.#clockCalibrated = false;
      this.#player.destroy();
    } else if (!previous) {
      void this.#calibrateClock();
    }
    try {
      const state = await this.#client.setMusicListening(conversationId, next);
      this.#apply(state);
    } catch (cause) {
      this.listening = previous;
      this.#showActionError(describeActionError(cause));
      if (!previous) {
        this.#clockSyncGeneration++;
        this.#clockCalibrated = false;
        this.#player.destroy();
      } else {
        this.#syncPlayer();
      }
    }
  }

  async add(videoId: string): Promise<boolean> {
    const conversationId = groupCall.current?.conversationId;
    if (!this.#client || !conversationId || this.addingId) {
      return false;
    }
    this.addingId = videoId;
    try {
      if (!this.listening) {
        this.listening = true;
        void this.#calibrateClock();
        const listened = await this.#client.setMusicListening(conversationId, true);
        this.#apply(listened);
      }
      const state = await this.#client.addMusic(conversationId, videoId);
      this.#apply(state);
      return true;
    } catch (cause) {
      this.#showActionError(describeActionError(cause));
      return false;
    } finally {
      this.addingId = "";
    }
  }

  async remove(itemId: string) {
    const conversationId = groupCall.current?.conversationId;
    if (!this.#client || !conversationId) {
      return;
    }
    try {
      const state = await this.#client.removeMusic(conversationId, itemId);
      this.#apply(state);
    } catch (cause) {
      this.#showActionError(describeActionError(cause));
    }
  }

  async togglePlay() {
    if (!this.room?.current) {
      return;
    }
    const action = this.room.phase === MusicPhase.PLAYING ? MusicAction.PAUSE : MusicAction.PLAY;
    await this.#control(action);
  }

  async skip() {
    if (!this.room?.current) {
      return;
    }
    await this.#control(MusicAction.SKIP);
  }

  setVolume(volume: number) {
    const clamped = Math.min(Math.max(Math.round(volume), 0), 100);
    preferences.set("musicVolume", clamped);
    this.#player.setVolume(clamped);
  }

  openPopup() {
    if (groupCall.current) {
      this.popupOpen = true;
    }
  }

  closePopup() {
    this.popupOpen = false;
  }

  togglePopup() {
    if (groupCall.current) {
      this.popupOpen = !this.popupOpen;
    }
  }

  dismissNotice() {
    window.clearTimeout(this.#noticeTimer);
    this.notice = "";
  }

  ensureThumb(videoId: string) {
    if (!videoId || !this.#client || this.thumbs[videoId] || this.#thumbRequests.has(videoId)) {
      return;
    }
    const request = this.#client
      .musicThumb(videoId)
      .then(({ data, mime }) => {
        if (!data.length) {
          return;
        }
        const url = URL.createObjectURL(new Blob([data as Uint8Array<ArrayBuffer>], { type: mime || "image/jpeg" }));
        this.thumbs[videoId] = url;
      })
      .catch(() => undefined)
      .finally(() => {
        this.#thumbRequests.delete(videoId);
      });
    this.#thumbRequests.set(videoId, request);
  }

  async #control(action: MusicAction, itemId = "") {
    const conversationId = groupCall.current?.conversationId;
    if (!this.#client || !conversationId) {
      return;
    }
    try {
      const state = await this.#client.controlMusic(conversationId, action, itemId);
      this.#apply(state);
    } catch (cause) {
      this.#showActionError(describeActionError(cause));
    }
  }

  #sendReady(itemId: string) {
    const conversationId = groupCall.current?.conversationId;
    if (!this.#client || !conversationId || !this.listening) {
      return;
    }
    this.#client
      .readyMusic(conversationId, itemId)
      .then((state) => {
        if (state) {
          this.#apply(state);
        }
      })
      .catch(() => undefined);
  }

  #reportUnplayable(itemId: string) {
    const conversationId = groupCall.current?.conversationId;
    if (!this.#client || !conversationId || !this.listening) {
      return;
    }
    this.#control(MusicAction.UNPLAYABLE, itemId).catch(() => undefined);
  }

  #reportEnded(itemId: string) {
    const conversationId = groupCall.current?.conversationId;
    if (!this.#client || !conversationId || !this.listening) {
      return;
    }
    this.#control(MusicAction.ENDED, itemId).catch(() => undefined);
  }

  async #calibrateClock() {
    const client = this.#client;
    if (!client) {
      return;
    }
    const generation = ++this.#clockSyncGeneration;
    let best: { rtt: number; offsetMs: number } | null = null;
    for (let i = 0; i < clockSyncSamples; i++) {
      if (generation !== this.#clockSyncGeneration || this.#client !== client || !this.listening) {
        return;
      }
      const sample = await client.measureClockOffset();
      if (generation !== this.#clockSyncGeneration || this.#client !== client || !this.listening) {
        return;
      }
      if (sample && (!best || sample.rtt < best.rtt)) {
        best = sample;
        this.#clockOffsetMs = Math.round(best.offsetMs);
        this.#clockCalibrated = true;
        this.#syncTicker();
        this.#syncPlayer();
      }
      if (i + 1 < clockSyncSamples) {
        await new Promise<void>((resolve) => window.setTimeout(resolve, clockSyncSpacingMs));
      }
    }
  }

  #joinedCall(conversationId: string) {
    const pending = this.#pendingState;
    this.#pendingState = null;
    if (pending && pending.conversationId === conversationId) {
      this.#apply(pending);
    }
  }

  #apply(state: MusicRoomState) {
    const activeCall = groupCall.current?.conversationId;
    if (!activeCall) {
      this.#pendingState = state;
      return;
    }
    if (state.conversationId !== activeCall) {
      return;
    }
    this.#pendingState = null;
    if (!this.#clockCalibrated && state.serverNowMs > 0n) {
      this.#clockOffsetMs = Number(state.serverNowMs) - Date.now();
    }
    if (this.detectedDuration && this.detectedDuration.itemId !== state.current?.itemId) {
      this.detectedDuration = null;
    }
    if (this.detectedLiveItemId && this.detectedLiveItemId !== state.current?.itemId) {
      this.detectedLiveItemId = "";
    }
    this.room = state;

    if (state.notice === "unplayable") {
      this.#showNotice(t("music.trackSkipped"));
    }

    if (state.current) {
      this.ensureThumb(state.current.videoId);
    }
    for (const track of state.queue) {
      this.ensureThumb(track.videoId);
    }

    this.#syncTicker();
    this.#syncPlayer();
  }

  #syncTicker() {
    window.clearInterval(this.#tickTimer);
    this.#tickTimer = undefined;

    const room = this.room;
    if (!room?.current || room.phase === MusicPhase.IDLE || room.phase === MusicPhase.BUFFERING) {
      this.positionMs = 0;
      return;
    }
    if (room.phase === MusicPhase.PAUSED) {
      this.positionMs = room.pausedAtMs;
      return;
    }

    const update = () => {
      const current = this.room;
      if (!current?.current || current.phase !== MusicPhase.PLAYING) {
        return;
      }
      const elapsed = Date.now() + this.#clockOffsetMs - Number(current.startedAtMs);
      const durationSeconds = this.effectiveDurationSeconds;
      const limit = durationSeconds > 0 ? durationSeconds * 1000 : Number.POSITIVE_INFINITY;
      this.positionMs = Math.max(0, Math.min(limit, elapsed));
    };
    update();
    this.#tickTimer = window.setInterval(update, tickEveryMs);
  }

  #syncPlayer() {
    const room = this.room;
    if (!this.listening || !room?.current || room.phase === MusicPhase.IDLE) {
      this.#player.destroy();
      return;
    }
    this.#player.setVolume(preferences.values.musicVolume);
    this.#player.setDeafened(groupCall.deafened);
    this.#player.sync({
      itemId: room.current.itemId,
      videoId: room.current.videoId,
      durationSeconds: room.current.durationSeconds,
      phase: room.phase,
      startedAtMs: Number(room.startedAtMs),
      pausedAtMs: room.pausedAtMs,
      clockOffsetMs: this.#clockOffsetMs,
    });
  }

  #leaveCall() {
    this.#player.destroy();
    this.#clockSyncGeneration++;
    this.#clockCalibrated = false;
    this.#clockOffsetMs = 0;
    window.clearInterval(this.#tickTimer);
    window.clearTimeout(this.#noticeTimer);
    window.clearTimeout(this.#errorTimer);
    this.#tickTimer = undefined;
    this.#noticeTimer = undefined;
    this.#errorTimer = undefined;
    this.room = null;
    this.#pendingState = null;
    this.detectedDuration = null;
    this.detectedLiveItemId = "";
    this.listening = false;
    this.popupOpen = false;
    this.positionMs = 0;
    this.addingId = "";
    this.notice = "";
    this.actionError = "";
    this.clearSearch();
  }

  #clearThumbs() {
    for (const url of Object.values(this.thumbs)) {
      URL.revokeObjectURL(url);
    }
    this.thumbs = {};
    this.#thumbRequests.clear();
  }

  #showNotice(message: string) {
    this.notice = message;
    window.clearTimeout(this.#noticeTimer);
    this.#noticeTimer = window.setTimeout(() => (this.notice = ""), noticeDurationMs);
  }

  #showActionError(message: string) {
    this.actionError = message;
    window.clearTimeout(this.#errorTimer);
    this.#errorTimer = window.setTimeout(() => (this.actionError = ""), errorDurationMs);
  }
}

export function formatMusicTime(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const pad = (value: number) => String(value).padStart(2, "0");
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(secs)}` : `${minutes}:${pad(secs)}`;
}

function describeSearchError(cause: unknown): string {
  if (cause instanceof ServerError) {
    if (cause.code === ErrorCode.TOO_MANY_REQUESTS) {
      return t("common.tooManyRequests");
    }
    if (cause.code === ErrorCode.QUOTA_EXCEEDED) {
      return t("music.quotaExceeded");
    }
    if (cause.code === ErrorCode.UNAVAILABLE) {
      return t("music.searchUnavailable");
    }
  }
  return t("music.searchFailed");
}

function describeActionError(cause: unknown): string {
  if (cause instanceof ServerError) {
    if (cause.code === ErrorCode.TOO_MANY_REQUESTS) {
      return t("common.tooManyRequests");
    }
    if (cause.code === ErrorCode.QUOTA_EXCEEDED) {
      return t("music.queueFull");
    }
    if (cause.code === ErrorCode.INVALID_REQUEST) {
      return t("music.trackUnavailable");
    }
  }
  return t("music.actionFailed");
}

export const music = new MusicStore();
