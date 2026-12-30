import { t } from "@/i18n";
import {
  MusicAction,
  MusicMedia,
  MusicPhase,
  type MusicRoomState,
  type MusicSearchResult,
} from "@/protocol/ludra/v1/models_pb";
import { ErrorCode } from "@/protocol/ludra/v1/server_pb";
import { ServerError, type Client } from "@/services/client";
import type { MediaPlayer } from "@/services/watch-player";
import { groupCall } from "@/stores/group-call.svelte";

const tickEveryMs = 250;
const noticeDurationMs = 6000;
const errorDurationMs = 5000;
const clockSyncSamples = 4;
const clockSyncSpacingMs = 120;
const maxThumbs = 150;

type MediaKind = "music" | "video";

export abstract class MediaRoom {
  room = $state<MusicRoomState | null>(null);
  popupOpen = $state(false);
  popupAnchor = $state.raw<HTMLElement | null>(null);
  history = $state.raw<{ top: MusicSearchResult[]; mine: MusicSearchResult[] } | null>(null);
  historyFailed = $state(false);
  positionMs = $state(0);
  query = $state("");
  results = $state<MusicSearchResult[]>([]);
  searching = $state(false);
  searched = $state(false);
  searchError = $state("");
  playlistLink = $state("");
  addingList = $state(false);
  actionError = $state("");
  addingId = $state("");
  notice = $state("");
  thumbs = $state<Record<string, string>>({});
  detectedDuration = $state<{ itemId: string; seconds: number } | null>(null);
  detectedLiveItemId = $state("");

  active = $derived(!!this.room?.current && this.room.phase !== MusicPhase.IDLE);
  playing = $derived(this.room?.phase === MusicPhase.PLAYING);
  buffering = $derived(this.room?.phase === MusicPhase.BUFFERING);
  isLive = $derived(
    !!this.room?.current && (this.room.current.live || this.detectedLiveItemId === this.room.current.itemId),
  );
  effectiveDurationSeconds = $derived.by(() => {
    const current = this.room?.current;
    if (!current || this.isLive) {
      return 0;
    }
    if (current.durationSeconds > 0) {
      return current.durationSeconds;
    }
    return this.detectedDuration?.itemId === current.itemId ? this.detectedDuration.seconds : 0;
  });
  durationMs = $derived(this.effectiveDurationSeconds * 1000);
  progress = $derived.by(() => {
    if (this.isLive) {
      return 100;
    }
    return this.durationMs > 0 ? Math.min(100, Math.max(0, (this.positionMs / this.durationMs) * 100)) : 0;
  });

  onPopupOpen: () => void = () => {};

  readonly kind: MediaKind;
  protected readonly media: MusicMedia;
  protected readonly player: MediaPlayer;
  protected client: Client | null = null;
  protected clockOffsetMs = 0;
  #clockCalibrated = false;
  #clockSyncGeneration = 0;
  #tickTimer: number | undefined;
  #noticeTimer: number | undefined;
  #errorTimer: number | undefined;
  #searchGeneration = 0;
  #pendingState: MusicRoomState | null = null;
  #thumbRequests = new Map<string, Promise<void>>();

  constructor(kind: MediaKind, player: MediaPlayer) {
    this.kind = kind;
    this.media = kind === "video" ? MusicMedia.VIDEO : MusicMedia.UNSPECIFIED;
    this.player = player;
    player.onReady = (itemId) => this.#sendReady(itemId);
    player.onUnplayable = (itemId) => void this.#control(MusicAction.UNPLAYABLE, itemId);
    player.onEnded = (itemId) => void this.#control(MusicAction.ENDED, itemId);
    player.onDuration = (itemId, seconds) => {
      if (this.room?.current?.itemId === itemId && seconds > 0) {
        this.detectedDuration = { itemId, seconds };
      }
    };
    player.onLive = (itemId) => {
      if (this.room?.current?.itemId === itemId) {
        this.detectedLiveItemId = itemId;
      }
    };
  }

  get callId(): string | null {
    return groupCall.current?.conversationId ?? null;
  }

  abstract get listening(): boolean;

  protected abstract syncPlayer(): void;

  protected applied(_state: MusicRoomState) {}

  protected skipped() {}

  protected startedByMe() {}

  protected resetCall() {}

  attach(client: Client) {
    this.client = client;
  }

  detach() {
    this.client = null;
    this.leaveCall();
    this.#clearThumbs();
  }

  suspend() {
    this.client = null;
    this.#clockSyncGeneration++;
  }

