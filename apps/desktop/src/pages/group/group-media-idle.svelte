<script lang="ts">
  import { untrack } from "svelte";
  import CallIcon from "@/components/call-icon/call-icon.svelte";
  import LiveMark from "@/components/live-mark/live-mark.svelte";
  import Marquee from "@/components/marquee/marquee.svelte";
  import { t } from "@/i18n";
  import type { MusicSearchResult, MusicTrack } from "@/protocol/ludra/v1/models_pb";
  import { formatMediaTime, type MediaRoom } from "@/stores/media-room.svelte";

  let { media, current }: { media: MediaRoom; current: MusicTrack | null } = $props();

  let hovered = $state("");

  const history = $derived(media.history);
  const trackId = $derived(current?.itemId ?? "");
  const recent = $derived(history?.mine.filter((item) => item.videoId !== current?.videoId) ?? []);
  const ranked = $derived(!!history && history.top.length + history.mine.length > 0);
  const columns = $derived(
    history
      ? [
          { key: "all", title: t("music.topAll"), empty: t("music.topAllEmpty"), tracks: history.top },
          { key: "mine", title: t("music.topMine"), empty: t("music.topMineEmpty"), tracks: history.mine },
        ]
      : [],
  );

  $effect(() => {
    void trackId;
    untrack(() => void media.loadHistory());
  });
</script>

{#snippet cover(item: MusicSearchResult, size: string)}
  {@const thumb = media.thumbs[item.videoId] ?? ""}
  <span class="group-media-idle__cover group-media-idle__cover--{size}">
    {#if thumb}
      <img src={thumb} alt="" />
    {:else}
      <span class="group-media-idle__cover-icon">
        <CallIcon name={media.kind} />
      </span>
    {/if}
  </span>
{/snippet}

{#if history && media.kind === "music" && (ranked || !current)}
  <div class="group-media-idle__columns">
    {#each columns as column (column.key)}
      <section class="group-media-idle__column">
        <h3 class="group-media-idle__heading">{column.title}</h3>
        {#each column.tracks as item (item.videoId)}
          {@const key = column.key + item.videoId}
          <button
            type="button"
            class="group-media-idle__row group-media-idle__row--song"
            disabled={media.addingId === item.videoId}
            onclick={() => void media.add(item.videoId)}
            onpointerenter={() => (hovered = key)}
            onpointerleave={() => (hovered = "")}
          >
            {@render cover(item, "square")}
            <span class="group-media-idle__text group-media-idle__text--small">
              <span class="group-media-idle__title"><Marquee text={item.title} active={hovered === key} /></span>
              <span class="group-media-idle__author"><Marquee text={item.author} active={hovered === key} /></span>
            </span>
          </button>
        {:else}
          <p class="group-media-idle__none">{column.empty}</p>
        {/each}
      </section>
    {/each}
  </div>
{:else if media.kind === "video" && recent.length > 0}
  <section class="group-media-idle__list">
    <h3 class="group-media-idle__heading">{t("video.recent")}</h3>
    {#each recent as item (item.videoId)}
      <button
        type="button"
        class="group-media-idle__row"
        disabled={media.addingId === item.videoId}
        onclick={() => void media.add(item.videoId)}
        onpointerenter={() => (hovered = item.videoId)}
        onpointerleave={() => (hovered = "")}
      >
        {@render cover(item, "wide")}
        <span class="group-media-idle__text">
          <span class="group-media-idle__title"><Marquee text={item.title} active={hovered === item.videoId} /></span>
          <span class="group-media-idle__author">{item.author}</span>
        </span>
        {#if item.live}
          <LiveMark />
        {:else if item.durationSeconds > 0}
          <span class="group-media-idle__duration">{formatMediaTime(item.durationSeconds)}</span>
        {/if}
      </button>
    {/each}
  </section>
{:else if !current && (history || media.historyFailed)}
  <div class="group-media-idle__empty">
    <p class="group-media-idle__empty-title">{t(`${media.kind}.emptyTitle`)}</p>
    <p class="group-media-idle__empty-desc">{t(`${media.kind}.emptyBody`)}</p>
  </div>
{/if}

<style>
  .group-media-idle__columns {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    align-items: start;
    gap: 6px;
  }

  .group-media-idle__column:first-child {
    padding-left: 4px;
  }

  .group-media-idle__column {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .group-media-idle__list {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .group-media-idle__heading {
    margin: 0 0 4px;
    overflow: hidden;
    font-size: var(--tiny-font-size);
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--subtle-color);
  }

  .group-media-idle__row {
    width: 100%;
    min-width: 0;
    padding: 5px 3px;
    display: flex;
    align-items: center;
    gap: 8px;
    border: 1px solid transparent;
    border-radius: 6px;
    background: transparent;
    text-align: left;
    transition:
      background ease 0.1s,
      border-color ease 0.1s;
  }

  .group-media-idle__row--song {
    height: 34px;
    padding: 0;
    gap: 6px;
  }

  .group-media-idle__row:hover:not(:disabled) {
    background: var(--surface-color);
    border-color: var(--hover-color);
  }

  .group-media-idle__row:disabled {
    opacity: 0.6;
  }

  .group-media-idle__cover {
    flex: none;
    overflow: hidden;
    border-radius: 4px;
    background: var(--dark-background-color);
    display: grid;
    place-items: center;
  }

  .group-media-idle__cover--square {
    width: 30px;
    height: 30px;
  }

  .group-media-idle__cover--wide {
    width: 56px;
    height: 32px;
  }

  .group-media-idle__cover img {
    width: 100%;
    height: 100%;
    display: block;
    object-fit: cover;
  }

  .group-media-idle__cover-icon {
    width: 14px;
    height: 14px;
    color: var(--subtle-color);
  }

  .group-media-idle__text {
    min-width: 0;
    flex: 1;
    display: flex;
    flex-direction: column;
    line-height: 1.35;
  }

  .group-media-idle__title,
  .group-media-idle__author {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .group-media-idle__title {
    font-size: var(--small-font-size);
    font-weight: 600;
    color: var(--muted-color);
  }

  .group-media-idle__author {
    font-size: var(--tiny-font-size);
    color: var(--subtle-color);
  }

  .group-media-idle__text--small .group-media-idle__title {
    font-size: 11px;
  }

  .group-media-idle__text--small .group-media-idle__author {
    font-size: 10px;
  }

  .group-media-idle__duration {
    flex: none;
    font-size: var(--tiny-font-size);
    font-variant-numeric: tabular-nums;
    color: var(--subtle-color);
  }

  .group-media-idle__none {
    margin: 0;
    font-size: var(--tiny-font-size);
    color: var(--subtle-color);
  }

  .group-media-idle__empty {
    flex: 1;
    padding: 12px 8px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    text-align: center;
    gap: 6px;
  }

  .group-media-idle__empty-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 14px;
    font-weight: 600;
    color: var(--muted-color);
  }

  .group-media-idle__empty-desc {
    margin: 0;
    font-size: var(--tiny-font-size);
    color: var(--subtle-color);
    max-width: 260px;
  }
</style>
