import { invoke } from "@tauri-apps/api/core";
import { GAME_CATALOG, getGame, type ActivityProvider, type RegisteredGame, type UserActivity } from "./types";

export interface RunningProcessInfo {
  name: string;
  title?: string;
  path?: string;
  productName?: string;
  fileDescription?: string;
  gameHint?: boolean;
  detectedName?: string;
  iconUrl?: string;
  isCoverArt?: boolean;
}

function slugifyGameId(raw: string): string {
  return (
    raw
      .trim()
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\.exe$/i, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "unknown"
  );
}

const POLL_INTERVAL_MS = 3_000;
const CLOSE_GRACE_MS = 2_500;

const GENERIC_EXECUTABLES = new Set([
  "javaw.exe",
  "java.exe",
  "java",
  "unityplayer.exe",
  "wine",
  "wine64",
  "hl2.exe",
  "hd-player.exe",
  "ldvboxheadless.exe",
  "androidemulatoren.exe",
]);

type PublishActivityFn = (userId: string, activity: UserActivity | null) => void;
type GetUserGamesFn = (userId: string) => RegisteredGame[];
type GetCurrentActivityFn = (userId: string) => UserActivity | null;
type SetConnectedFn = (connected: boolean) => void;

function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

async function fetchRunningProcesses(forceFresh = false): Promise<{ ok: boolean; processes: RunningProcessInfo[] }> {
  if (typeof window === "undefined") {
    return { ok: false, processes: [] };
  }
  if (isTauriRuntime()) {
    try {
      const processes = await invoke<RunningProcessInfo[]>("detect_running_processes");
      return { ok: true, processes: Array.isArray(processes) ? processes : [] };
    } catch {
      return { ok: false, processes: [] };
    }
  }
  if (import.meta.env.DEV) {
    try {
      const url = forceFresh ? "/__ludra/running-processes?fresh=1" : "/__ludra/running-processes";
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) return { ok: false, processes: [] };
      const data = (await res.json()) as { processes?: RunningProcessInfo[] };
      return { ok: true, processes: Array.isArray(data.processes) ? data.processes : [] };
    } catch {
      return { ok: false, processes: [] };
    }
  }
  return { ok: false, processes: [] };
}

function findMatchedProcessForCatalogGame(
  exes: string[],
  hints: string[],
  processes: RunningProcessInfo[],
): RunningProcessInfo | null {
  const lowerExes = exes.map((e) => e.trim().toLowerCase()).filter(Boolean);
  if (lowerExes.length === 0) return null;
  const lowerHints = hints.map((h) => h.trim().toLowerCase()).filter(Boolean);

  for (const proc of processes) {
    const procName = proc.name.trim().toLowerCase();
    if (!lowerExes.includes(procName)) continue;

    if (GENERIC_EXECUTABLES.has(procName)) {
      const title = (proc.title ?? "").toLowerCase();
      if (!title || lowerHints.length === 0) continue;
      if (lowerHints.some((hint) => title.includes(hint))) {
        return proc;
      }
      continue;
    }

    return proc;
  }
  return null;
}

function resolveProcessIcon(proc: RunningProcessInfo | null | undefined, fallback = ""): string {
  const raw = proc?.iconUrl || fallback || "";
  if (!raw) return "";
  if (proc?.isCoverArt && !raw.includes("cover=1") && !raw.includes("#cover")) {
    return `${raw}#cover`;
  }
  return raw;
}

export class DesktopAppProvider implements ActivityProvider {
  readonly id = "desktop" as const;
  readonly label = "Detecção automática no PC";

  #running = false;
  #userId: string | null = null;
  #timer: number | undefined;
  #graceTimer: number | undefined;
  #current: UserActivity | null = null;
  #missingSince: number | null = null;
  #scanSeq = 0;
  #seenAt = new Map<string, number>();

  #publish: PublishActivityFn | null = null;
  #getUserGames: GetUserGamesFn | null = null;
  #getCurrentActivity: GetCurrentActivityFn | null = null;
  #setConnected: SetConnectedFn | null = null;

