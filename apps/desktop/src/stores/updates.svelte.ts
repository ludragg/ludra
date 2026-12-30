import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { relaunch } from "@tauri-apps/plugin-process";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { localReleases, parseReleases, type Release } from "@/changelog";
import { changelogUrl } from "@/services/server";
import { preferences } from "@/stores/preferences.svelte";

type Phase = "idle" | "available" | "downloading" | "installing" | "failed";
type View = "none" | "offer" | "notes";

const seenKey = "ludra.version";
const attemptKey = "ludra.updating";
const enteredKey = "ludra.entered";
const checkEvery = 5 * 60 * 1000;
const offerWindow = 2 * 60 * 1000;
const notesTimeout = 8000;
const previews = [
  "optional",
  "opening",
  "mandatory",
  "downloading",
  "installing",
  "failed",
  "stuck",
  "strip",
  "after",
  "none",
];

class UpdateStore {
  phase = $state<Phase>("idle");
  version = $state("");
  progress = $state(0);
  received = $state(0);
  total = $state(0);
  mandatory = $state(false);
  upcoming = $state<Release | null>(null);
  release = $state<Release | null>(null);
  view = $state<View>("none");
  stuck = $state(false);
  atOpening = $state(false);
  readonly resumed = takeAttempt();

  #update: Update | null = null;
  #current = "";
  #started = false;
  #startedAt = Date.now();
  #offered = false;
  #entered = hasEntered();
  #notesFrom: View = "none";
  #checking: Promise<void> | null = null;
  #previewing = -1;
  #rehearsal = 0;

  get strip(): boolean {
    return this.phase === "available" && !this.mandatory && this.view === "none";
  }

  get skippable(): boolean {
    return !this.mandatory && (!this.atOpening || this.phase === "failed" || this.stuck);
  }

  async start() {
    if (this.#started) {
      return;
    }
    this.#started = true;
    await this.#announce();
    if (import.meta.env.PROD) {
      await this.check();
      setInterval(() => this.check(), checkEvery);
    } else {
      this.#preview(import.meta.env.VITE_LUDRA_UPDATE_PREVIEW);
      window.addEventListener(
        "keydown",
        (event) => {
          if (event.ctrlKey && event.altKey && (event.code === "KeyU" || event.key.toLowerCase() === "u")) {
            event.preventDefault();
            this.#previewing = (this.#previewing + 1) % previews.length;
            this.#preview(previews[this.#previewing]);
          }
        },
        { capture: true },
      );
    }
  }

  check(): Promise<void> {
    if (!import.meta.env.PROD || this.phase === "downloading" || this.phase === "installing") {
      return Promise.resolve();
    }
    this.#checking ??= this.#fetch().finally(() => (this.#checking = null));
    return this.#checking;
  }

  async #fetch() {
    let update: Update | null;
    try {
      update = await check();
    } catch {
      return;
    }
    if (!update) {
      this.#enter();
      return;
    }
    if (update.version === this.version && this.#update) {
      return;
    }
    this.#current ||= await getVersion().catch(() => "");
    const known = await fetchReleases();
    if (this.phase === "downloading" || this.phase === "installing") {
      return;
    }
    this.#update = update;
    this.version = update.version;
    this.upcoming = known.find(({ version }) => version === update.version) ?? null;
    this.mandatory = required(this.#current, update.version, known);
    this.phase = "available";
    this.#offer();
  }

