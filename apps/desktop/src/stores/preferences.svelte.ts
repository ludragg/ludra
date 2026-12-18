import { invoke, isTauri } from "@tauri-apps/api/core";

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
};

const storageKey = "ludra.preferences";
const fileDelay = 400;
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
  inputDevice: "",
  outputDevice: "",
  inputVolume: 100,
  outputVolume: 100,
  musicVolume: 50,
  musicUnmutedVolume: 50,
  videoVolume: 70,
  videoUnmutedVolume: 70,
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
};

class PreferencesStore {
  values = $state<Preferences>(load());

  #timer: number | undefined;

  constructor() {
    if (main && !fromFile()) {
      this.#persist();
    }
  }

  set<K extends keyof Preferences>(key: K, value: Preferences[K]) {
    this.values[key] = value;
    this.#persist();
  }

  #persist() {
    const text = JSON.stringify({ ...this.values, savedAt: Date.now() });
    store(text);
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

function load(): Preferences {
  try {
    const saved = newest();
    const values = { ...defaults };
    for (const key of Object.keys(defaults) as (keyof Preferences)[]) {
      if (saved[key] != null && typeof saved[key] === typeof defaults[key]) {
        Object.assign(values, { [key]: saved[key] });
      }
    }
    values.outputVolume = Math.min(values.outputVolume, 100);
    values.musicVolume = Math.min(Math.max(values.musicVolume, 0), 100);
    values.musicUnmutedVolume = Math.min(Math.max(values.musicUnmutedVolume, 1), 100);
    values.videoVolume = Math.min(Math.max(values.videoVolume, 0), 100);
    values.videoUnmutedVolume = Math.min(Math.max(values.videoUnmutedVolume, 1), 100);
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
