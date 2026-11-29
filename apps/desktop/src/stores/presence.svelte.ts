import {
  desktopAppProvider,
  getGame,
  mockActivityProvider,
  resolveVisibleActivity,
  type ActivityPrivacy,
  type RegisteredGame,
  type UserActivity,
} from "@/services/activity-providers";

function clonePlain<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export interface PresenceRecord {
  activity: UserActivity | null;
  privacy: ActivityPrivacy;
  updatedAt: number;
}

const PRESENCE_PREFIX = "ludra:presence:";
const GAMES_PREFIX = "ludra:games:";

function presenceKey(userId: string): string {
  return `${PRESENCE_PREFIX}${userId}`;
}

function gamesKey(userId: string): string {
  return `${GAMES_PREFIX}${userId}`;
}

function hydrateActivityIcon(activity: UserActivity | null): UserActivity | null {
  if (!activity) return null;
  const catalog = (activity.gameId ? getGame(activity.gameId) : undefined) ?? getGame(activity.name);
  if (!catalog) return activity;
  const staleCover = !activity.coverUrl || activity.coverUrl.startsWith("data:image/svg+xml");
  const staleIcon = !activity.iconUrl || activity.iconUrl.startsWith("data:image/svg+xml");
  return {
    ...activity,
    gameId: catalog.id,
    iconUrl: staleIcon ? catalog.iconUrl : activity.iconUrl,
    coverUrl: staleCover ? catalog.iconUrl : activity.coverUrl,
  };
}

function normalizePresenceRecord(raw: unknown): PresenceRecord | null {
  if (!raw || typeof raw !== "object") return null;
  const parsed = raw as Partial<PresenceRecord>;
  return {
    activity: hydrateActivityIcon(parsed.activity && typeof parsed.activity === "object" ? parsed.activity : null),
    privacy: {
      showActivity: parsed.privacy?.showActivity ?? true,
      showElapsed: parsed.privacy?.showElapsed ?? true,
    },
    updatedAt: typeof parsed.updatedAt === "number" ? parsed.updatedAt : Date.now(),
  };
}

function readStoredPresence(userId: string): PresenceRecord | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(presenceKey(userId));
    if (!raw) return null;
    return normalizePresenceRecord(JSON.parse(raw));
  } catch {
    return null;
  }
}

function writeStoredPresence(userId: string, record: PresenceRecord): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(presenceKey(userId), JSON.stringify(record));
  } catch {}
}

function readStoredGames(userId: string): RegisteredGame[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(gamesKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as RegisteredGame[]) : [];
  } catch {
    return [];
  }
}

function writeStoredGames(userId: string, list: RegisteredGame[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(gamesKey(userId), JSON.stringify(list));
  } catch {}
}

function buildInitialPresence(): Record<string, PresenceRecord> {
  const map: Record<string, PresenceRecord> = {};
  if (typeof window === "undefined") return map;
  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (!key || !key.startsWith(PRESENCE_PREFIX)) continue;
      const id = key.slice(PRESENCE_PREFIX.length);
      const stored = readStoredPresence(id);
      if (stored) map[id] = stored;
    }
  } catch {}
  return map;
}

function buildInitialGames(): Record<string, RegisteredGame[]> {
  const map: Record<string, RegisteredGame[]> = {};
  if (typeof window === "undefined") return map;
  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (!key || !key.startsWith(GAMES_PREFIX)) continue;
      const id = key.slice(GAMES_PREFIX.length);
      map[id] = readStoredGames(id);
    }
  } catch {}
  return map;
}

class PresenceStore {
  records = $state<Record<string, PresenceRecord>>(buildInitialPresence());
  registeredGames = $state<Record<string, RegisteredGame[]>>(buildInitialGames());
  desktopConnected = $state(false);

