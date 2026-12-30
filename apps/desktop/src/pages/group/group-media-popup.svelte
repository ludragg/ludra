<script lang="ts">
  import { untrack } from "svelte";
  import CallIcon from "@/components/call-icon/call-icon.svelte";
  import { reveal } from "@/helpers/reveal";
  import { t } from "@/i18n";
  import type { MediaRoom } from "@/stores/media-room.svelte";
  import GroupMediaIdle from "./group-media-idle.svelte";
  import GroupMusicLyrics from "./group-music-lyrics.svelte";
  import GroupMediaNow from "./group-media-now.svelte";
  import GroupMediaQueue from "./group-media-queue.svelte";
  import GroupMediaSearch from "./group-media-search.svelte";

  let { media, anchor, onclose }: { media: MediaRoom; anchor: HTMLElement; onclose: () => void } = $props();

  const size = 320;
  const gap = 8;
  const edge = 12;
  const titleBarHeight = 32;

  const youtubeLinkPattern = /(?:youtube\.com|youtu\.be)\//i;
  const streamLinkPattern = /(?:twitch\.tv|kick\.com)\//i;
  const spotifyLinkPattern = /(?:open\.spotify\.com\/|^spotify:)/i;

  let input = $state(untrack(() => media.query));

  const button = untrack(() => anchor);

  let popup = $state<HTMLElement>();
  let box = $state(measure());

  function measure() {
    const rect = button.getBoundingClientRect();
    const centered = rect.left + rect.width / 2 - size / 2;
    const lowest = window.innerHeight - size - edge;
    const below = rect.bottom + gap;
    const above = rect.top - gap - size;
    const ceiling = titleBarHeight + edge;
    const top = below <= lowest ? below : above >= ceiling ? above : lowest;
    return {
      left: Math.round(Math.max(edge, Math.min(centered, window.innerWidth - size - edge))),
      top: Math.round(Math.max(ceiling, top)),
    };
  }

  function place() {
    box = measure();
  }

  $effect(() => {
    const observer = new ResizeObserver(place);
    observer.observe(button.closest("section, .watch-player") ?? button);
    return () => observer.disconnect();
  });

  $effect(() => {
    const dismiss = (event: Event) => {
      const target = event.target as Element;
      if (!popup?.contains(target) && !button.contains(target) && !target.closest(".group-music-bar")) {
        onclose();
      }
    };
    window.addEventListener("pointerdown", dismiss, true);
    return () => window.removeEventListener("pointerdown", dismiss, true);
  });

  const current = $derived(media.room?.current ?? null);
  const queue = $derived(media.room?.queue ?? []);
  const trimmedInput = $derived(input.trim());
  const isDirectLink = $derived(isLink(trimmedInput));
  const searchingView = $derived(media.searching || media.searched || Boolean(media.searchError));
  let latest = { text: "", skipped: false };

  const banner = $derived(media.actionError || media.notice);
  const shown = $derived.by(() => {
    if (banner) {
      latest = { text: banner, skipped: !media.actionError };
    }
    return latest;
  });

  function isLink(text: string): boolean {
    return (
      youtubeLinkPattern.test(text) ||
      (media.kind === "video" && streamLinkPattern.test(text)) ||
      (media.kind === "music" && spotifyLinkPattern.test(text))
    );
  }

  function handleInput(value: string, pasted: boolean) {
    input = value;
    const trimmed = value.trim();
    if (!trimmed) {
      media.clearSearch();
      return;
    }
    if (pasted && isLink(trimmed)) {
      void media.search(trimmed);
    }
  }

  function submitSearch(event: SubmitEvent) {
    event.preventDefault();
    if (!trimmedInput) {
      media.clearSearch();
      return;
    }
    void media.search(trimmedInput);
  }

  function clearInput() {
    input = "";
    media.clearSearch();
  }

  function onkeydown(event: KeyboardEvent) {
    if (event.key !== "Escape" || event.defaultPrevented) {
      return;
    }
    event.preventDefault();
    if (input || searchingView) {
      clearInput();
      return;
    }
    onclose();
  }
</script>

<svelte:window {onkeydown} onresize={place} />

<div
  class="group-media-popup"
  role="dialog"
  aria-labelledby="group-media-popup-title"
  bind:this={popup}
  style:left="{box.left}px"
  style:top="{box.top}px"
