<script lang="ts">
  import LiveMark from "@/components/live-mark/live-mark.svelte";
  import CallIcon from "@/components/call-icon/call-icon.svelte";
  import Marquee from "@/components/marquee/marquee.svelte";
  import { t } from "@/i18n";
  import { groupCall } from "@/stores/group-call.svelte";
  import type { MusicTrack } from "@/protocol/ludra/v1/models_pb";
  import type { MediaRoom } from "@/stores/media-room.svelte";
  import GroupMusicVolume from "./group-music-volume.svelte";

  let {
    media,
    track,
    onopen,
    onwatch,
    onjoin,
    progress,
  }: {
    media: MediaRoom;
    track: MusicTrack;
    onopen?: () => void;
    onwatch?: () => void;
    onjoin?: () => void;
    progress?: number;
  } = $props();

  const compact = $derived(!!onjoin || !!onopen);
  const action = $derived(onopen ?? onwatch);

  const cover = $derived(media.thumbs[track.videoId] ?? "");
</script>

<div class="group-media-card" class:group-media-card--compact={compact}>
  <div class="group-media-card__row">
    <svelte:element
      this={action ? "button" : "div"}
      class="group-media-card__main"
      type={action ? "button" : undefined}
      role={action ? "button" : undefined}
      aria-label={onopen ? t(`${media.kind}.open`) : onwatch ? t("video.watch") : undefined}
      onclick={action}
    >
      {#if !compact}
        <span class="group-media-card__cover" class:group-media-card__cover--wide={media.kind === "video"}>
          {#if cover}
            <img src={cover} alt="" class="group-media-card__thumb" />
          {:else}
            <span class="group-media-card__cover-icon">
              <CallIcon name={media.kind} />
            </span>
          {/if}
          {#if onwatch}
            <span class="group-media-card__play">
              <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M8 5v14l11-7z" />
              </svg>
            </span>
          {/if}
        </span>
      {/if}
      <span class="group-media-card__info">
        <strong class="group-media-card__title"><Marquee text={track.title} active /></strong>
        {#if !compact && (track.author || media.isLive)}
          <span class="group-media-card__author">
            {#if media.isLive && media.kind === "video"}
              <LiveMark />
            {/if}
            <span class="group-media-card__channel">{track.author}</span>
          </span>
        {/if}
      </span>
    </svelte:element>
    {#if onjoin}
      <div class="group-media-card__controls">
        <button
          type="button"
          class="group-media-card__ctrl"
          aria-label={t("group.joinCallShort")}
          data-tooltip={t("group.joinCallShort")}
          disabled={groupCall.joining}
          onclick={onjoin}
        >
          <svg viewBox="1 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M8 5v14l11-7z" />
          </svg>
        </button>
      </div>
    {:else}
      <div class="group-media-card__controls">
        {#if media.kind === "music"}
          <GroupMusicVolume />
        {/if}
        {#if media.kind === "music" || !media.isLive}
          <button
            type="button"
            class="group-media-card__ctrl"
            aria-label={media.playing ? t(`${media.kind}.pause`) : t(`${media.kind}.play`)}
            data-tooltip={media.playing ? t(`${media.kind}.pause`) : t(`${media.kind}.play`)}
            onclick={() => media.togglePlay()}
          >
            {#if media.playing}
              <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <rect x="6" y="4" width="4" height="16" rx="1" />
                <rect x="14" y="4" width="4" height="16" rx="1" />
              </svg>
            {:else}
              <svg viewBox="1 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M8 5v14l11-7z" />
              </svg>
            {/if}
          </button>
        {/if}
        <button
          type="button"
          class="group-media-card__ctrl"
          aria-label={t(`${media.kind}.skip`)}
          data-tooltip={t(`${media.kind}.skip`)}
          onclick={() => media.skip()}
        >
          <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M5 4l10 8-10 8V4zm12 0h2v16h-2V4z" />
          </svg>
        </button>
      </div>
    {/if}
  </div>
  <div class="group-media-card__progress">
    <div class="group-media-card__progress-fill" style:width="{progress ?? media.progress}%"></div>
  </div>
</div>

<style>
  .group-media-card {
    overflow: hidden;
    border-radius: 8px;
    background: #1a1a1a;
  }

  .group-media-card__row {
    padding: 8px;
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .group-media-card--compact {
    border-radius: 6px;
  }

  .group-media-card--compact .group-media-card__row {
    padding: 3px 3px 3px 10px;
  }

  .group-media-card--compact .group-media-card__main {
    min-height: 24px;
  }

  .group-media-card__main {
    min-width: 0;
    flex: 1;
    padding: 0;
    display: flex;
    align-items: center;
    gap: 8px;
    border: 0;
    background: transparent;
    text-align: left;
  }

  .group-media-card__cover {
    width: 40px;
    height: 40px;
    border-radius: 6px;
    overflow: hidden;
    position: relative;
    flex: none;
    background: var(--active-color);
    display: grid;
    place-items: center;
  }

  .group-media-card__thumb {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .group-media-card__play {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    background: rgba(0, 0, 0, 0.55);
    color: #ffffff;
    opacity: 0;
    transition: opacity ease 0.1s;
  }

  .group-media-card__play svg {
    width: 14px;
    height: 14px;
  }

  .group-media-card__main:hover .group-media-card__play,
  .group-media-card__main:focus-visible .group-media-card__play {
    opacity: 1;
  }

  .group-media-card__cover-icon {
    width: 18px;
    height: 18px;
    color: var(--muted-color);
  }

  .group-media-card__info {
    min-width: 0;
    flex: 1;
    display: flex;
    flex-direction: column;
  }

  .group-media-card__title {
    font-size: var(--hint-font-size);
    font-weight: 600;
    color: var(--muted-color);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .group-media-card__author {
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 4px;
    font-size: var(--tiny-font-size);
    color: var(--subtle-color);
  }

  .group-media-card__channel {
    min-width: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .group-media-card__cover--wide {
    width: 56px;
    height: 32px;
  }

  .group-media-card__controls {
    display: flex;
    align-items: center;
    flex: none;
  }

  .group-media-card__ctrl,
  .group-media-card__controls :global(.group-music-volume__button) {
    width: 26px;
    height: 26px;
    padding: 5.5px;
    flex: none;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--muted-color);
    display: grid;
    place-items: center;
  }

  .group-media-card--compact .group-media-card__ctrl,
  .group-media-card--compact .group-media-card__controls :global(.group-music-volume__button) {
    width: 24px;
    height: 24px;
    padding: 5.5px;
    color: var(--subtle-color);
  }

  .group-media-card--compact .group-media-card__ctrl:hover,
  .group-media-card--compact .group-media-card__controls :global(.group-music-volume__button:hover) {
    color: var(--muted-color);
  }

  .group-media-card__ctrl:hover,
  .group-media-card__controls :global(.group-music-volume__button:hover) {
    background: var(--active-color);
  }

  .group-media-card__ctrl svg {
    width: 100%;
    height: 100%;
    display: block;
  }

  .group-media-card__progress {
    height: 2px;
    background: rgba(255, 255, 255, 0.12);
  }

  .group-media-card__progress-fill {
    height: 100%;
    background: var(--muted-color);
    transition: width 0.2s linear;
  }
</style>