  #onFocus = () => {
    if (this.#running) {
      void this.scanOnce(true);
    }
  };

  #onVisibilityChange = () => {
    if (this.#running && !document.hidden) {
      void this.scanOnce(true);
    }
  };

  attach(hooks: {
    publish: PublishActivityFn;
    getUserGames: GetUserGamesFn;
    getCurrentActivity: GetCurrentActivityFn;
    setConnected: SetConnectedFn;
  }): void {
    this.#publish = hooks.publish;
    this.#getUserGames = hooks.getUserGames;
    this.#getCurrentActivity = hooks.getCurrentActivity;
    this.#setConnected = hooks.setConnected;
  }

  startForUser(userId: string): void {
    if (this.#running && this.#userId === userId) return;
    this.#userId = userId;
    this.start();
  }

  start(): void {
    if (typeof window === "undefined") return;
    this.stop();
    this.#running = true;
    window.addEventListener("focus", this.#onFocus);
    document.addEventListener("visibilitychange", this.#onVisibilityChange);
    void this.scanOnce(true);
    this.#timer = window.setInterval(() => {
      void this.scanOnce(false);
    }, POLL_INTERVAL_MS);
  }

  stop(): void {
    this.#running = false;
    this.#scanSeq += 1;
    this.#missingSince = null;
    window.clearInterval(this.#timer);
    window.clearTimeout(this.#graceTimer);
    this.#timer = undefined;
    this.#graceTimer = undefined;
    if (typeof window !== "undefined") {
      window.removeEventListener("focus", this.#onFocus);
      document.removeEventListener("visibilitychange", this.#onVisibilityChange);
    }
  }

  async getCurrentActivity(): Promise<UserActivity | null> {
    if (!this.#running) return null;
    return this.#current;
  }

  async scanOnce(forceFresh = false, immediateClear = false): Promise<UserActivity | null> {
    const userId = this.#userId;
    if (!userId) return null;

    const seq = ++this.#scanSeq;
    const { ok, processes } = await fetchRunningProcesses(forceFresh);

    if (seq !== this.#scanSeq || !this.#running || this.#userId !== userId) {
      return this.#current;
    }

    this.#setConnected?.(ok);
    if (!ok) return this.#current;

    const userGames = this.#getUserGames?.(userId) ?? [];
    const ignoredIds = new Set(userGames.filter((g) => g.ignored).map((g) => g.gameId));
    const existing = this.#getCurrentActivity?.(userId);
    const now = Date.now();
    const detected: UserActivity[] = [];

    for (const game of GAME_CATALOG) {
      if (ignoredIds.has(game.id)) continue;
      const exes = [
        ...(game.executables.win32 ?? []),
        ...(game.executables.darwin ?? []),
        ...(game.executables.linux ?? []),
      ];
      const matchedProc = findMatchedProcessForCatalogGame(exes, game.pathHints ?? [], processes);
      if (matchedProc) {
        const preservedStart =
          existing?.source === "desktop" && existing.gameId === game.id ? existing.startedAt : undefined;
        const startedAt = this.#seenAt.get(game.id) ?? preservedStart ?? now;
        this.#seenAt.set(game.id, startedAt);
        const resolvedIcon = resolveProcessIcon(matchedProc, game.iconUrl);
        detected.push({
          gameId: game.id,
          type: "playing",
          name: game.name,
          iconUrl: resolvedIcon,
          coverUrl: resolvedIcon,
          startedAt,
          source: "desktop",
        });
      } else {
        this.#seenAt.delete(game.id);
      }
    }

    for (const custom of userGames) {
      if (custom.ignored || !custom.executable) continue;
      const matchedProc = findMatchedProcessForCatalogGame([custom.executable], [], processes);
      if (matchedProc) {
        const matched = getGame(custom.name);
        const id = matched?.id ?? custom.gameId;
        if (detected.some((d) => d.gameId === id)) continue;
        const preservedStart =
          existing?.source === "desktop" && existing.gameId === id ? existing.startedAt : undefined;
        const startedAt = this.#seenAt.get(id) ?? preservedStart ?? now;
        this.#seenAt.set(id, startedAt);
        const resolvedIcon = resolveProcessIcon(matchedProc, matched?.iconUrl || custom.iconUrl);
        detected.push({
          gameId: id,
          type: "playing",
          name: matched?.name ?? custom.name,
          iconUrl: resolvedIcon,
          coverUrl: resolvedIcon,
          startedAt,
          source: "desktop",
        });
      }
    }

    const activeDynamicIds = new Set<string>();
    for (const proc of processes) {
      if (!proc.gameHint) continue;
      const matchedCatalog =
        getGame(proc.name) ??
        (proc.detectedName ? getGame(proc.detectedName) : undefined) ??
        (proc.title ? getGame(proc.title) : undefined);

      if (matchedCatalog) {
        if (ignoredIds.has(matchedCatalog.id) || detected.some((d) => d.gameId === matchedCatalog.id)) {
          continue;
        }
        const preservedStart =
          existing?.source === "desktop" && existing.gameId === matchedCatalog.id ? existing.startedAt : undefined;
        const startedAt = this.#seenAt.get(matchedCatalog.id) ?? preservedStart ?? now;
        this.#seenAt.set(matchedCatalog.id, startedAt);
        const resolvedIcon = resolveProcessIcon(proc, matchedCatalog.iconUrl);
        detected.push({
          gameId: matchedCatalog.id,
          type: "playing",
          name: matchedCatalog.name,
          iconUrl: resolvedIcon,
          coverUrl: resolvedIcon,
          startedAt,
          source: "desktop",
        });
        continue;
      }

      const displayName = (proc.detectedName || proc.title || proc.name.replace(/\.exe$/i, "")).trim();
      if (!displayName) continue;
      const dynamicId = `detected:${slugifyGameId(displayName)}`;
      if (ignoredIds.has(dynamicId) || detected.some((d) => d.gameId === dynamicId)) {
        continue;
      }
      activeDynamicIds.add(dynamicId);
      const preservedStart =
        existing?.source === "desktop" && existing.gameId === dynamicId ? existing.startedAt : undefined;
      const startedAt = this.#seenAt.get(dynamicId) ?? preservedStart ?? now;
      this.#seenAt.set(dynamicId, startedAt);
      const resolvedIcon = resolveProcessIcon(proc);
      detected.push({
        gameId: dynamicId,
        type: "playing",
        name: displayName,
        iconUrl: resolvedIcon,
        coverUrl: resolvedIcon,
        startedAt,
        source: "desktop",
      });
    }

    for (const seenKey of Array.from(this.#seenAt.keys())) {
      if (seenKey.startsWith("detected:") && !activeDynamicIds.has(seenKey)) {
        this.#seenAt.delete(seenKey);
      }
    }

    if (detected.length > 0) {
      window.clearTimeout(this.#graceTimer);
      this.#graceTimer = undefined;
      this.#missingSince = null;

      detected.sort((a, b) => b.startedAt - a.startedAt);
      const latest = detected[0];

      const changed =
        !this.#current ||
        this.#current.gameId !== latest.gameId ||
        this.#current.name !== latest.name ||
        this.#current.iconUrl !== latest.iconUrl ||
        existing?.gameId !== latest.gameId ||
        existing?.iconUrl !== latest.iconUrl ||
        existing?.source !== "desktop";
      this.#current = latest;
      if (changed) {
        this.#publish?.(userId, latest);
      }
      return latest;
    }

    if (existing?.source === "desktop") {
      if (!this.#current || immediateClear) {
        this.#current = null;
        this.#missingSince = null;
        window.clearTimeout(this.#graceTimer);
        this.#graceTimer = undefined;
        this.#publish?.(userId, null);
        return null;
      }

      if (this.#missingSince === null) {
        this.#missingSince = now;
        window.clearTimeout(this.#graceTimer);
        this.#graceTimer = window.setTimeout(() => {
          this.#graceTimer = undefined;
          if (this.#running) {
            void this.scanOnce(true);
          }
        }, CLOSE_GRACE_MS);
        return this.#current;
      }

      if (now - this.#missingSince >= CLOSE_GRACE_MS - 150) {
        this.#current = null;
        this.#missingSince = null;
        window.clearTimeout(this.#graceTimer);
        this.#graceTimer = undefined;
        this.#publish?.(userId, null);
        return null;
      }
    } else {
      this.#current = null;
      this.#missingSince = null;
      window.clearTimeout(this.#graceTimer);
      this.#graceTimer = undefined;
    }

    return null;
  }
}

export const desktopAppProvider = new DesktopAppProvider();