>
  <header class="group-media-popup__header">
    <h2 id="group-media-popup-title" class="group-media-popup__title">{t(`${media.kind}.title`)}</h2>
    <button
      type="button"
      class="group-media-popup__close"
      aria-label={t(`${media.kind}.close`)}
      data-tooltip={t(`${media.kind}.close`)}
      onclick={onclose}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        aria-hidden="true"
      >
        <path d="M18 6 6 18M6 6l12 12" />
      </svg>
    </button>
  </header>

  <div class="group-media-popup__scroll">
    <div class="group-media-popup__top">
      <form class="group-media-popup__search" onsubmit={submitSearch}>
        <svg
          class="group-media-popup__search-icon"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <circle cx="11" cy="11" r="8" />
          <path d="m21 21-4.3-4.3" />
        </svg>
        <input
          class="group-media-popup__input"
          type="search"
          value={input}
          placeholder={t(`${media.kind}.searchPlaceholder`)}
          aria-label={t(`${media.kind}.searchPlaceholder`)}
          oninput={(event) =>
            handleInput(
              event.currentTarget.value,
              event instanceof InputEvent && /^insertFrom(Paste|Drop)$/.test(event.inputType),
            )}
        />
        {#if input}
          <button
            type="button"
            class="group-media-popup__clear"
            aria-label={t(`${media.kind}.clearSearch`)}
            onclick={clearInput}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              aria-hidden="true"
            >
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        {/if}
      </form>

      {#if banner}
        <div transition:reveal>
          <div class="group-media-popup__banner" role="status">
            {#if shown.skipped}
              <span class="group-media-popup__banner-icon">
                <CallIcon name="blocked" />
              </span>
            {:else}
              <svg
                class="group-media-popup__banner-icon"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                <path d="M12 9v4M12 17h.01" />
              </svg>
            {/if}
            <span class="group-media-popup__banner-text">{shown.text}</span>
            {#if shown.skipped}
              <button
                type="button"
                class="group-media-popup__banner-close"
                aria-label={t(`${media.kind}.dismissNotice`)}
                onclick={() => media.dismissNotice()}
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  aria-hidden="true"
                >
                  <path d="M18 6 6 18M6 6l12 12" />
                </svg>
              </button>
            {/if}
          </div>
        </div>
      {/if}
    </div>

    {#if searchingView}
      <GroupMediaSearch {media} {current} queueLength={queue.length} {isDirectLink} onclear={clearInput} />
    {:else}
      {#if current}
        {#if media.kind === "music"}
          <GroupMusicLyrics itemId={current.itemId} videoId={current.videoId} />
        {/if}
        <GroupMediaNow {media} {current} />
        {#if queue.length > 0}
          <GroupMediaQueue {media} {queue} />
        {/if}
      {/if}
      <GroupMediaIdle {media} {current} />
    {/if}
  </div>
</div>

<style>
  .group-media-popup {
    position: fixed;
    z-index: 15;
    width: 320px;
    height: 320px;
    display: flex;
    flex-direction: column;
    border: 1px solid var(--border-color);
    border-radius: 12px;
    background: var(--background-color);
    overflow: hidden;
    animation: group-media-popup-in 0.12s ease-out;
  }

  @keyframes group-media-popup-in {
    from {
      opacity: 0;
      scale: 0.97;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .group-media-popup {
      animation: none;
    }
  }

  .group-media-popup__header {
    padding: 8px 10px 8px 12px;
    border-bottom: 1px solid var(--border-color);
    display: flex;
    align-items: center;
    gap: 8px;
    flex: none;
    min-width: 0;
  }

  .group-media-popup__title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 14px;
    font-weight: 700;
    color: var(--muted-color);
  }

  .group-media-popup__close {
    margin-left: auto;
    width: 26px;
    height: 26px;
    padding: 5px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--subtle-color);
    display: grid;
    place-items: center;
    flex: none;
    transition:
      background ease 0.1s,
      color ease 0.1s;
  }

  .group-media-popup__close:hover {
    background: var(--active-color);
    color: var(--muted-color);
  }

  .group-media-popup__close svg,
  .group-media-popup__clear svg,
  .group-media-popup__banner-close svg {
    width: 100%;
    height: 100%;
    display: block;
  }

  .group-media-popup__scroll {
    min-height: 0;
    flex: 1;
    overflow-y: auto;
    scrollbar-gutter: stable;
    padding: 10px 7px 12px 12px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .group-media-popup__scroll::-webkit-scrollbar {
    width: 5px;
  }

  .group-media-popup__scroll::-webkit-scrollbar-track {
    background: transparent;
  }

  .group-media-popup__top {
    display: flex;
    flex-direction: column;
    gap: 8px;
    flex: none;
  }

  .group-media-popup__search {
    height: 34px;
    padding: 0 8px 0 12px;
    display: flex;
    align-items: center;
    gap: 8px;
    border: 1px solid transparent;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.06);
    color: var(--subtle-color);
    transition:
      background ease 0.1s,
      border-color ease 0.1s;
  }

  .group-media-popup__search:focus-within {
    border-color: var(--hover-color);
    background: rgba(255, 255, 255, 0.08);
  }

  .group-media-popup__search-icon {
    width: 14px;
    height: 14px;
    flex: none;
    translate: 0 -1px;
  }

  .group-media-popup__input {
    min-width: 0;
    flex: 1;
    border: 0;
    background: transparent;
    color: var(--muted-color);
    font-size: var(--small-font-size);
    outline: none;
  }

  .group-media-popup__input::-webkit-search-cancel-button {
    display: none;
  }

  .group-media-popup__clear {
    width: 20px;
    height: 20px;
    padding: 3px;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: var(--subtle-color);
    display: grid;
    place-items: center;
    flex: none;
  }

  .group-media-popup__clear:hover {
    color: var(--muted-color);
  }

  .group-media-popup__banner {
    padding: 8px 10px;
    border-radius: 6px;
    background: color-mix(in srgb, var(--notice-color) 10%, transparent);
    border: 1px solid color-mix(in srgb, var(--notice-color) 25%, transparent);
    color: var(--notice-color);
    font-size: var(--tiny-font-size);
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .group-media-popup__banner-icon {
    width: 14px;
    height: 14px;
    flex: none;
  }

  .group-media-popup__banner-text {
    min-width: 0;
    flex: 1;
  }

  .group-media-popup__banner-close {
    width: 20px;
    height: 20px;
    padding: 3px;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: inherit;
    flex: none;
  }
</style>
