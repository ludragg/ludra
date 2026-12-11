<script lang="ts">
  import { onDestroy } from "svelte";
  import { cubicOut } from "svelte/easing";
  import { fly, type TransitionConfig } from "svelte/transition";
  import CallIcon from "@/components/call-icon/call-icon.svelte";
  import { t } from "@/i18n";
  import type { MusicTrack } from "@/protocol/ludra/v1/models_pb";
  import { formatMusicTime, music } from "@/stores/music.svelte";

  let {
    current,
    queueLength,
    isDirectLink,
    onretry,
    onclear,
  }: {
    current: MusicTrack | null;
    queueLength: number;
    isDirectLink: boolean;
    onretry: () => void;
    onclear: () => void;
  } = $props();

  const addedFeedbackMs = 1800;
  const directClearMs = 700;
  const skeletons = [0, 1, 2, 3];

  let addedIds = $state<Record<string, number>>({});
  let queuePulse = $state(false);
  let queuePulseTimer: number | undefined;
  let clearTimer: number | undefined;
  const addedTimers = new Map<string, number>();

  onDestroy(() => {
    window.clearTimeout(queuePulseTimer);
    window.clearTimeout(clearTimer);
    for (const timer of addedTimers.values()) {
      window.clearTimeout(timer);
    }
    addedTimers.clear();
  });

  function reducedMotion(): boolean {
    return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  function resultsIn(node: Element): TransitionConfig {
    if (reducedMotion()) {
      return { duration: 0 };
    }
    return fly(node, { y: 6, duration: 180, easing: cubicOut });
  }

  async function addTrack(videoId: string) {
    const clearAfter = isDirectLink;
    const hadCurrent = Boolean(current);
    const ok = await music.add(videoId);
    if (!ok) {
      return;
    }
    window.clearTimeout(addedTimers.get(videoId));
    addedIds = { ...addedIds, [videoId]: (addedIds[videoId] ?? 0) + 1 };
    addedTimers.set(
      videoId,
      window.setTimeout(() => {
        addedTimers.delete(videoId);
        const next = { ...addedIds };
        delete next[videoId];
        addedIds = next;
      }, addedFeedbackMs),
    );
    queuePulse = false;
    window.clearTimeout(queuePulseTimer);
    requestAnimationFrame(() => {
      queuePulse = true;
      queuePulseTimer = window.setTimeout(() => {
        queuePulse = false;
      }, 450);
    });
    if (clearAfter) {
      window.clearTimeout(clearTimer);
      if (!hadCurrent || reducedMotion()) {
        onclear();
        return;
      }
      clearTimer = window.setTimeout(() => {
        clearTimer = undefined;
        onclear();
      }, directClearMs);
    }
  }
</script>

<div class="group-music-search">
  {#if music.searching}
    <div class="group-music-search__list" aria-busy="true">
      {#each skeletons as item (item)}
        <div class="group-music-search__skeleton-row">
          <span class="group-music-search__skeleton group-music-search__skeleton--thumb"></span>
          <div class="group-music-search__skeleton-lines">
            <span class="group-music-search__skeleton group-music-search__skeleton--title"></span>
            <span class="group-music-search__skeleton group-music-search__skeleton--sub"></span>
          </div>
        </div>
      {/each}
    </div>
  {:else if music.searchError}
    <div class="group-music-search__error">
      <p class="group-music-search__error-title">{music.searchError}</p>
      <p class="group-music-search__error-hint">{t("music.searchHint")}</p>
      <button type="button" class="group-music-search__retry" onclick={onretry}>
        {t("music.retry")}
      </button>
    </div>
  {:else if music.results.length === 0 && music.searched}
    <div class="group-music-search__empty">
      <p class="group-music-search__empty-text">{t("music.noResults")}</p>
    </div>
  {:else if music.results.length > 0}
    <div class="group-music-search__head">
      <span>{t("music.results")}</span>
      {#if current}
        <button
          type="button"
          class="group-music-search__back"
          class:group-music-search__back--pulse={queuePulse}
          onclick={onclear}
        >
          {queueLength > 0 ? `${t("music.backToQueue")} (${queueLength})` : t("music.backToQueue")}
        </button>
      {/if}
    </div>
    <div class="group-music-search__list" in:resultsIn>
      {#each music.results as item (item.videoId)}
        {@const thumb = music.thumbs[item.videoId] ?? ""}
        {@const isPlaying = current?.videoId === item.videoId}
        {@const isAdding = music.addingId === item.videoId}
        {@const isAdded = Boolean(addedIds[item.videoId])}
        {@const addedSeq = addedIds[item.videoId] ?? 0}
        {#if item.unplayable || isPlaying}
          <div class="group-music-search__row" class:group-music-search__row--disabled={item.unplayable}>
            <span class="group-music-search__thumb">
              {#if thumb}
                <img src={thumb} alt="" class="group-music-search__thumb-img" />
              {:else}
                <span class="group-music-search__thumb-icon">
                  <CallIcon name="music" />
                </span>
              {/if}
            </span>
            <div class="group-music-search__meta">
              <span class="group-music-search__title" data-tooltip={item.title}>{item.title}</span>
              <span class="group-music-search__author">{item.author}</span>
            </div>
            {#if item.unplayable}
              <span class="group-music-search__pill group-music-search__pill--blocked">
                {t("music.unplayable")}
              </span>
            {:else}
              <span class="group-music-search__pill group-music-search__pill--playing">
                {t("music.playingNow")}
              </span>
            {/if}
          </div>
        {:else}
          <button
            type="button"
            class="group-music-search__row group-music-search__row--action"
            class:group-music-search__row--added={isAdded}
            disabled={isAdding}
            onclick={() => void addTrack(item.videoId)}
          >
            <span class="group-music-search__thumb">
              {#if thumb}
                <img src={thumb} alt="" class="group-music-search__thumb-img" />
              {:else}
                <span class="group-music-search__thumb-icon">
                  <CallIcon name="music" />
                </span>
              {/if}
            </span>
            <span class="group-music-search__meta">
              <span class="group-music-search__title" data-tooltip={item.title}>{item.title}</span>
              <span class="group-music-search__author">{item.author}</span>
            </span>
            {#if isAdded}
              {#key addedSeq}
                <span class="group-music-search__added-label">{t("music.added")}</span>
              {/key}
            {:else if item.durationSeconds > 0}
              <span class="group-music-search__dur">{formatMusicTime(item.durationSeconds)}</span>
            {/if}
            {#key addedSeq}
              <span
                class="group-music-search__add"
                class:group-music-search__add--adding={isAdding}
                class:group-music-search__add--added={isAdded}
                aria-hidden="true"
              >
                {#if isAdding}
                  <svg
                    class="group-music-search__spinner"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2.4"
                  >
                    <path d="M21 12a9 9 0 1 1-6.2-8.56" stroke-linecap="round" />
                  </svg>
                {:else if isAdded}
                  <svg
                    class="group-music-search__check"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2.6"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  >
                    <path d="M5 13l4 4L19 7" />
                  </svg>
                {:else}
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                {/if}
              </span>
            {/key}
          </button>
        {/if}
      {/each}
    </div>
  {/if}
</div>

<style>
  .group-music-search {
    display: flex;
    flex-direction: column;
    gap: 8px;
    flex: none;
  }

  .group-music-search__head {
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--subtle-color);
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex: none;
  }

  .group-music-search__back {
    border: 0;
    padding: 0;
    background: transparent;
    color: var(--brand-color);
    font-size: var(--tiny-font-size);
    font-weight: 600;
    text-transform: none;
    letter-spacing: 0;
  }

  .group-music-search__back:hover {
    text-decoration: underline;
  }

  .group-music-search__back--pulse {
    display: inline-block;
    color: var(--brand-color);
    animation: group-music-search-bump 0.34s cubic-bezier(0.22, 1, 0.36, 1);
  }

  .group-music-search__list {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .group-music-search__row {
    position: relative;
    width: 100%;
    padding: 6px 8px;
    border-radius: 6px;
    display: flex;
    align-items: center;
    gap: 8px;
    border: 1px solid transparent;
    background: transparent;
    text-align: left;
    transition:
      background ease 0.1s,
      border-color ease 0.1s;
  }

  .group-music-search__row--action:disabled {
    opacity: 0.6;
  }

  .group-music-search__row--action:hover:not(:disabled) .group-music-search__add {
    background: rgba(199, 125, 255, 0.26);
  }

  .group-music-search__row:hover:not(.group-music-search__row--disabled) {
    background: var(--surface-color);
    border-color: rgba(199, 125, 255, 0.25);
  }

  .group-music-search__row--disabled {
    opacity: 0.55;
  }

  .group-music-search__row--added,
  .group-music-search__row--added:hover:not(.group-music-search__row--disabled) {
    background: color-mix(in srgb, var(--brand-color) 11%, transparent);
    border-color: color-mix(in srgb, var(--brand-color) 42%, transparent);
    animation: group-music-search-row-added 0.36s cubic-bezier(0.22, 1, 0.36, 1);
  }

  .group-music-search__row--added::before {
    content: "";
    position: absolute;
    left: 0;
    top: 4px;
    bottom: 4px;
    width: 2.5px;
    border-radius: 0 2px 2px 0;
    background: var(--brand-color);
    animation: group-music-search-bar-in 0.24s cubic-bezier(0.22, 1, 0.36, 1);
  }

  .group-music-search__thumb {
    width: 44px;
    height: 26px;
    border-radius: 4px;
    overflow: hidden;
    flex: none;
    background: var(--dark-background-color);
    display: grid;
    place-items: center;
  }

  .group-music-search__thumb-img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .group-music-search__thumb-icon {
    width: 14px;
    height: 14px;
    color: var(--subtle-color);
  }

  .group-music-search__meta {
    min-width: 0;
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .group-music-search__title {
    font-size: var(--small-font-size);
    font-weight: 600;
    color: var(--muted-color);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .group-music-search__author {
    font-size: var(--tiny-font-size);
    color: var(--subtle-color);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .group-music-search__dur {
    font-size: var(--tiny-font-size);
    color: var(--subtle-color);
    font-variant-numeric: tabular-nums;
    flex: none;
  }

  .group-music-search__added-label {
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.02em;
    color: var(--brand-color);
    background: color-mix(in srgb, var(--brand-color) 16%, transparent);
    border: 1px solid color-mix(in srgb, var(--brand-color) 36%, transparent);
    border-radius: 999px;
    padding: 2px 7px;
    white-space: nowrap;
    flex: none;
    animation: group-music-search-fade-in 0.26s cubic-bezier(0.22, 1, 0.36, 1);
  }

  .group-music-search__add {
    position: relative;
    width: 24px;
    height: 24px;
    padding: 5px;
    border-radius: 6px;
    border: 1px solid rgba(199, 125, 255, 0.38);
    background: rgba(199, 125, 255, 0.14);
    color: var(--brand-color);
    display: grid;
    place-items: center;
    flex: none;
    transition:
      background ease 0.1s,
      border-color ease 0.1s,
      color ease 0.1s;
  }

  .group-music-search__add svg {
    width: 100%;
    height: 100%;
    display: block;
  }

  .group-music-search__add--adding {
    border-color: color-mix(in srgb, var(--brand-color) 55%, transparent);
    background: color-mix(in srgb, var(--brand-color) 20%, transparent);
  }

  .group-music-search__add--added,
  .group-music-search__row--action:hover:not(:disabled) .group-music-search__add--added {
    border-color: var(--brand-color);
    background: var(--brand-color);
    color: var(--on-brand-color);
    animation: group-music-search-check-pop 0.38s cubic-bezier(0.22, 1, 0.36, 1);
  }

  .group-music-search__add--added::after {
    content: "";
    position: absolute;
    inset: -1px;
    border-radius: inherit;
    border: 1.5px solid var(--brand-color);
    pointer-events: none;
    animation: group-music-search-ring 0.42s cubic-bezier(0.22, 1, 0.36, 1) forwards;
  }

  .group-music-search__spinner {
    animation: group-music-search-spin 0.7s linear infinite;
  }

  .group-music-search__check path {
    stroke-dasharray: 24;
    stroke-dashoffset: 24;
    animation: group-music-search-check-draw 0.24s ease-out 0.06s forwards;
  }

  .group-music-search__pill {
    font-size: 10px;
    font-weight: 600;
    padding: 2px 6px;
    border-radius: 4px;
    white-space: nowrap;
    flex: none;
  }

  .group-music-search__pill--playing {
    color: var(--brand-color);
    background: rgba(199, 125, 255, 0.14);
  }

  .group-music-search__pill--blocked {
    color: var(--warning-color);
    background: rgba(255, 193, 7, 0.12);
    border: 1px solid rgba(255, 193, 7, 0.25);
  }

  .group-music-search__skeleton-row {
    padding: 6px 8px;
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .group-music-search__skeleton-lines {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .group-music-search__skeleton {
    display: block;
    border-radius: 4px;
    background: rgba(255, 255, 255, 0.08);
    animation: group-music-search-pulse 1.2s ease-in-out infinite;
  }

  .group-music-search__skeleton--thumb {
    width: 44px;
    height: 26px;
    flex: none;
  }

  .group-music-search__skeleton--title {
    height: 12px;
    width: 72%;
  }

  .group-music-search__skeleton--sub {
    height: 10px;
    width: 45%;
  }

  .group-music-search__error {
    padding: 16px 12px;
    border-radius: 8px;
    background: rgba(225, 29, 72, 0.07);
    border: 1px solid rgba(225, 29, 72, 0.22);
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 8px;
  }

  .group-music-search__error-title {
    margin: 0;
    font-size: var(--small-font-size);
    font-weight: 600;
    color: #f6746b;
  }

  .group-music-search__error-hint {
    margin: 0;
    font-size: var(--tiny-font-size);
    color: var(--subtle-color);
  }

  .group-music-search__retry {
    height: 30px;
    padding: 0 12px;
    border-radius: 6px;
    border: 1px solid rgba(255, 255, 255, 0.14);
    background: transparent;
    color: var(--muted-color);
    font-size: var(--small-font-size);
    font-weight: 600;
  }

  .group-music-search__retry:hover {
    background: var(--active-color);
  }

  .group-music-search__empty {
    padding: 24px 16px;
    text-align: center;
  }

  .group-music-search__empty-text {
    margin: 0;
    font-size: var(--small-font-size);
    color: var(--subtle-color);
  }

  @keyframes group-music-search-pulse {
    0%,
    100% {
      opacity: 0.45;
    }
    50% {
      opacity: 0.9;
    }
  }

  @keyframes group-music-search-check-pop {
    0% {
      transform: scale(0.65);
    }
    55% {
      transform: scale(1.16);
    }
    80% {
      transform: scale(0.96);
    }
    100% {
      transform: scale(1);
    }
  }

  @keyframes group-music-search-ring {
    0% {
      transform: scale(1);
      opacity: 0.75;
    }
    100% {
      transform: scale(1.65);
      opacity: 0;
    }
  }

  @keyframes group-music-search-bar-in {
    from {
      transform: scaleY(0);
    }
    to {
      transform: scaleY(1);
    }
  }

  @keyframes group-music-search-check-draw {
    to {
      stroke-dashoffset: 0;
    }
  }

  @keyframes group-music-search-fade-in {
    from {
      opacity: 0;
      transform: translateX(8px) scale(0.88);
    }
    to {
      opacity: 1;
      transform: translateX(0) scale(1);
    }
  }

  @keyframes group-music-search-row-added {
    0% {
      transform: scale(0.985);
      background: color-mix(in srgb, var(--brand-color) 24%, transparent);
    }
    55% {
      transform: scale(1.006);
    }
    100% {
      transform: scale(1);
      background: color-mix(in srgb, var(--brand-color) 11%, transparent);
    }
  }

  @keyframes group-music-search-bump {
    0% {
      transform: scale(1);
    }
    40% {
      transform: scale(1.14) translateY(-1px);
    }
    100% {
      transform: scale(1) translateY(0);
    }
  }

  @keyframes group-music-search-spin {
    to {
      transform: rotate(360deg);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .group-music-search__back--pulse,
    .group-music-search__row--added,
    .group-music-search__row--added::before,
    .group-music-search__added-label,
    .group-music-search__add--added,
    .group-music-search__add--added::after,
    .group-music-search__spinner,
    .group-music-search__skeleton {
      animation: none;
    }

    .group-music-search__add--added::after {
      display: none;
    }

    .group-music-search__check path {
      animation: none;
      stroke-dashoffset: 0;
    }
  }
</style>