  #enter() {
    this.#entered = true;
    this.atOpening = false;
    rememberEntered();
  }

  #offer() {
    if (!this.#entered && Date.now() - this.#startedAt < offerWindow) {
      this.atOpening = true;
    } else if (!this.atOpening) {
      this.#enter();
    }
    if (this.mandatory || this.stuck || this.atOpening) {
      this.view = "offer";
    } else if (!this.#offered && Date.now() - this.#startedAt < offerWindow) {
      this.view = "offer";
    }
    this.#offered = true;
  }

  skip() {
    if (this.skippable && this.phase !== "downloading" && this.phase !== "installing") {
      this.#enter();
      if (this.phase === "failed") {
        this.phase = "available";
      }
      this.view = "none";
    }
  }

  openNotes() {
    this.#notesFrom = this.view;
    this.view = "notes";
  }

  closeNotes() {
    this.view = this.#notesFrom === "offer" || this.mandatory ? "offer" : "none";
  }

  async install() {
    const update = this.#update;
    this.view = "offer";
    if (import.meta.env.DEV && !update && this.phase !== "idle") {
      this.#rehearse();
      return;
    }
    if (!update || this.phase === "downloading" || this.phase === "installing") {
      return;
    }
    this.phase = "downloading";
    this.progress = 0;
    this.received = 0;
    this.total = 0;
    try {
      await update.download((event) => {
        if (event.event === "Started") {
          this.total = event.data.contentLength ?? 0;
        } else if (event.event === "Progress") {
          this.received += event.data.chunkLength;
          this.progress = this.total ? Math.min(100, Math.round((this.received / this.total) * 100)) : 0;
        }
      });
      this.phase = "installing";
      rememberAttempt(update.version);
      await invoke("update_window", { language: preferences.values.language, alert: this.mandatory }).catch(
        () => undefined,
      );
      await update.install();
      await relaunch();
    } catch {
      invoke("update_window_close").catch(() => undefined);
      forgetAttempt();
      this.phase = "failed";
    }
  }

  dismissNotes() {
    this.release = null;
  }

  async #announce() {
    const current = await getVersion().catch(() => "");
    if (!current) {
      return;
    }
    this.#current = current;
    this.stuck = this.resumed !== null && this.resumed !== current;
    let previous: string | null = null;
    try {
      previous = localStorage.getItem(seenKey);
      localStorage.setItem(seenKey, current);
    } catch {
      return;
    }
    if (previous && previous !== current) {
      const releases = await localReleases();
      this.release = releases.find(({ version }) => version === current) ?? null;
    }
  }

  async #preview(kind: string | undefined) {
    const rehearsal = ++this.#rehearsal;
    const sample = (await localReleases())[0] ?? null;
    if (rehearsal !== this.#rehearsal) {
      return;
    }
    this.phase = "idle";
    this.view = "none";
    this.mandatory = false;
    this.stuck = false;
    this.atOpening = false;
    this.upcoming = null;
    this.release = null;
    if (!kind || !sample || kind === "none") {
      return;
    }
    if (kind === "after") {
      this.release = sample;
      return;
    }
    this.version = sample.version;
    this.upcoming = sample;
    this.mandatory = kind === "mandatory";
    this.stuck = kind === "stuck";
    this.atOpening = kind === "opening";
    this.phase = kind === "downloading" || kind === "installing" || kind === "failed" ? kind : "available";
    this.progress = 64;
    this.received = 12.4 * 1024 * 1024;
    this.total = 19.3 * 1024 * 1024;
    this.view = kind === "strip" ? "none" : "offer";
  }

  async #rehearse() {
    const rehearsal = ++this.#rehearsal;
    const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    this.phase = "downloading";
    this.total = 19.3 * 1024 * 1024;
    for (let percent = 0; percent <= 100; percent += 2) {
      if (rehearsal !== this.#rehearsal) {
        return;
      }
      this.progress = percent;
      this.received = (this.total * percent) / 100;
      await wait(80);
    }
    this.phase = "installing";
    await wait(3000);
    if (rehearsal !== this.#rehearsal) {
      return;
    }
    this.#preview("after");
  }
}

async function fetchReleases(): Promise<Release[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), notesTimeout);
  try {
    const response = await fetch(changelogUrl(), { signal: controller.signal, cache: "no-store" });
    return response.ok ? parseReleases(await response.json()) : [];
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

function required(current: string, target: string, known: Release[]): boolean {
  if (breaksCalls(current, target)) {
    return true;
  }
  return known.some(({ version, mandatory }) => mandatory && newer(version, current) && !newer(version, target));
}

function breaksCalls(current: string, target: string): boolean {
  const a = parseVersion(current);
  const b = parseVersion(target);
  if (!a || !b) {
    return false;
  }
  return b[0] > a[0] || (b[0] === a[0] && b[1] > a[1]);
}

function newer(version: string, than: string): boolean {
  const a = parseVersion(version);
  const b = parseVersion(than);
  if (!a || !b) {
    return false;
  }
  for (let index = 0; index < 3; index++) {
    if (a[index] !== b[index]) {
      return a[index] > b[index];
    }
  }
  return false;
}

function parseVersion(value: string): [number, number, number] | null {
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(value.trim());
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
}

function rememberAttempt(version: string) {
  try {
    localStorage.setItem(attemptKey, version);
  } catch {
    return;
  }
}

function forgetAttempt() {
  try {
    localStorage.removeItem(attemptKey);
  } catch {
    return;
  }
}

function hasEntered(): boolean {
  try {
    return sessionStorage.getItem(enteredKey) !== null;
  } catch {
    return false;
  }
}

function rememberEntered() {
  try {
    sessionStorage.setItem(enteredKey, "1");
  } catch {
    return;
  }
}

function takeAttempt(): string | null {
  try {
    const attempted = localStorage.getItem(attemptKey);
    localStorage.removeItem(attemptKey);
    return attempted;
  } catch {
    return null;
  }
}

export const updates = new UpdateStore();
