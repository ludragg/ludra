import { defaultWindowIcon } from "@tauri-apps/api/app";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { TrayIcon } from "@tauri-apps/api/tray";
import { getCurrentWindow, type Window } from "@tauri-apps/api/window";
import { disable, enable, isEnabled } from "@tauri-apps/plugin-autostart";
import { acquireOutput, releaseOutput } from "@/services/audio-output";
import { startShortcuts } from "@/services/shortcuts.svelte";
import { preferences } from "@/stores/preferences.svelte";
import { updates } from "@/stores/updates.svelte";

const desktop = isTauri();
const appWindow = desktop ? getCurrentWindow() : null;

const trayId = "ludra";

type Startup = { first: boolean; autostart: boolean; hidden: boolean };

let tray: TrayIcon | null = null;

export async function startDesktop() {
  if (!appWindow) {
    return;
  }

  startShortcuts();
  syncAutostart().catch(() => undefined);
  const trayReady = await syncTray().then(
    () => tray !== null,
    () => false,
  );
  const startup = await invoke<Startup>("startup").catch(() => ({ first: true, autostart: false, hidden: false }));
  watchMinimized(appWindow);
  if (!startup.first) {
    return;
  }

  const background = startup.hidden || (startup.autostart && preferences.values.startMinimized);
  if (!background || updates.resumed !== null) {
    await appWindow.show();
  } else if (!trayReady) {
    await appWindow.show();
    await appWindow.minimize();
  } else {
    lowerMemory(true);
  }
}

function lowerMemory(low: boolean) {
  invoke("webview_memory", { low }).catch(() => undefined);
}

function watchMinimized(window: Window) {
  let minimized = false;
  window
    .onResized(async () => {
      const now = await window.isMinimized().catch(() => false);
      if (now !== minimized) {
        minimized = now;
        lowerMemory(now);
      }
    })
    .catch(() => undefined);
}

export function trackBackground() {
  const update = () => document.documentElement.toggleAttribute("data-background", !document.hasFocus());
  window.addEventListener("focus", update);
  window.addEventListener("blur", update);
  document.addEventListener("visibilitychange", update);
  update();
}

export async function closeWindow() {
  if (!appWindow) {
    return;
  }
  if (preferences.values.tray && tray) {
    await appWindow.hide();
    lowerMemory(true);
  } else {
    await appWindow.close();
  }
}

export async function syncAutostart() {
  if (!desktop || !import.meta.env.PROD) {
    return;
  }

  const wanted = preferences.values.autostart;
  if ((await isEnabled()) !== wanted) {
    await (wanted ? enable() : disable());
  }
}

export async function syncTray() {
  if (!appWindow) {
    return;
  }

  await tray?.close();
  await (await TrayIcon.getById(trayId))?.close();
  tray = null;
  if (!preferences.values.tray) {
    return;
  }

  tray = await TrayIcon.new({
    id: trayId,
    icon: (await defaultWindowIcon()) ?? undefined,
    tooltip: "Ludra",
    action: (event) => {
      if (event.type !== "Click" || event.buttonState !== "Up") {
        return;
      }
      if (event.button === "Left") {
        showWindow();
      } else if (event.button === "Right") {
        invoke("tray_menu", { x: event.position.x, y: event.position.y }).catch(() => undefined);
      }
    },
  });
}

export function windowFocused(): boolean {
  return !document.hidden && document.hasFocus();
}

export function playMessageSound() {
  const audio = acquireOutput();
  window.setTimeout(releaseOutput, 600);
  const now = audio.currentTime;
  const gain = audio.createGain();
  gain.connect(audio.destination);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(0.15, now + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.35);

  for (const [frequency, delay] of [
    [880, 0],
    [1320, 0.09],
  ]) {
    const tone = audio.createOscillator();
    tone.type = "sine";
    tone.frequency.setValueAtTime(frequency, now + delay);
    tone.connect(gain);
    tone.start(now + delay);
    tone.stop(now + 0.35);
  }
}

export function bringToFront() {
  if (isTauri()) {
    invoke("show_app").catch(() => undefined);
  }
}

async function showWindow() {
  if (!appWindow) {
    return;
  }
  lowerMemory(false);
  await appWindow.show();
  await appWindow.unminimize();
  await appWindow.setFocus();
}
