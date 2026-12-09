<script lang="ts">
  import { untrack } from "svelte";
  import CallIcon from "@/components/call-icon/call-icon.svelte";
  import { t } from "@/i18n";
  import type { MusicTrack } from "@/protocol/ludra/v1/models_pb";
  import { formatMusicTime, music } from "@/stores/music.svelte";
  import { preferences } from "@/stores/preferences.svelte";

  let { current }: { current: MusicTrack } = $props();

  const listenerCount = $derived(music.room?.listenerCount ?? 0);
  const readyCount = $derived(music.room?.readyCount ?? 0);
  const volume = $derived(preferences.values.musicVolume);
  const muted = $derived(volume === 0);
  const cover = $derived(music.thumbs[current.videoId] ?? "");
  let lastVolume = $state(untrack(() => (preferences.values.musicVolume > 0 ? preferences.values.musicVolume : 50)));

  function setVolume(next: number) {
    if (next > 0) {
      lastVolume = next;
    }
    music.setVolume(next);
  }

  function toggleMute() {
    if (volume > 0) {
      lastVolume = volume;
      music.setVolume(0);
      return;
    }
    music.setVolume(lastVolume > 0 ? lastVolume : 50);
  }
  const statusBadge = $derived.by(() => {
    if (music.buffering) {
      if (listenerCount > 0) {
        return t("music.syncingCount", { ready: readyCount, total: listenerCount });
      }
      return t("music.syncing");
    }
    if (music.paused) {
      return t("music.paused");
    }
    return t("music.synced");
  });
</script>

