import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { groupCall } from "@/stores/group-call.svelte";
import { preferences, type ShortcutAction } from "@/stores/preferences.svelte";

let inCall = false;

export function syncShortcuts(paused = false) {
  if (!isTauri()) {
    return;
  }
  const shortcuts =
    paused || !inCall
      ? []
      : Object.entries(preferences.values.shortcuts).map(([action, { keys }]) => ({ action, keys: [...keys] }));
  invoke("set_shortcuts", { shortcuts }).catch(() => undefined);
}

export function startShortcuts() {
  listen<ShortcutAction>("shortcut", ({ payload }) => run(payload)).catch(() => undefined);
  syncShortcuts();
  $effect.root(() => {
    $effect(() => {
      const active = Boolean(groupCall.current);
      if (active !== inCall) {
        inCall = active;
        syncShortcuts();
      }
    });
  });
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
