import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { groupCall } from "@/stores/group-call.svelte";
import { preferences, type ShortcutAction } from "@/stores/preferences.svelte";

export function syncShortcuts(paused = false) {
  if (!isTauri()) {
    return;
  }
  const shortcuts = paused
    ? []
    : Object.entries(preferences.values.shortcuts).map(([action, { keys }]) => ({ action, keys: [...keys] }));
  invoke("set_shortcuts", { shortcuts }).catch(() => undefined);
}

export function startShortcuts() {
  listen<ShortcutAction>("shortcut", ({ payload }) => run(payload)).catch(() => undefined);
  syncShortcuts();
}

function run(action: ShortcutAction) {
  if (!groupCall.current) {
    return;
  }
  if (action === "mute") {
    groupCall.toggleMute();
  } else {
    groupCall.toggleDeafen();
  }
}