  resumedCall(conversationId: string) {
    void this.#calibrateClock();
    void this.listen(conversationId, this.listening);
  }

  joinedCall(conversationId: string) {
    const pending = this.#pendingState;
    this.#pendingState = null;
    if (pending && pending.conversationId === conversationId) {
      this.apply(pending);
    }
    void this.#calibrateClock();
    void this.listen(conversationId, this.listening);
  }

  leaveCall() {
    this.resetCall();
    this.player.destroy();
    this.#clockSyncGeneration++;
    this.#clockCalibrated = false;
    this.clockOffsetMs = 0;
    window.clearInterval(this.#tickTimer);
    window.clearTimeout(this.#noticeTimer);
    window.clearTimeout(this.#errorTimer);
    this.#tickTimer = undefined;
    this.#noticeTimer = undefined;
    this.#errorTimer = undefined;
    this.room = null;
    this.#pendingState = null;
    this.history = null;
    this.historyFailed = false;
    this.detectedDuration = null;
    this.detectedLiveItemId = "";
    this.popupOpen = false;
    this.positionMs = 0;
    this.addingId = "";
    this.notice = "";
    this.actionError = "";
    this.clearSearch();
  }

  apply(state: MusicRoomState) {
    const activeCall = this.callId;
    if (!activeCall) {
      this.#pendingState = state;
      return;
    }
    if (state.conversationId !== activeCall) {
      return;
    }
    this.#pendingState = null;
    if (!this.#clockCalibrated && state.serverNowMs > 0n) {
      this.clockOffsetMs = Number(state.serverNowMs) - Date.now();
    }
    if (this.detectedDuration && this.detectedDuration.itemId !== state.current?.itemId) {
      this.detectedDuration = null;
    }
    if (this.detectedLiveItemId && this.detectedLiveItemId !== state.current?.itemId) {
      this.detectedLiveItemId = "";
    }
    const repeated = this.room?.notice === state.notice && this.room?.current?.itemId === state.current?.itemId;
    this.room = state;

    if (state.notice === "unplayable" && !repeated) {
      this.#showNotice(t(`${this.kind}.trackSkipped`));
      this.skipped();
    }

    if (state.current) {
      this.ensureThumb(state.current.videoId);
    }
    for (const track of state.queue) {
      this.ensureThumb(track.videoId);
    }

    this.#syncTicker();
    this.applied(state);
    this.syncPlayer();
  }

  async search(raw: string) {
    const query = raw.trim();
    this.query = raw;
    this.searchError = "";

    if (!query) {
      this.#searchGeneration++;
      this.playlistLink = "";
      this.results = [];
      this.searching = false;
      this.searched = false;
      return;
    }

    if (!this.client) {
      return;
    }

    const generation = ++this.#searchGeneration;
    this.searching = true;
    try {
      const { results, playlist } = await this.client.searchMusic(query, this.media);
      if (generation !== this.#searchGeneration) {
        return;
      }
      this.playlistLink = playlist ? query : "";
      this.results = results;
      this.searched = true;
      for (const item of results) {
        this.ensureThumb(item.videoId);
      }
    } catch (cause) {
      if (generation !== this.#searchGeneration) {
        return;
      }
      this.playlistLink = "";
      this.results = [];
      this.searched = true;
      this.searchError = this.#describeSearchError(cause);
    } finally {
      if (generation === this.#searchGeneration) {
        this.searching = false;
      }
    }
  }

  clearSearch() {
    this.#searchGeneration++;
    this.playlistLink = "";
    this.query = "";
    this.results = [];
    this.searching = false;
    this.searched = false;
    this.searchError = "";
  }

  async loadHistory() {
    const client = this.client;
    const conversationId = this.callId;
    if (!client || !conversationId) {
      return;
    }
    try {
      const { top, mine } = await client.musicHistory(this.media);
      if (this.callId !== conversationId) {
        return;
      }
      this.history = { top, mine };
      this.historyFailed = false;
      for (const item of [...top, ...mine]) {
        this.ensureThumb(item.videoId);
      }
    } catch {
      this.historyFailed = true;
    }
  }

  async add(videoId: string): Promise<boolean> {
    const conversationId = this.callId;
    if (!this.client || !conversationId || this.addingId) {
      return false;
    }
    const idle = !this.active;
    this.addingId = videoId;
    try {
      const state = await this.client.addMusic(conversationId, videoId, this.media);
      if (this.callId !== conversationId) {
        return false;
      }
      this.apply(state);
      if (idle && this.room?.current?.videoId === videoId) {
        this.startedByMe();
      }
      return true;
    } catch (cause) {
      this.#showActionError(this.#describeActionError(cause));
      return false;
    } finally {
      this.addingId = "";
    }
  }

  async addList(): Promise<boolean> {
    const conversationId = this.callId;
    const link = this.playlistLink;
    if (!this.client || !conversationId || !link || this.addingList) {
      return false;
    }
    this.addingList = true;
    const idle = !this.active;
    const total = this.results.length;
    const known = new Set(trackIds(this.room));
    try {
      const state = await this.client.addMusicList(conversationId, link, this.media);
      if (this.callId !== conversationId) {
        return false;
      }
      this.apply(state);
      const added = trackIds(state).filter((id) => !known.has(id)).length;
      if (added < total) {
        this.#showActionError(t(`${this.kind}.partlyAdded`, { added, total }));
      }
      if (idle && this.active) {
        this.startedByMe();
      }
      return true;
    } catch (cause) {
      this.#showActionError(this.#describeActionError(cause));
      return false;
    } finally {
      this.addingList = false;
    }
  }

  async remove(itemId: string) {
    const conversationId = this.callId;
    if (!this.client || !conversationId) {
      return;
    }
    try {
      this.#applyReply(conversationId, await this.client.removeMusic(conversationId, itemId, this.media));
    } catch (cause) {
      this.#failed(conversationId, cause);
    }
  }

  async clear() {
    const conversationId = this.callId;
    if (!this.client || !conversationId) {
      return;
    }
    try {
      this.#applyReply(conversationId, await this.client.clearMusic(conversationId, this.media));
    } catch (cause) {
      this.#failed(conversationId, cause);
    }
  }

  async move(itemId: string, position: number) {
    const conversationId = this.callId;
    const before = this.room;
    const item = before?.queue.find((track) => track.itemId === itemId);
    if (!this.client || !conversationId || !before || !item) {
      return;
    }
    const queue = before.queue.filter((track) => track !== item);
    queue.splice(position, 0, item);
    this.room = { ...before, queue };
    const moved = this.room;
    try {
      this.#applyReply(
        conversationId,
        await this.client.controlMusic(conversationId, MusicAction.MOVE, this.media, itemId, position),
      );
    } catch (cause) {
      if (this.callId === conversationId && this.room === moved) {
        this.room = before;
      }
      this.#failed(conversationId, cause);
    }
  }

  async seek(positionMs: number) {
    const current = this.room?.current;
    if (!current || this.isLive) {
      return;
    }
    const target = Math.round(Math.min(Math.max(0, positionMs), this.durationMs || positionMs));
    this.positionMs = target;
    await this.#control(MusicAction.SEEK, current.itemId, target);
  }

  async togglePlay() {
    if (!this.room?.current) {
      return;
    }
    await this.#control(this.room.phase === MusicPhase.PLAYING ? MusicAction.PAUSE : MusicAction.PLAY);
  }

  async skip() {
    if (!this.room?.current) {
      return;
    }
    await this.#control(MusicAction.SKIP, this.room.current.itemId);
  }

  openPopup(anchor: HTMLElement | null = null) {
    if (this.callId) {
      this.onPopupOpen();
      this.popupAnchor = anchor;
      this.popupOpen = true;
    }
  }

  closePopup() {
    this.popupOpen = false;
  }

  togglePopup(anchor: HTMLElement | null = null) {
    if (this.popupOpen && this.popupAnchor === anchor) {
      this.closePopup();
    } else {
      this.openPopup(anchor);
    }
  }

  dismissNotice() {
    window.clearTimeout(this.#noticeTimer);
    this.notice = "";
  }

  ensureThumb(videoId: string) {
    if (!videoId || !this.client || this.thumbs[videoId] || this.#thumbRequests.has(videoId)) {
      return;
    }
    const request = this.client
      .musicThumb(videoId)
      .then(({ data, mime }) => {
        if (!data.length) {
          return;
        }
        const url = URL.createObjectURL(new Blob([data as Uint8Array<ArrayBuffer>], { type: mime || "image/jpeg" }));
        this.thumbs[videoId] = url;
        this.#trimThumbs();
      })
      .catch(() => undefined)
      .finally(() => {
        this.#thumbRequests.delete(videoId);
      });
    this.#thumbRequests.set(videoId, request);
  }

  #trimThumbs() {
    const ids = Object.keys(this.thumbs);
    if (ids.length <= maxThumbs) {
      return;
    }
    const kept = new Set([this.room?.current?.videoId, ...(this.room?.queue ?? []).map(({ videoId }) => videoId)]);
    for (const id of ids) {
      if (Object.keys(this.thumbs).length <= maxThumbs) {
        break;
      }
      if (!kept.has(id)) {
        URL.revokeObjectURL(this.thumbs[id]);
        delete this.thumbs[id];
      }
    }
  }

  protected async listen(conversationId: string, listening: boolean) {
    const client = this.client;
    if (!client) {
      return;
    }
    try {
      this.#applyReply(conversationId, await client.setMusicListening(conversationId, listening, this.media));
    } catch (cause) {
      this.#failed(conversationId, cause);
    }
  }

  #applyReply(conversationId: string, state: MusicRoomState) {
    if (this.callId === conversationId) {
      this.apply(state);
    }
  }

  #failed(conversationId: string, cause: unknown) {
    if (this.callId === conversationId) {
      this.#showActionError(this.#describeActionError(cause));
    }
  }

