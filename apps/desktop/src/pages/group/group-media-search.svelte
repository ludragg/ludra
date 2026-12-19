<script lang="ts">
  import LiveMark from "@/components/live-mark/live-mark.svelte";
  import { onDestroy } from "svelte";
  import CallIcon from "@/components/call-icon/call-icon.svelte";
  import Marquee from "@/components/marquee/marquee.svelte";
  import { t } from "@/i18n";
  import type { MusicTrack } from "@/protocol/ludra/v1/models_pb";
  import { formatMediaTime, type MediaRoom } from "@/stores/media-room.svelte";
  import { fade } from "svelte/transition";

  let {
    media,
    current,
    queueLength,
    isDirectLink,
    onclear,
  }: {
    media: MediaRoom;
    current: MusicTrack | null;
    queueLength: number;
    isDirectLink: boolean;
    onclear: () => void;
  } = $props();

  const skeletons = [0, 1, 2, 3];

  const results = $derived(isDirectLink ? media.results : media.results.filter((item) => !item.unplayable));

  let hovered = $state("");
  let queuePulse = $state(false);
  let queuePulseTimer: number | undefined;

  onDestroy(() => {
    window.clearTimeout(queuePulseTimer);
  });

  let confirming = $state(false);
  let allButton = $state<HTMLButtonElement>();

  function forget(event: PointerEvent) {
    if (confirming && !allButton?.contains(event.target as Node)) {
      confirming = false;
    }
  }

  async function addAll() {
    if (!confirming) {
      confirming = true;
      return;
    }
    confirming = false;
    if (await media.addList()) {
      onclear();
    }
  }

  async function addTrack(videoId: string) {
    const clearAfter = isDirectLink && !media.playlistLink;
    const ok = await media.add(videoId);
    if (!ok) {
      return;
    }
    if (clearAfter) {
      onclear();
      return;
    }
    queuePulse = false;
    window.clearTimeout(queuePulseTimer);
    requestAnimationFrame(() => {
      queuePulse = true;
      queuePulseTimer = window.setTimeout(() => {
        queuePulse = false;
      }, 450);
    });
  }
</script>

<svelte:window onpointerdowncapture={forget} />

