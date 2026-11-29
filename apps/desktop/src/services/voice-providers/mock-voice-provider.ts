import type { VoiceProvider, VoiceState, VoiceStatePatch } from "./types";

const STORAGE_PREFIX = "ludra:voice:";
const HEARTBEAT_TIMEOUT_MS = 45_000;
const MOCK_USER_IDS = new Set(["peer-1", "peer-2", "peer-3"]);

function storageKey(communityId: string): string {
  return `${STORAGE_PREFIX}${communityId}`;
}

function readCommunityStates(communityId: string): VoiceState[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(storageKey(communityId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed as VoiceState[];
  } catch {
    return [];
  }
}

function writeCommunityStates(communityId: string, states: VoiceState[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(storageKey(communityId), JSON.stringify(states));
  } catch {}
}

export class MockVoiceProvider implements VoiceProvider {
  readonly mode = "mock" as const;

  #listeners = new Map<string, Set<(states: VoiceState[]) => void>>();
  #seeded = new Set<string>();
  #sweepTimer: number | undefined;
  #speakingSimTimer: number | undefined;
  #storageBound = false;

  constructor() {
    if (typeof window !== "undefined") {
      this.#bindStorage();
      this.#startMaintenanceTimers();
    }
  }

  #bindStorage() {
    if (this.#storageBound) return;
    this.#storageBound = true;
    window.addEventListener("storage", (event) => {
      if (!event.key || !event.key.startsWith(STORAGE_PREFIX)) return;
      const communityId = event.key.slice(STORAGE_PREFIX.length);
      this.#emit(communityId);
    });
  }

  #startMaintenanceTimers() {
    this.#sweepTimer = window.setInterval(() => {
      const now = Date.now();
      for (const communityId of this.#listeners.keys()) {
        const list = readCommunityStates(communityId);
        let changed = false;
        const alive = list.filter((s) => {
          if (MOCK_USER_IDS.has(s.userId) || s.isBot) return true;
          const ok = now - s.lastHeartbeat <= HEARTBEAT_TIMEOUT_MS;
          if (!ok) changed = true;
          return ok;
        });
        if (changed) {
          writeCommunityStates(communityId, alive);
          this.#emit(communityId, alive);
        }
      }
    }, 10_000);

    this.#speakingSimTimer = window.setInterval(() => {
      for (const communityId of this.#listeners.keys()) {
        const list = readCommunityStates(communityId);
        let changed = false;
        const next = list.map((s) => {
          if (s.userId === "peer-1" && !s.muted && !s.deafened) {
            changed = true;
            return { ...s, speaking: Math.random() > 0.45, lastHeartbeat: Date.now() };
          }
          return s;
        });
        if (changed) {
          writeCommunityStates(communityId, next);
          this.#emit(communityId, next);
        }
      }
    }, 1_800);
  }

  destroy() {
    window.clearInterval(this.#sweepTimer);
    window.clearInterval(this.#speakingSimTimer);
  }

  #emit(communityId: string, provided?: VoiceState[]) {
    const subs = this.#listeners.get(communityId);
    if (!subs || subs.size === 0) return;
    const list = provided ?? this.getStates(communityId);
    for (const cb of subs) cb(list);
  }

  seedMockChannel(communityId: string, channelId: string) {
    if (this.#seeded.has(communityId)) return;
    this.#seeded.add(communityId);
    const existing = readCommunityStates(communityId);
    if (existing.length > 0) return;

    const now = Date.now();

    const seeded: VoiceState[] = [
      {
        userId: "peer-1",
        communityId,
        channelId,
        joinedAt: now - 120_000,
        lastHeartbeat: now,
        muted: false,
        deafened: false,
        speaking: true,
        selfMuted: false,
        serverMuted: false,
      },
      {
        userId: "peer-2",
        communityId,
        channelId,
        joinedAt: now - 90_000,
        lastHeartbeat: now,
        muted: true,
        deafened: false,
        speaking: false,
        selfMuted: true,
        serverMuted: false,
      },
      {
        userId: "peer-3",
        communityId,
        channelId,
        joinedAt: now - 60_000,
        lastHeartbeat: now,
        muted: true,
        deafened: true,
        speaking: false,
        selfMuted: true,
        serverMuted: false,
      },
    ];
    writeCommunityStates(communityId, seeded);
    this.#emit(communityId, seeded);
  }

  getStates(communityId: string): VoiceState[] {
    const now = Date.now();
    return readCommunityStates(communityId)
      .filter((s) => MOCK_USER_IDS.has(s.userId) || s.isBot || now - s.lastHeartbeat <= HEARTBEAT_TIMEOUT_MS)
      .sort((a, b) => a.joinedAt - b.joinedAt);
  }

  async join(communityId: string, channelId: string, userId: string, initial?: VoiceStatePatch): Promise<VoiceState> {
    const now = Date.now();
    const current = readCommunityStates(communityId).filter((s) => s.userId !== userId);
    const entry: VoiceState = {
      userId,
      communityId,
      channelId,
      joinedAt: now,
      lastHeartbeat: now,
      muted: Boolean(initial?.muted),
      deafened: Boolean(initial?.deafened),
      speaking: Boolean(initial?.speaking),
      selfMuted: Boolean(initial?.selfMuted ?? initial?.muted),
      serverMuted: Boolean(initial?.serverMuted),
      listenOnly: Boolean(initial?.listenOnly),
      isBot: initial?.isBot,
      instanceId: initial?.instanceId,
      instanceIndex: initial?.instanceIndex,
      botName: initial?.botName,
      connecting: initial?.connecting,
      playing: initial?.playing,
      paused: initial?.paused,
    };
    const next = [...current, entry];
    writeCommunityStates(communityId, next);
    this.#emit(communityId, next);
    return entry;
  }

  async leave(communityId: string, userId: string): Promise<void> {
    const next = readCommunityStates(communityId).filter((s) => s.userId !== userId);
    writeCommunityStates(communityId, next);
    this.#emit(communityId, next);
  }

  async updateState(communityId: string, userId: string, patch: VoiceStatePatch): Promise<void> {
    const now = Date.now();
    const list = readCommunityStates(communityId);
    let found = false;
    const next = list.map((s) => {
      if (s.userId !== userId) return s;
      found = true;
      return { ...s, ...patch, lastHeartbeat: now };
    });
    if (!found) return;
    writeCommunityStates(communityId, next);
    this.#emit(communityId, next);
  }

  heartbeat(communityId: string, userId: string): void {
    const now = Date.now();
    const list = readCommunityStates(communityId);
    const next = list.map((s) => (s.userId === userId ? { ...s, lastHeartbeat: now } : s));
    writeCommunityStates(communityId, next);
  }

  async moveUser(communityId: string, targetUserId: string, toChannelId: string): Promise<void> {
    const now = Date.now();
    const next = readCommunityStates(communityId).map((s) =>
      s.userId === targetUserId ? { ...s, channelId: toChannelId, joinedAt: now, lastHeartbeat: now } : s,
    );
    writeCommunityStates(communityId, next);
    this.#emit(communityId, next);
  }

  async disconnectUser(communityId: string, targetUserId: string): Promise<void> {
    await this.leave(communityId, targetUserId);
  }

  subscribe(communityId: string, listener: (states: VoiceState[]) => void): () => void {
    let set = this.#listeners.get(communityId);
    if (!set) {
      set = new Set();
      this.#listeners.set(communityId, set);
    }
    set.add(listener);
    listener(this.getStates(communityId));
    return () => {
      set?.delete(listener);
      if (set && set.size === 0) {
        this.#listeners.delete(communityId);
      }
    };
  }
}

export const voiceProvider: VoiceProvider = new MockVoiceProvider();
