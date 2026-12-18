import { MusicPhase } from "@/protocol/ludra/v1/models_pb";
import type { Client } from "@/services/client";
import { YouTubePlayer } from "@/services/youtube-player";
import { MediaRoom } from "@/stores/media-room.svelte";
import { preferences } from "@/stores/preferences.svelte";

const savedOffsets = 200;
const clickReactionMs = 300;

type Lyrics = {
  itemId: string;
  status: "loading" | "ready" | "missing" | "unavailable";
  synced: boolean;
  lines: { startMs: number; text: string }[];
};

class MusicStore extends MediaRoom {
  lyrics = $state.raw<Lyrics | null>(null);

  constructor() {
    super("music", new YouTubePlayer({ params: { ludra: "music" } }));
    this.player.setVolume(preferences.values.musicVolume);
  }

  get listening(): boolean {
    return true;
  }

  attach(client: Client) {
    super.attach(client);
    client.onMusicState = (state) => this.apply(state);
    this.player.setVolume(preferences.values.musicVolume);
  }

  protected syncPlayer() {
    const room = this.room;
    if (!room?.current || room.phase === MusicPhase.IDLE) {
      this.player.destroy();
      return;
    }
    this.player.setVolume(preferences.values.musicVolume);
    this.player.sync({
      itemId: room.current.itemId,
      videoId: room.current.videoId,
      durationSeconds: room.current.durationSeconds,
      phase: room.phase,
      startedAtMs: Number(room.startedAtMs),
      pausedAtMs: room.pausedAtMs,
      clockOffsetMs: this.clockOffsetMs,
    });
  }

  protected resetCall() {
    this.lyrics = null;
  }

  setVolume(volume: number) {
    const clamped = Math.min(Math.max(Math.round(volume), 0), 100);
    preferences.set("musicVolume", clamped);
    this.player.setVolume(clamped);
  }

  keepVolume() {
    if (preferences.values.musicVolume > 0) {
      preferences.set("musicUnmutedVolume", preferences.values.musicVolume);
    }
  }

  toggleMute() {
    if (preferences.values.musicVolume > 0) {
      this.keepVolume();
      this.setVolume(0);
    } else {
      this.setVolume(preferences.values.musicUnmutedVolume);
    }
  }

  async loadLyrics(itemId: string) {
    const client = this.client;
    const conversationId = this.callId;
    const status = this.lyrics?.itemId === itemId ? this.lyrics.status : null;
    const known = status === "loading" || status === "ready";
    if (!client || !conversationId || known) {
      return;
    }
    const empty = { itemId, synced: false, lines: [] };
    this.lyrics = { ...empty, status: "loading" };
    let loaded: Lyrics = { ...empty, status: "missing" };
    try {
      const { lines, synced } = await client.musicLyrics(conversationId, itemId);
      if (lines.length > 0) {
        loaded = { itemId, status: "ready", synced, lines: lines.map(({ startMs, text }) => ({ startMs, text })) };
      }
    } catch {
      loaded = { ...empty, status: "unavailable" };
    }
    if (this.lyrics?.itemId === itemId) {
      this.lyrics = loaded;
    }
  }

  async serverClockOffset(): Promise<number> {
    return (await this.client?.measureClockOffset())?.offsetMs ?? 0;
  }

  heardNow(): number {
    return this.room?.phase === MusicPhase.PLAYING ? (this.player.positionMs() ?? this.positionMs) : this.positionMs;
  }

  syncLyrics(version: string, lineStartMs: number) {
    const entries = Object.entries(preferences.values.lyricsOffsets).filter(([key]) => key !== version);
    const offset = Math.round(lineStartMs - this.heardNow() + clickReactionMs);
    preferences.set("lyricsOffsets", Object.fromEntries([...entries, [version, offset]].slice(-savedOffsets)));
  }
}

export const music = new MusicStore();
