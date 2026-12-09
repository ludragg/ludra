<script lang="ts">
  import { flip } from "svelte/animate";
  import { cubicOut } from "svelte/easing";
  import { fly, type TransitionConfig } from "svelte/transition";
  import CallIcon from "@/components/call-icon/call-icon.svelte";
  import { t } from "@/i18n";
  import type { MusicTrack } from "@/protocol/ludra/v1/models_pb";
  import { formatMusicTime, music } from "@/stores/music.svelte";

  let { queue }: { queue: MusicTrack[] } = $props();

  const totalDuration = $derived(
    queue.reduce((sum, item) => sum + (item.durationSeconds > 0 ? item.durationSeconds : 0), 0),
  );

  function reducedMotion(): boolean {
    return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  function queueFlip(node: Element, animation: { from: DOMRect; to: DOMRect }) {
    return flip(node, animation, { duration: reducedMotion() ? 0 : 220, easing: cubicOut });
  }

  function queueItem(node: Element): TransitionConfig {
    if (reducedMotion()) {
      return { duration: 0 };
    }
    return fly(node, { y: 8, duration: 180, easing: cubicOut });
  }
</script>

<section class="group-music-queue" aria-label={t("music.queue")}>
  <div class="group-music-queue__head">
    <span>{t("music.queue")}</span>
    <span class="group-music-queue__summary">
      <span>{t("music.queueCount", { count: queue.length })}</span>
      {#if totalDuration > 0}
        <span aria-hidden="true">·</span>
        <span class="group-music-queue__total">{formatMusicTime(totalDuration)}</span>
      {/if}
    </span>
  </div>
  {#if queue.length > 0}
    <div class="group-music-queue__list">
      {#each queue as item, index (item.itemId)}
        {@const thumb = music.thumbs[item.videoId] ?? ""}
        <div class="group-music-queue__row" animate:queueFlip transition:queueItem>
          <span class="group-music-queue__index">{index + 1}</span>
          <span class="group-music-queue__thumb">
            {#if thumb}
              <img src={thumb} alt="" class="group-music-queue__thumb-img" />
            {:else}
              <span class="group-music-queue__thumb-icon">
                <CallIcon name="music" />
              </span>
            {/if}
          </span>
          <div class="group-music-queue__meta">
            <span class="group-music-queue__title" data-tooltip={item.title}>{item.title}</span>
            {#if item.author}
              <span class="group-music-queue__author">{item.author}</span>
            {/if}
            {#if item.addedByName}
              <span class="group-music-queue__added">{t("music.addedBy", { name: item.addedByName })}</span>
            {/if}
          </div>
          {#if item.durationSeconds > 0}
            <span class="group-music-queue__dur">{formatMusicTime(item.durationSeconds)}</span>
          {/if}
          <button
            type="button"
            class="group-music-queue__remove"
            aria-label={t("music.remove")}
            data-tooltip={t("music.remove")}
            onclick={() => music.remove(item.itemId)}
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
        </div>
      {/each}
    </div>
  {:else}
    <div class="group-music-queue__empty" in:queueItem>
      <span>{t("music.queueEmpty")}</span>
    </div>
  {/if}
</section>

<style>
  .group-music-queue {
    display: flex;
    flex-direction: column;
    gap: 8px;
    flex: none;
  }

  .group-music-queue__head {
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

  .group-music-queue__summary {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-variant-numeric: tabular-nums;
  }

  .group-music-queue__total {
    color: var(--muted-color);
    opacity: 0.78;
  }

  .group-music-queue__list {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .group-music-queue__row {
    width: 100%;
    padding: 6px 8px;
    border-radius: 6px;
    display: flex;
    align-items: center;
    gap: 8px;
    border: 1px solid transparent;
    background: var(--surface-color);
    text-align: left;
    transition: border-color ease 0.1s;
  }

  .group-music-queue__row:hover {
    border-color: rgba(199, 125, 255, 0.25);
  }

  .group-music-queue__index {
    width: 14px;
    text-align: center;
    font-size: var(--tiny-font-size);
    color: var(--subtle-color);
    font-variant-numeric: tabular-nums;
    flex: none;
  }

  .group-music-queue__thumb {
    width: 32px;
    height: 32px;
    border-radius: 4px;
    overflow: hidden;
    flex: none;
    background: var(--dark-background-color);
    display: grid;
    place-items: center;
  }

  .group-music-queue__thumb-img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .group-music-queue__thumb-icon {
    width: 14px;
    height: 14px;
    color: var(--subtle-color);
  }

  .group-music-queue__meta {
    min-width: 0;
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .group-music-queue__title {
    font-size: var(--small-font-size);
    font-weight: 600;
    color: var(--muted-color);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .group-music-queue__author {
    font-size: var(--tiny-font-size);
    color: var(--subtle-color);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .group-music-queue__added {
    font-size: 11px;
    color: var(--subtle-color);
    opacity: 0.78;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .group-music-queue__dur {
    font-size: var(--tiny-font-size);
    color: var(--subtle-color);
    font-variant-numeric: tabular-nums;
    flex: none;
  }

  .group-music-queue__remove {
    width: 24px;
    height: 24px;
    padding: 5px;
    border-radius: 5px;
    border: 0;
    background: transparent;
    color: var(--subtle-color);
    display: grid;
    place-items: center;
    flex: none;
    transition:
      background ease 0.1s,
      color ease 0.1s;
  }

  .group-music-queue__remove svg {
    width: 100%;
    height: 100%;
    display: block;
  }

  .group-music-queue__remove:hover {
    background: var(--active-color);
    color: var(--muted-color);
  }

  .group-music-queue__empty {
    padding: 14px 12px;
    border-radius: 8px;
    background: var(--surface-color);
    border: 1px dashed var(--border-color);
    text-align: center;
    font-size: var(--small-font-size);
    color: var(--subtle-color);
    line-height: 1.45;
  }
</style>