<section class="group-music-now" aria-label={t("music.nowPlaying")}>
  <div class="group-music-now__head">
    <span class="group-music-now__label">{t("music.nowPlaying")}</span>
    <span class="group-music-now__badge" class:group-music-now__badge--paused={music.paused}>
      {#if music.playing && !music.buffering}
        <span class="group-music-now__eq" aria-hidden="true">
          <i class="group-music-now__eq-bar"></i>
          <i class="group-music-now__eq-bar"></i>
          <i class="group-music-now__eq-bar"></i>
        </span>
      {/if}
      <span>{statusBadge}</span>
    </span>
  </div>

  <div class="group-music-now__top">
    <span class="group-music-now__cover">
      {#if cover}
        <img src={cover} alt="" class="group-music-now__thumb" />
      {:else}
        <span class="group-music-now__cover-icon">
          <CallIcon name="music" />
        </span>
      {/if}
    </span>
    <div class="group-music-now__info">
      <strong class="group-music-now__title" data-tooltip={current.title}>{current.title}</strong>
      {#if current.author}
        <span class="group-music-now__author">{current.author}</span>
      {/if}
      {#if current.addedByName}
        <span class="group-music-now__added">{t("music.addedBy", { name: current.addedByName })}</span>
      {/if}
    </div>
  </div>

  <div class="group-music-now__progress-row">
    <span>{formatMusicTime(music.positionMs / 1000)}</span>
    <div class="group-music-now__progress-track">
      <div class="group-music-now__progress-fill" style:width="{music.progress}%"></div>
    </div>
    {#if music.effectiveDurationSeconds > 0}
      <span>{formatMusicTime(music.effectiveDurationSeconds)}</span>
    {:else if music.isLive}
      <span>{t("music.live")}</span>
    {/if}
  </div>

  <div class="group-music-now__controls">
    <button
      type="button"
      class="group-music-now__ctrl group-music-now__ctrl--primary"
      onclick={() => music.togglePlay()}
    >
      {#if music.playing}
        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <rect x="6" y="4" width="4" height="16" rx="1" />
          <rect x="14" y="4" width="4" height="16" rx="1" />
        </svg>
        <span>{t("music.pause")}</span>
      {:else}
        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M8 5v14l11-7z" />
        </svg>
        <span>{t("music.play")}</span>
      {/if}
    </button>
    <button type="button" class="group-music-now__ctrl" onclick={() => music.skip()}>
      <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M5 4l10 8-10 8V4zm12 0h2v16h-2V4z" />
      </svg>
      <span>{t("music.skip")}</span>
    </button>
  </div>

  {#if !music.listening}
    <button type="button" class="group-music-now__listen-cta" onclick={() => music.setListening(true)}>
      {t("music.listenPrompt")}
    </button>
  {/if}

  <div class="group-music-now__volume">
    <button
      type="button"
      class="group-music-now__volume-btn"
      class:group-music-now__volume-btn--muted={muted}
      aria-label={muted ? t("music.unmuteVolume") : t("music.muteVolume")}
      data-tooltip={muted ? t("music.unmuteVolume") : t("music.muteVolume")}
      aria-pressed={muted}
      onclick={toggleMute}
    >
      <svg
        class="group-music-now__volume-icon"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="M11 5 6 9H2v6h4l5 4V5z" />
        {#if muted}
          <path d="m22 9-6 6M16 9l6 6" />
        {:else}
          <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
          {#if volume > 50}
            <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
          {/if}
        {/if}
      </svg>
    </button>
    <input
      class="group-music-now__slider"
      type="range"
      min="0"
      max="100"
      value={volume}
      aria-label={t("music.volume")}
      style:--fill="{volume}%"
      oninput={(event) => setVolume(Number(event.currentTarget.value))}
    />
    <span class="group-music-now__volume-value">{volume}%</span>
  </div>
</section>

<style>
  .group-music-now {
    padding: 12px;
    border-radius: 8px;
    background: var(--dark-background-color);
    border: 1px solid var(--border-color);
    display: flex;
    flex-direction: column;
    gap: 10px;
    flex: none;
  }

  .group-music-now__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .group-music-now__label {
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--subtle-color);
  }

  .group-music-now__badge {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 10px;
    font-weight: 600;
    letter-spacing: 0.03em;
    color: var(--brand-color);
    background: rgba(199, 125, 255, 0.14);
    border-radius: 4px;
    padding: 2px 6px;
    flex: none;
    white-space: nowrap;
  }

  .group-music-now__eq {
    display: inline-flex;
    align-items: flex-end;
    gap: 1.5px;
    height: 9px;
    flex: none;
  }

  .group-music-now__eq-bar {
    display: block;
    width: 2px;
    height: 3px;
    border-radius: 1px;
    background: var(--brand-color);
  }

  .group-music-now__eq-bar:nth-child(1) {
    animation: group-music-now-eq 0.9s ease-in-out infinite;
  }

  .group-music-now__eq-bar:nth-child(2) {
    animation: group-music-now-eq 0.72s ease-in-out 0.18s infinite;
  }

  .group-music-now__eq-bar:nth-child(3) {
    animation: group-music-now-eq 0.84s ease-in-out 0.34s infinite;
  }

  @keyframes group-music-now-eq {
    0%,
    100% {
      height: 3px;
    }
    50% {
      height: 9px;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .group-music-now__eq-bar {
      animation: none;
      height: 6px;
    }
  }

  .group-music-now__badge--paused {
    color: var(--subtle-color);
    background: var(--surface-color);
  }

  .group-music-now__top {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .group-music-now__cover {
    width: 52px;
    height: 52px;
    border-radius: 6px;
    overflow: hidden;
    flex: none;
    background: rgba(199, 125, 255, 0.14);
    display: grid;
    place-items: center;
  }

  .group-music-now__thumb {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .group-music-now__cover-icon {
    width: 22px;
    height: 22px;
    color: var(--brand-color);
  }

  .group-music-now__info {
    min-width: 0;
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .group-music-now__title {
    font-size: var(--hint-font-size);
    font-weight: 600;
    line-height: 1.25;
    color: var(--muted-color);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .group-music-now__author {
    font-size: var(--tiny-font-size);
    color: var(--subtle-color);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .group-music-now__added {
    font-size: 11px;
    color: var(--subtle-color);
    opacity: 0.78;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .group-music-now__progress-row {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: var(--tiny-font-size);
    color: var(--subtle-color);
    font-variant-numeric: tabular-nums;
  }

  .group-music-now__progress-track {
    flex: 1;
    height: 4px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.1);
    overflow: hidden;
  }

  .group-music-now__progress-fill {
    height: 100%;
    border-radius: 999px;
    background: var(--brand-color);
    transition: width 0.2s linear;
  }

  .group-music-now__controls {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .group-music-now__ctrl {
    flex: 1;
    height: 32px;
    padding: 0 10px;
    border-radius: 6px;
    border: 1px solid var(--border-color);
    background: var(--surface-color);
    color: var(--muted-color);
    font-size: var(--small-font-size);
    font-weight: 600;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    transition: background ease 0.1s;
  }

  .group-music-now__ctrl:hover {
    background: var(--active-color);
  }

  .group-music-now__ctrl svg {
    width: 13px;
    height: 13px;
    display: block;
    flex: none;
  }

  .group-music-now__ctrl--primary {
    border-color: var(--brand-color);
    background: var(--brand-color);
    color: var(--on-brand-color);
  }

  .group-music-now__ctrl--primary:hover {
    background: var(--neon-color);
  }

  .group-music-now__listen-cta {
    padding: 7px 9px;
    border-radius: 6px;
    border: 1px solid rgba(199, 125, 255, 0.35);
    background: rgba(199, 125, 255, 0.12);
    color: var(--brand-color);
    font-size: var(--tiny-font-size);
    font-weight: 600;
    text-align: center;
    line-height: 1.35;
    transition: background ease 0.1s;
  }

  .group-music-now__listen-cta:hover {
    background: rgba(199, 125, 255, 0.22);
  }

  .group-music-now__volume {
    display: flex;
    align-items: center;
    gap: 8px;
    color: var(--subtle-color);
    font-size: var(--tiny-font-size);
    font-variant-numeric: tabular-nums;
  }

  .group-music-now__volume-btn {
    width: 24px;
    height: 24px;
    padding: 5px;
    margin-left: -4px;
    border: 0;
    border-radius: 5px;
    background: transparent;
    color: var(--subtle-color);
    display: grid;
    place-items: center;
    flex: none;
    transition:
      background ease 0.1s,
      color ease 0.1s;
  }

  .group-music-now__volume-btn:hover {
    background: var(--active-color);
    color: var(--muted-color);
  }

  .group-music-now__volume-btn--muted {
    color: var(--muted-color);
  }

  .group-music-now__volume-icon {
    width: 14px;
    height: 14px;
    display: block;
  }

  .group-music-now__slider {
    min-width: 0;
    flex: 1;
    height: 4px;
    appearance: none;
    border-radius: 999px;
    background: linear-gradient(to right, var(--brand-color) var(--fill), rgba(255, 255, 255, 0.14) var(--fill));
    cursor: pointer;
  }

  .group-music-now__slider::-webkit-slider-thumb {
    width: 12px;
    height: 12px;
    appearance: none;
    border-radius: 50%;
    background: var(--muted-color);
  }

  .group-music-now__volume-value {
    width: 28px;
    text-align: right;
    flex: none;
  }
</style>
