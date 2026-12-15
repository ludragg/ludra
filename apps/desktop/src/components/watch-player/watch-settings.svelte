<script lang="ts">
  import { t } from "@/i18n";
  import { preferences } from "@/stores/preferences.svelte";
  import { video } from "@/stores/video.svelte";

  type View = "root" | "quality" | "captions";
  type Option = { id: string; label: string };

  const labels: Record<string, string> = {
    highres: "4320p",
    hd2160: "2160p",
    hd1440: "1440p",
    hd1080: "1080p",
    hd720: "720p",
    large: "480p",
    medium: "360p",
    small: "240p",
    tiny: "144p",
  };
  const order = Object.keys(labels);

  let { open = $bindable(), hidden }: { open: boolean; hidden: boolean } = $props();

  let root = $state<HTMLElement>();
  let view = $state<View>("root");

  const quality = $derived.by(() => {
    const from = order.indexOf(preferences.values.videoQuality);
    return (from < 0 ? undefined : order.slice(from).find((level) => video.levels.includes(level))) ?? "auto";
  });

  const rows = $derived([
    { view: "quality" as const, label: t("video.quality"), value: qualityName(quality), disabled: false },
    {
      view: "captions" as const,
      label: t("video.captions"),
      value: video.captions.length ? captionName(video.caption) : t("video.captionsNone"),
      disabled: !video.captions.length,
    },
  ]);

  const list = $derived.by((): { selected: string; options: Option[] } => {
    if (view === "quality") {
      const levels = ["auto", ...order.filter((level) => video.levels.includes(level))];
      return { selected: quality, options: levels.map((id) => ({ id, label: qualityName(id) })) };
    }
    const tracks = ["", ...video.captions.map((track) => track.id)];
    return { selected: video.caption, options: tracks.map((id) => ({ id, label: captionName(id) })) };
  });

  function qualityName(level: string): string {
    return labels[level] ?? t("video.automatic");
  }

  function captionName(id: string): string {
    return video.captions.find((track) => track.id === id)?.name ?? t("video.captionsOff");
  }

  function choose(id: string) {
    if (view === "quality") {
      video.setQuality(id);
    } else {
      video.setCaption(id);
    }
    view = "root";
  }

  function toggle() {
    view = "root";
    open = !open;
  }

  $effect(() => {
    if (hidden) {
      open = false;
    }
  });

  $effect(() => {
    if (!open) {
      return;
    }
    const dismiss = (event: Event) => {
      if (!event.composedPath().includes(root as EventTarget)) {
        open = false;
      }
    };
    window.addEventListener("pointerdown", dismiss, true);
    return () => window.removeEventListener("pointerdown", dismiss, true);
  });

  function onkeydown(event: KeyboardEvent) {
    if (!open || event.key !== "Escape") {
      return;
    }
    event.preventDefault();
    if (view === "root") {
      open = false;
    } else {
      view = "root";
    }
  }
</script>

<svelte:window {onkeydown} />

{#snippet chevron(path: string)}
  <svg
    class="watch-settings__chevron"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path d={path} />
  </svg>
{/snippet}

<div class="watch-settings" bind:this={root}>
  {#if open}
    <div class="watch-settings__menu" role="menu" aria-label={t("video.settings")}>
      {#if view === "root"}
        {#each rows as row (row.view)}
          <button
            type="button"
            class="watch-settings__item"
            role="menuitem"
            disabled={row.disabled}
            onclick={() => (view = row.view)}
          >
            <span class="watch-settings__label">{row.label}</span>
            <span class="watch-settings__value">{row.value}</span>
            {@render chevron("m9 18 6-6-6-6")}
          </button>
        {/each}
      {:else}
        <button
          type="button"
          class="watch-settings__item watch-settings__item--back"
          role="menuitem"
          aria-label={t("video.back")}
          onclick={() => (view = "root")}
        >
          {@render chevron("m15 18-6-6 6-6")}
          <span class="watch-settings__label">{t(`video.${view}`)}</span>
        </button>
        {#each list.options as option (option.id)}
          <button
            type="button"
            class="watch-settings__item"
            role="menuitemradio"
            aria-checked={list.selected === option.id}
            onclick={() => choose(option.id)}
          >
            <span class="watch-settings__label">{option.label}</span>
            {#if list.selected === option.id}
              {@render chevron("M20 6 9 17l-5-5")}
            {/if}
          </button>
        {/each}
      {/if}
    </div>
  {/if}
  <button
    type="button"
    class="watch-settings__toggle"
    class:watch-settings__toggle--open={open}
    aria-haspopup="menu"
    aria-expanded={open}
    aria-label={t("video.settings")}
    onclick={toggle}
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
      <path
        d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"
      />
      <circle cx="12" cy="12" r="3" />
    </svg>
  </button>
</div>

<style>
  .watch-settings {
    position: relative;
    flex: none;
    display: flex;
  }

  .watch-settings__toggle {
    width: 32px;
    height: 32px;
    padding: 0;
    display: grid;
    place-items: center;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--muted-color);
  }

  .watch-settings__toggle:hover,
  .watch-settings__toggle--open {
    background: rgba(255, 255, 255, 0.12);
  }

  .watch-settings__toggle svg {
    width: 18px;
  }

  .watch-settings__menu {
    position: absolute;
    right: -40px;
    bottom: 40px;
    width: 230px;
    max-height: calc(100cqh - 60px);
    padding: 4px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    border: 1px solid var(--border-color);
    border-radius: 8px;
    background: var(--background-color);
    color: #f0f1f7;
  }

  .watch-settings__item {
    min-height: 30px;
    flex: none;
    padding: 0 8px;
    display: flex;
    align-items: center;
    gap: 8px;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: inherit;
    font-size: var(--small-font-size);
    text-align: left;
  }

  .watch-settings__item:hover:not(:disabled) {
    background: var(--active-color);
  }

  .watch-settings__item:disabled {
    color: var(--subtle-color);
    cursor: default;
  }

  .watch-settings__item--back {
    margin-bottom: 4px;
    border-bottom: 1px solid var(--border-color);
    border-radius: 4px 4px 0 0;
    font-weight: 700;
  }

  .watch-settings__label {
    min-width: 0;
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .watch-settings__value {
    max-width: 110px;
    overflow: hidden;
    color: var(--subtle-color);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .watch-settings__chevron {
    width: 14px;
    height: 14px;
    flex: none;
  }
</style>
