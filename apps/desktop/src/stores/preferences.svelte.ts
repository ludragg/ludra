import { invoke, isTauri } from "@tauri-apps/api/core";
import { levelOf } from "@/helpers/loudness";

export type Locale = "pt" | "en";

export type ShortcutAction = "mute" | "deafen";

export type Shortcut = { keys: number[]; label: string };

export type Preferences = {
  shortcuts: Partial<Record<ShortcutAction, Shortcut>>;
  language: Locale;
  autostart: boolean;
  startMinimized: boolean;
  tray: boolean;
  gameActivity: boolean;
  notifyMessages: boolean;
  notifyRequests: boolean;
  callPopup: boolean;
  sound: boolean;
  callSounds: boolean;
  userVolumes: Record<string, number>;
  streamVolumes: Record<string, number>;
  mutedConversations: string[];
  inputDevice: string;
  outputDevice: string;
  inputVolume: number;
  outputVolume: number;
  musicVolume: number;
  musicUnmutedVolume: number;
  videoVolume: number;
  videoUnmutedVolume: number;
  videoQuality: string;
  lyricsOffsets: Record<string, number>;
  suppression: boolean;
  suppressionLevel: number;
  sensitivity: number;
  shareResolution: number;
  shareFps: number;
  shareEncoder: string;
  shareMode: string;
  shareObs: boolean;
  watchHeight: number;
  dualHeight: number;
  callHeight: number;
  directCalls: boolean;
  directDownloads: boolean;
  askDownloadLocation: boolean;
  autoDownload: boolean;
  autoDownloadLimit: number;
  volumeCurve: number;
};

const storageKey = "ludra.preferences";
const fileDelay = 400;
const storageDelay = 150;
const keptStreamVolumes = 50;
const keptLyricsOffsets = 300;
const main = !/\/(toast|tray)\.html$/.test(window.location.pathname);

type Saved = Partial<Record<keyof Preferences, unknown>> & { savedAt?: number };

const defaults: Preferences = {
  language: "pt",
  shortcuts: {},
  autostart: false,
  startMinimized: false,
  tray: true,
  gameActivity: false,
  notifyMessages: true,
  notifyRequests: true,
  callPopup: true,
  sound: true,
  callSounds: true,
  userVolumes: {},
  streamVolumes: {},
  mutedConversations: [],
  inputDevice: "",
  outputDevice: "",
  inputVolume: 100,
  outputVolume: 100,
  musicVolume: 76,
  musicUnmutedVolume: 76,
  videoVolume: 87,
  videoUnmutedVolume: 87,
  videoQuality: "auto",
  lyricsOffsets: {},
  suppression: true,
  suppressionLevel: 75,
  sensitivity: 16,
  shareResolution: 1080,
  shareFps: 60,
  shareEncoder: "auto",
  shareMode: "balanced",
  shareObs: true,
  watchHeight: 420,
  dualHeight: 360,
  callHeight: 0,
  directCalls: true,
  directDownloads: true,
  askDownloadLocation: false,
  autoDownload: true,
  autoDownloadLimit: 5 * 1024 * 1024,
  volumeCurve: 1,
};

class PreferencesStore {
  values = $state<Preferences>(load());

  #timer: number | undefined;
  #storageTimer: number | undefined;
  #pending: string | null = null;

  constructor() {
    if (main && !fromFile()) {
      this.#persist();
    }
    window.addEventListener("pagehide", () => this.#flush());
    window.addEventListener("beforeunload", () => this.#flush());
  }

  set<K extends keyof Preferences>(key: K, value: Preferences[K]) {
    this.values[key] = value;
    this.#persist();
  }

  #flush() {
    window.clearTimeout(this.#storageTimer);
    if (this.#pending !== null) {
      store(this.#pending);
      this.#pending = null;
    }
  }

  #persist() {
    const text = JSON.stringify({ ...$state.snapshot(this.values), savedAt: Date.now() });
    this.#pending = text;
    window.clearTimeout(this.#storageTimer);
    this.#storageTimer = window.setTimeout(() => this.#flush(), storageDelay);
    if (!isTauri() || !main) {
      return;
    }
    window.clearTimeout(this.#timer);
    this.#timer = window.setTimeout(() => {
      invoke("save_preferences", { values: text }).catch(() => undefined);
    }, fileDelay);
  }
}

function store(text: string) {
  try {
    localStorage.setItem(storageKey, text);
  } catch {
    return;
  }
}

function fromFile(): Saved | null {
  const saved = (window as unknown as { __LUDRA_PREFERENCES__?: Saved | null }).__LUDRA_PREFERENCES__;
  return saved && typeof saved === "object" ? saved : null;
}

function fromStorage(): Saved | null {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? "null");
    return saved && typeof saved === "object" ? saved : null;
  } catch {
    return null;
  }
}

function newest(): Saved {
  const file = fromFile();
  const stored = fromStorage();
  if (file && stored) {
    return (stored.savedAt ?? 0) > (file.savedAt ?? 0) ? stored : file;
  }
  return file ?? stored ?? {};
}

function curved(percent: number): number {
  return percent > 0 && percent <= 100 ? Math.round(levelOf(percent / 100) * 100) : percent;
}

function curveVolumes(values: Preferences) {
  values.musicVolume = curved(values.musicVolume);
  values.musicUnmutedVolume = curved(values.musicUnmutedVolume);
  values.videoVolume = curved(values.videoVolume);
  values.videoUnmutedVolume = curved(values.videoUnmutedVolume);
  values.streamVolumes = Object.fromEntries(
    Object.entries(values.streamVolumes).map(([id, percent]) => [id, curved(percent)]),
  );
  values.volumeCurve = 1;
}

function newestEntries(record: Record<string, number>, kept: number): Record<string, number> {
  const entries = Object.entries(record);
  return entries.length > kept ? Object.fromEntries(entries.slice(-kept)) : record;
}

function load(): Preferences {
  try {
    const saved = newest();
    const values = { ...defaults };
    for (const key of Object.keys(defaults) as (keyof Preferences)[]) {
      if (saved[key] != null && typeof saved[key] === typeof defaults[key]) {
        Object.assign(values, { [key]: saved[key] });
      }
    }
    if (saved.volumeCurve == null && Object.keys(saved).length > 0) {
      curveVolumes(values);
    }
    values.outputVolume = Math.min(values.outputVolume, 100);
    values.musicVolume = Math.min(Math.max(values.musicVolume, 0), 200);
    values.musicUnmutedVolume = Math.min(Math.max(values.musicUnmutedVolume, 1), 200);
    values.videoVolume = Math.min(Math.max(values.videoVolume, 0), 200);
    values.videoUnmutedVolume = Math.min(Math.max(values.videoUnmutedVolume, 1), 200);
    values.streamVolumes = newestEntries(values.streamVolumes, keptStreamVolumes);
    values.lyricsOffsets = newestEntries(values.lyricsOffsets, keptLyricsOffsets);
    values.shortcuts = Object.fromEntries(
      Object.entries(values.shortcuts).filter(
        ([action, shortcut]) =>
          (action === "mute" || action === "deafen") &&
          Array.isArray(shortcut?.keys) &&
          shortcut.keys.every(Number.isInteger) &&
          typeof shortcut.label === "string",
      ),
    );
    return values;
  } catch {
    return { ...defaults };
  }
}

export const preferences = new PreferencesStore();