<div class="group-media-search">
  {#if media.searching}
    <div class="group-media-search__list" aria-busy="true">
      {#each skeletons as item (item)}
        <div class="group-media-search__skeleton-row">
          <span class="group-media-search__skeleton group-media-search__skeleton--thumb"></span>
          <div class="group-media-search__skeleton-lines">
            <span class="group-media-search__skeleton group-media-search__skeleton--title"></span>
            <span class="group-media-search__skeleton group-media-search__skeleton--sub"></span>
          </div>
        </div>
      {/each}
    </div>
  {:else if media.searchError}
    <div class="group-media-search__error">
      <p class="group-media-search__error-title">{media.searchError}</p>
      <p class="group-media-search__error-hint">{t(`${media.kind}.searchHint`)}</p>
    </div>
  {:else if results.length === 0 && media.searched}
    <div class="group-media-search__empty">
      <p class="group-media-search__empty-text">{t(`${media.kind}.noResults`)}</p>
    </div>
  {:else if results.length > 0}
    <div class="group-media-search__head">
      <span
        >{media.playlistLink
          ? t(`${media.kind}.playlistCount`, { count: results.length })
          : t(`${media.kind}.results`)}</span
      >
      {#if media.playlistLink}
        <button
          type="button"
          class="group-media-search__all"
          class:group-media-search__all--confirm={confirming}
          disabled={media.addingList}
          bind:this={allButton}
          onclick={() => void addAll()}
        >
          {#key confirming}
            <span in:fade={{ duration: 150 }}>{confirming ? t("common.sure") : t(`${media.kind}.addAll`)}</span>
          {/key}
        </button>
      {:else if current}
        <button
          type="button"
          class="group-media-search__back"
          class:group-media-search__back--pulse={queuePulse}
          onclick={onclear}
        >
          {queueLength > 0 ? `${t(`${media.kind}.backToQueue`)} (${queueLength})` : t(`${media.kind}.backToQueue`)}
        </button>
      {/if}
    </div>
    <div class="group-media-search__list">
      {#each results as item (item.videoId)}
        {@const thumb = media.thumbs[item.videoId] ?? ""}
        {@const isAdding = media.addingId === item.videoId}
        {@const reason = item.ageRestricted ? t(`${media.kind}.ageRestricted`) : t(`${media.kind}.unplayable`)}
        {#if item.unplayable}
          <div
            class="group-media-search__row group-media-search__row--disabled"
            role="presentation"
            onpointerenter={() => (hovered = item.videoId)}
            onpointerleave={() => (hovered = "")}
          >
            <span class="group-media-search__thumb">
              {#if thumb}
                <img src={thumb} alt="" class="group-media-search__thumb-img" />
              {:else}
                <span class="group-media-search__thumb-icon">
                  <CallIcon name={media.kind} />
                </span>
              {/if}
            </span>
            <div class="group-media-search__meta">
              <span class="group-media-search__title"
                ><Marquee text={item.title} active={hovered === item.videoId} /></span
              >
              <span class="group-media-search__author">{item.author}</span>
            </div>
            <span class="group-media-search__flag" role="img" aria-label={reason} data-tooltip={reason}>
              <CallIcon name="blocked" />
            </span>
          </div>
        {:else}
          <button
            type="button"
            class="group-media-search__row group-media-search__row--action"
            disabled={isAdding}
            onclick={() => void addTrack(item.videoId)}
            onpointerenter={() => (hovered = item.videoId)}
            onpointerleave={() => (hovered = "")}
          >
            <span class="group-media-search__thumb">
              {#if thumb}
                <img src={thumb} alt="" class="group-media-search__thumb-img" />
              {:else}
                <span class="group-media-search__thumb-icon">
                  <CallIcon name={media.kind} />
                </span>
              {/if}
            </span>
            <span class="group-media-search__meta">
              <span class="group-media-search__title"
                ><Marquee text={item.title} active={hovered === item.videoId} /></span
              >
              <span class="group-media-search__author">{item.author}</span>
            </span>
            {#if item.live}
              <LiveMark />
            {:else if item.durationSeconds > 0}
              <span class="group-media-search__dur">{formatMediaTime(item.durationSeconds)}</span>
            {/if}
          </button>
        {/if}
      {/each}
    </div>
  {/if}
</div>

<style>
  .group-media-search {
    display: flex;
    flex-direction: column;
    gap: 8px;
    flex: 1 0 auto;
  }

  .group-media-search__head {
    font-size: var(--tiny-font-size);
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--subtle-color);
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex: none;
  }

  .group-media-search__all {
    height: 24px;
    padding: 0 10px;
    border: 1px solid rgba(255, 255, 255, 0.14);
    border-radius: 6px;
    background: transparent;
    color: var(--muted-color);
    font-size: var(--tiny-font-size);
    font-weight: 600;
    text-transform: none;
    letter-spacing: 0;
    transition:
      background ease 0.1s,
      color ease 0.15s,
      border-color ease 0.15s;
  }

  .group-media-search__all--confirm {
    color: var(--notice-color);
    border-color: color-mix(in srgb, var(--notice-color) 45%, transparent);
  }

  .group-media-search__all:hover:not(:disabled) {
    background: var(--active-color);
  }

  .group-media-search__all:disabled {
    opacity: 0.6;
  }

  .group-media-search__back {
    border: 0;
    padding: 0;
    background: transparent;
    color: var(--muted-color);
    font-size: var(--tiny-font-size);
    font-weight: 600;
    text-transform: none;
    letter-spacing: 0;
  }

  .group-media-search__back:hover {
    text-decoration: underline;
  }

  .group-media-search__back--pulse {
    display: inline-block;
    color: var(--muted-color);
    animation: group-media-search-bump 0.28s ease-out;
  }

  .group-media-search__list {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .group-media-search__row {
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

  .group-media-search__row--action:disabled {
    opacity: 0.6;
  }

  .group-media-search__row:hover:not(.group-media-search__row--disabled) {
    background: var(--surface-color);
    border-color: var(--hover-color);
  }

  .group-media-search__row--disabled {
    opacity: 0.55;
  }

  .group-media-search__thumb {
    width: 44px;
    height: 26px;
    border-radius: 4px;
    overflow: hidden;
    flex: none;
    background: var(--dark-background-color);
    display: grid;
    place-items: center;
  }

  .group-media-search__thumb-img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .group-media-search__thumb-icon {
    width: 14px;
    height: 14px;
    color: var(--subtle-color);
  }

  .group-media-search__meta {
    min-width: 0;
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .group-media-search__title {
    font-size: var(--small-font-size);
    font-weight: 600;
    color: var(--muted-color);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .group-media-search__author {
    font-size: var(--tiny-font-size);
    color: var(--subtle-color);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .group-media-search__dur {
    font-size: var(--tiny-font-size);
    color: var(--subtle-color);
    font-variant-numeric: tabular-nums;
    flex: none;
  }

  .group-media-search__flag {
    width: 16px;
    height: 16px;
    margin-right: 2px;
    flex: none;
    color: var(--notice-color);
  }

  .group-media-search__skeleton-row {
    padding: 6px 8px;
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .group-media-search__skeleton-lines {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .group-media-search__skeleton {
    display: block;
    border-radius: 4px;
    background: rgba(255, 255, 255, 0.08);
    animation: group-media-search-pulse 1.2s ease-in-out infinite;
  }

  .group-media-search__skeleton--thumb {
    width: 44px;
    height: 26px;
    flex: none;
  }

  .group-media-search__skeleton--title {
    height: 12px;
    width: 72%;
  }

  .group-media-search__skeleton--sub {
    height: 10px;
    width: 45%;
  }

  .group-media-search__error,
  .group-media-search__empty {
    flex: 1;
    padding: 0 8px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    text-align: center;
    gap: 8px;
  }

  .group-media-search__error {
    animation: group-media-search-in 0.18s ease-out;
  }

  .group-media-search__error-title {
    margin: 0;
    font-size: var(--small-font-size);
    font-weight: 600;
    color: #f6746b;
  }

  .group-media-search__error-hint {
    margin: 0;
    font-size: var(--tiny-font-size);
    color: var(--subtle-color);
  }

  .group-media-search__empty-text {
    margin: 0;
    font-size: var(--small-font-size);
    color: var(--subtle-color);
  }

  @keyframes group-media-search-pulse {
    0%,
    100% {
      opacity: 0.45;
    }
    50% {
      opacity: 0.9;
    }
  }

  @keyframes group-media-search-bump {
    0% {
      opacity: 0.7;
      translate: 0 -1px;
    }
    100% {
      opacity: 1;
      translate: 0 0;
    }
  }

  @keyframes group-media-search-in {
    from {
      opacity: 0;
      translate: 0 4px;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .group-media-search__back--pulse,
    .group-media-search__error,
    .group-media-search__skeleton {
      animation: none;
    }
  }
</style>