  async #control(action: MusicAction, itemId = "", position = 0) {
    const conversationId = this.callId;
    if (!this.client || !conversationId) {
      return;
    }
    try {
      this.#applyReply(
        conversationId,
        await this.client.controlMusic(conversationId, action, this.media, itemId, position),
      );
    } catch (cause) {
      this.#failed(conversationId, cause);
    }
  }

  #sendReady(itemId: string) {
    const conversationId = this.callId;
    if (!this.client || !conversationId) {
      return;
    }
    this.client
      .readyMusic(conversationId, itemId, this.media)
      .then((state) => {
        if (state) {
          this.#applyReply(conversationId, state);
        }
      })
      .catch(() => undefined);
  }

  async #calibrateClock() {
    const client = this.client;
    if (!client) {
      return;
    }
    const generation = ++this.#clockSyncGeneration;
    let best: { rtt: number; offsetMs: number } | null = null;
    for (let i = 0; i < clockSyncSamples; i++) {
      if (generation !== this.#clockSyncGeneration || this.client !== client) {
        return;
      }
      const sample = await client.measureClockOffset();
      if (generation !== this.#clockSyncGeneration || this.client !== client) {
        return;
      }
      if (sample && (!best || sample.rtt < best.rtt)) {
        best = sample;
        this.clockOffsetMs = Math.round(best.offsetMs);
        this.#clockCalibrated = true;
        this.#syncTicker();
        this.syncPlayer();
      }
      if (i + 1 < clockSyncSamples) {
        await new Promise<void>((resolve) => window.setTimeout(resolve, clockSyncSpacingMs));
      }
    }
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
      const elapsed = Date.now() + this.clockOffsetMs - Number(current.startedAtMs);
      const durationSeconds = this.effectiveDurationSeconds;
      const limit = durationSeconds > 0 ? durationSeconds * 1000 : Number.POSITIVE_INFINITY;
      this.positionMs = Math.max(0, Math.min(limit, elapsed));
    };
    update();
    this.#tickTimer = window.setInterval(update, tickEveryMs);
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

  #describeSearchError(cause: unknown): string {
    if (cause instanceof ServerError) {
      if (cause.code === ErrorCode.TOO_MANY_REQUESTS) {
        return t("common.tooManyRequests");
      }
      if (cause.code === ErrorCode.QUOTA_EXCEEDED) {
        return t(`${this.kind}.quotaExceeded`);
      }
      if (cause.code === ErrorCode.UNAVAILABLE) {
        return t(`${this.kind}.searchUnavailable`);
      }
      if (cause.code === ErrorCode.NOT_FOUND && this.kind === "video") {
        return t("video.streamOffline");
      }
    }
    return t(`${this.kind}.searchFailed`);
  }

  #describeActionError(cause: unknown): string {
    if (cause instanceof ServerError) {
      if (cause.code === ErrorCode.TOO_MANY_REQUESTS) {
        return t("common.tooManyRequests");
      }
      if (cause.code === ErrorCode.QUOTA_EXCEEDED) {
        return t(`${this.kind}.queueFull`);
      }
      if (cause.code === ErrorCode.INVALID_REQUEST) {
        return t(`${this.kind}.trackUnavailable`);
      }
    }
    return t(`${this.kind}.actionFailed`);
  }
}

function trackIds(room: MusicRoomState | null): string[] {
  return [room?.current, ...(room?.queue ?? [])].flatMap((track) => (track ? [track.itemId] : []));
}

export function formatMediaTime(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const pad = (value: number) => String(value).padStart(2, "0");
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(secs)}` : `${minutes}:${pad(secs)}`;
}
