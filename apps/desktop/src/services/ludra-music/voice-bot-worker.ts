import type { MusicCallRef, TrackRef } from "./types";

export interface VoiceBotWorkerState {
  instanceId: string;
  callRef: MusicCallRef;
  status: "connected" | "playing" | "paused" | "reconnecting" | "stopped";
  currentTrackId: string | null;
  positionMs: number;
  serverVolume: number;
  filter: "none" | "bassboost" | "nightcore" | "vaporwave";
  speed: number;
}

export interface VoiceBotWorkerManager {
  readonly realAudioAvailable: boolean;
  readonly devNotice: string;
  readonly maxWorkers: number;
  startWorker(instanceId: string, callRef: MusicCallRef): { ok: true } | { ok: false; error: string };
  playTrack(instanceId: string, track: TrackRef, startMs?: number): { ok: true } | { ok: false; error: string };
  pause(instanceId: string): void;
  resume(instanceId: string): void;
  seek(instanceId: string, ms: number): void;
  setVolume(instanceId: string, vol0to100: number): void;
  moveCall(instanceId: string, nextCall: MusicCallRef): void;
  stopWorker(instanceId: string): void;
  getWorker(instanceId: string): VoiceBotWorkerState | null;
}

class TransitionVoiceBotWorkerManager implements VoiceBotWorkerManager {
  readonly realAudioAvailable = false;
  readonly devNotice = "Áudio de voz real indisponível neste ambiente";
  readonly maxWorkers = 16;

  #workers = new Map<string, VoiceBotWorkerState>();

  startWorker(instanceId: string, callRef: MusicCallRef): { ok: true } | { ok: false; error: string } {
    if (!this.#workers.has(instanceId) && this.#workers.size >= this.maxWorkers) {
      return {
        ok: false,
        error: "Servidor de áudio temporariamente cheio. Tente novamente em instantes.",
      };
    }
    this.#workers.set(instanceId, {
      instanceId,
      callRef,
      status: "connected",
      currentTrackId: null,
      positionMs: 0,
      serverVolume: 80,
      filter: "none",
      speed: 1,
    });
    return { ok: true };
  }

  playTrack(instanceId: string, track: TrackRef, startMs = 0): { ok: true } | { ok: false; error: string } {
    if (track.availability && !track.availability.callAllowed) {
      return {
        ok: false,
        error: `Bloqueado pela política de direitos autorais: ${track.providerLabel} não pode ser retransmitido na call.`,
      };
    }
    const w = this.#workers.get(instanceId);
    if (!w) return { ok: false, error: "Worker da instância não inicializado." };
    w.status = "playing";
    w.currentTrackId = track.id;
    w.positionMs = startMs;
    return { ok: true };
  }

  pause(instanceId: string) {
    const w = this.#workers.get(instanceId);
    if (w) w.status = "paused";
  }

  resume(instanceId: string) {
    const w = this.#workers.get(instanceId);
    if (w) w.status = "playing";
  }

  seek(instanceId: string, ms: number) {
    const w = this.#workers.get(instanceId);
    if (w) w.positionMs = Math.max(0, ms);
  }

  setVolume(instanceId: string, vol0to100: number) {
    const w = this.#workers.get(instanceId);
    if (w) w.serverVolume = Math.max(0, Math.min(100, Math.round(vol0to100)));
  }

  moveCall(instanceId: string, nextCall: MusicCallRef) {
    const w = this.#workers.get(instanceId);
    if (w) w.callRef = nextCall;
  }

  stopWorker(instanceId: string) {
    this.#workers.delete(instanceId);
  }

  getWorker(instanceId: string): VoiceBotWorkerState | null {
    return this.#workers.get(instanceId) ?? null;
  }
}

export const voiceBotWorker: VoiceBotWorkerManager = new TransitionVoiceBotWorkerManager();