  constructor() {
    mockActivityProvider.attach((userId, activity) => {
      this.publish(userId, { activity });
    });

    desktopAppProvider.attach({
      publish: (userId, activity) => {
        this.publish(userId, { activity });
      },
      getUserGames: (userId) => this.registeredGames[userId] ?? [],
      getCurrentActivity: (userId) => this.records[userId]?.activity ?? null,
      setConnected: (connected) => {
        this.desktopConnected = connected;
      },
    });

    if (typeof window !== "undefined") {
      window.addEventListener("storage", (event) => {
        if (!event.key || !event.newValue) return;
        if (event.key.startsWith(PRESENCE_PREFIX)) {
          const userId = event.key.slice(PRESENCE_PREFIX.length);
          try {
            const parsed = normalizePresenceRecord(JSON.parse(event.newValue));
            if (!parsed) return;
            this.records[userId] = parsed;
          } catch {}
        } else if (event.key.startsWith(GAMES_PREFIX)) {
          const userId = event.key.slice(GAMES_PREFIX.length);
          try {
            const parsed = JSON.parse(event.newValue);
            if (Array.isArray(parsed)) {
              this.registeredGames[userId] = parsed as RegisteredGame[];
            }
          } catch {}
        }
      });
    }
  }

  #upsertDetectedGame(userId: string, activity: UserActivity) {
    const gameId = activity.gameId || activity.name.toLowerCase().replace(/\s+/g, "-");
    const list = [...(this.registeredGames[userId] ?? [])];
    const idx = list.findIndex((g) => g.gameId === gameId);
    if (idx >= 0) {
      list[idx] = {
        ...list[idx],
        name: activity.name,
        iconUrl: activity.iconUrl || list[idx].iconUrl,
        lastPlayedAt: activity.startedAt,
      };
    } else {
      list.unshift({
        gameId,
        name: activity.name,
        iconUrl: activity.iconUrl || "",
        custom: false,
        sharing: true,
        ignored: false,
        lastPlayedAt: activity.startedAt,
        totalPlaytimeMs: 0,
      });
    }
    this.registeredGames[userId] = list;
    writeStoredGames(userId, list);
  }

  publish(
    userId: string,
    patch: {
      activity?: UserActivity | null;
      privacy?: ActivityPrivacy;
    },
  ) {
    const prev = this.records[userId] ?? {
      activity: null,
      privacy: { showActivity: true, showElapsed: true },
      updatedAt: Date.now(),
    };

    if (patch.activity === null && prev.activity) {
      const prevGameId = prev.activity.gameId || prev.activity.name.toLowerCase().replace(/\s+/g, "-");
      const elapsed = Math.max(0, Date.now() - prev.activity.startedAt);
      const list = [...(this.registeredGames[userId] ?? [])];
      const idx = list.findIndex((g) => g.gameId === prevGameId);
      if (idx >= 0) {
        list[idx] = {
          ...list[idx],
          totalPlaytimeMs: list[idx].totalPlaytimeMs + elapsed,
          lastPlayedAt: Date.now(),
        };
        this.registeredGames[userId] = list;
        writeStoredGames(userId, list);
      }
    }

    const hydratedActivity = patch.activity ? hydrateActivityIcon(clonePlain(patch.activity)) : null;

    if (hydratedActivity) {
      this.#upsertDetectedGame(userId, hydratedActivity);
    }

    const next: PresenceRecord = {
      activity: patch.activity !== undefined ? hydratedActivity : prev.activity,
      privacy: patch.privacy ? clonePlain(patch.privacy) : prev.privacy,
      updatedAt: Date.now(),
    };

    this.records[userId] = next;
    writeStoredPresence(userId, next);
  }

  setPrivacy(userId: string, patch: Partial<ActivityPrivacy>) {
    const prev = this.getRecord(userId).privacy;
    this.publish(userId, { privacy: { ...prev, ...patch } });
  }

  setGameSharing(userId: string, gameId: string, sharing: boolean) {
    const list = [...(this.registeredGames[userId] ?? [])];
    const idx = list.findIndex((g) => g.gameId === gameId);
    if (idx >= 0) {
      list[idx] = { ...list[idx], sharing };
      this.registeredGames[userId] = list;
      writeStoredGames(userId, list);
    }
  }

  ignoreGame(userId: string, gameId: string) {
    const list = (this.registeredGames[userId] ?? []).filter((g) => g.gameId !== gameId);
    this.registeredGames[userId] = list;
    writeStoredGames(userId, list);

    const rec = this.records[userId];
    if (rec?.activity && (rec.activity.gameId === gameId || rec.activity.name.toLowerCase() === gameId.toLowerCase())) {
      this.publish(userId, { activity: null });
    }
  }

  addCustomGame(userId: string, name: string, executable = "") {
    const cleanName = name.trim();
    if (!cleanName) return;
    const matched = (executable.trim() ? getGame(executable.trim()) : undefined) ?? getGame(cleanName);
    const gameId = matched?.id ?? `custom-${Date.now()}`;
    const list: RegisteredGame[] = [
      {
        gameId,
        name: matched?.name ?? cleanName,
        iconUrl: matched?.iconUrl ?? "",
        executable: executable.trim() || undefined,
        custom: !matched,
        sharing: true,
        ignored: false,
        lastPlayedAt: Date.now(),
        totalPlaytimeMs: 0,
      },
      ...(this.registeredGames[userId] ?? []),
    ];
    this.registeredGames[userId] = list;
    writeStoredGames(userId, list);
  }

  clearGameHistory(userId: string) {
    this.registeredGames[userId] = [];
    writeStoredGames(userId, []);
    this.publish(userId, { activity: null });
  }

  getRegisteredGames(userId: string): RegisteredGame[] {
    return (this.registeredGames[userId] ?? []).filter((g) => !g.ignored);
  }

  getRecord(userId: string): PresenceRecord {
    return (
      this.records[userId] ?? {
        activity: null,
        privacy: { showActivity: true, showElapsed: true },
        updatedAt: 0,
      }
    );
  }

  getSelfDetected(userId: string): { activity: UserActivity; gameId: string; sharing: boolean } | null {
    const rec = this.records[userId];
    if (!rec?.activity) return null;
    const gameId = rec.activity.gameId || rec.activity.name.toLowerCase().replace(/\s+/g, "-");
    const entry = (this.registeredGames[userId] ?? []).find((g) => g.gameId === gameId);
    if (entry?.ignored) return null;
    return {
      activity: rec.activity,
      gameId,
      sharing: entry ? entry.sharing : true,
    };
  }

  getVisible(userId: string, invisible = false): { activity: UserActivity | null; showElapsed: boolean } {
    const rec = this.records[userId];
    if (!rec) {
      return { activity: null, showElapsed: true };
    }
    const gameId = rec.activity?.gameId || rec.activity?.name.toLowerCase().replace(/\s+/g, "-") || "";
    const entry = gameId ? (this.registeredGames[userId] ?? []).find((g) => g.gameId === gameId) : undefined;
    const visibleActivity = resolveVisibleActivity(
      invisible ? "invisible" : "online",
      rec.activity,
      rec.privacy,
      entry ? entry.sharing : true,
      entry ? entry.ignored : false,
    );
    return {
      activity: visibleActivity,
      showElapsed: rec.privacy.showElapsed,
    };
  }
}

export const presenceStore = new PresenceStore();

export function usePresence(getUserId: () => string | null, getInvisible: () => boolean = () => false) {
  return {
    get activity(): UserActivity | null {
      const id = getUserId();
      return id ? presenceStore.getVisible(id, getInvisible()).activity : null;
    },
    get showElapsed(): boolean {
      const id = getUserId();
      return id ? presenceStore.getVisible(id, getInvisible()).showElapsed : true;
    },
  };
}
