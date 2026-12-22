<script lang="ts">
  import { onDestroy } from "svelte";
  import { t } from "@/i18n";
  import { syncShortcuts } from "@/services/shortcuts.svelte";
  import { preferences, type ShortcutAction } from "@/stores/preferences.svelte";

  type Key = { code: number; name: string };

  const actions: ShortcutAction[] = ["mute", "deafen"];
  const modifiers = [17, 16, 18, 91, 92];
  const names: Record<string, string> = {
    Control: "Ctrl",
    Meta: "Win",
    AltGraph: "AltGr",
    ArrowUp: "↑",
    ArrowDown: "↓",
    ArrowLeft: "←",
    ArrowRight: "→",
  };

  let recording = $state<ShortcutAction | null>(null);
  let held = $state<Key[]>([]);

  onDestroy(() => stop());

  function keyName(event: KeyboardEvent): string {
    const digit = /^Digit(\d)$/.exec(event.code);
    if (digit) {
      return digit[1];
    }
    if (event.code.startsWith("Numpad")) {
      return `Num ${event.key}`;
    }
    if (event.key === "Dead") {
      return event.code.replace(/^Key/, "");
    }
    if (event.key === " ") {
      return t("settings.keySpace");
    }
    return names[event.key] ?? (event.key.length === 1 ? event.key.toUpperCase() : event.key);
  }

  function rank(key: Key): number {
    const index = modifiers.indexOf(key.code);
    return index < 0 ? modifiers.length : index;
  }

  function start(action: ShortcutAction) {
    recording = action;
    held = [];
    syncShortcuts(true);
  }

  function stop() {
    if (!recording) {
      return;
    }
    recording = null;
    held = [];
    syncShortcuts();
  }

  function save(action: ShortcutAction) {
    const sorted = [...held].sort((a, b) => rank(a) - rank(b));
    const keys = sorted.map((key) => key.code);
    const next = { ...preferences.values.shortcuts };
    for (const other of actions) {
      const taken = next[other]?.keys;
      if (taken && taken.length === keys.length && taken.every((code) => keys.includes(code))) {
        delete next[other];
      }
    }
    next[action] = { keys, label: sorted.map((key) => key.name).join(" + ") };
    preferences.set("shortcuts", next);
    stop();
  }

  function clear(action: ShortcutAction) {
    const next = { ...preferences.values.shortcuts };
    delete next[action];
    preferences.set("shortcuts", next);
    syncShortcuts();
  }

  function onkeydown(event: KeyboardEvent) {
    if (!recording) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Escape" && !held.length) {
      stop();
      return;
    }
    const code = event.keyCode;
    if (!event.repeat && code && code !== 229 && !held.some((key) => key.code === code)) {
      held = [...held, { code, name: keyName(event) }];
    }
  }

  function onkeyup(event: KeyboardEvent) {
    if (!recording) {
      return;
    }
    event.preventDefault();
    if (held.length) {
      save(recording);
    }
  }
</script>

<div class="settings-shortcuts">
  {#each actions as action (action)}
    {@const shortcut = preferences.values.shortcuts[action]}
    {@const active = recording === action}
    <div class="settings-shortcuts__item">
      <span class="settings-shortcuts__label" id="shortcut-{action}">
        {t(action === "mute" ? "settings.shortcutMute" : "settings.shortcutDeafen")}
      </span>
      <div class="settings-shortcuts__control">
        <button
          type="button"
          class="settings-shortcuts__field"
          class:settings-shortcuts__field--recording={active}
          class:settings-shortcuts__field--empty={!shortcut || active}
          data-shortcut-field
          aria-describedby="shortcut-{action}"
          onclick={() => start(action)}
          onblur={stop}
          {onkeydown}
          {onkeyup}
        >
          {#if active}
            {held.length ? held.map((key) => key.name).join(" + ") : t("settings.shortcutPress")}
          {:else}
            {shortcut?.label ?? t("settings.shortcutNone")}
          {/if}
        </button>
        {#if shortcut && !active}
          <button
            type="button"
            class="settings-shortcuts__clear"
            aria-label={t("settings.shortcutClear")}
            data-tooltip={t("settings.shortcutClear")}
            onclick={() => clear(action)}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
            </svg>
          </button>
        {/if}
      </div>
    </div>
  {/each}
</div>

<style>
  .settings-shortcuts {
    width: 220px;
    margin-top: 6px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .settings-shortcuts__item {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .settings-shortcuts__label {
    font-size: var(--hint-font-size);
    color: var(--body-color);
  }

  .settings-shortcuts__control {
    position: relative;
  }

  .settings-shortcuts__field {
    width: 100%;
    height: 40px;
    padding: 0 40px 0 12px;
    overflow: hidden;
    border: 1px solid var(--border-color);
    border-radius: 8px;
    background: var(--background-color);
    color: var(--muted-color);
    text-align: left;
    text-overflow: ellipsis;
    white-space: nowrap;
    transition: border-color ease 0.2s;
  }

  .settings-shortcuts__field:hover {
    border-color: rgba(255, 255, 255, 0.15);
  }

  .settings-shortcuts__field--empty {
    color: var(--subtle-color);
  }

  .settings-shortcuts__field--recording,
  .settings-shortcuts__field--recording:hover {
    border-color: rgba(255, 255, 255, 0.3);
  }

  .settings-shortcuts__clear {
    position: absolute;
    right: 6px;
    top: 6px;
    width: 28px;
    height: 28px;
    padding: 7px;
    display: grid;
    place-items: center;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--subtle-color);
  }

  .settings-shortcuts__clear svg {
    width: 100%;
    height: 100%;
    display: block;
  }

  .settings-shortcuts__clear:hover {
    background: var(--active-color);
    color: var(--muted-color);
  }
</style>
