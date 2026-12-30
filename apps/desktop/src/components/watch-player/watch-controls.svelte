<script lang="ts">
  import PlayerVolume from "@/components/player-volume/player-volume.svelte";
  import { storyboardFrame } from "@/helpers/storyboard";
  import { t } from "@/i18n";
  import { formatMediaTime } from "@/stores/media-room.svelte";
  import { preferences } from "@/stores/preferences.svelte";
  import { video } from "@/stores/video.svelte";
  import WatchSettings from "./watch-settings.svelte";

  const thumbInset = 6;
  const previewWidth = 112;
  const previewWidthFullscreen = 160;

  let {
    hidden,
    fullscreen,
    onfullscreen,
    holding = $bindable(),
  }: {
    hidden: boolean;
    fullscreen: boolean;
    onfullscreen: () => void;
    holding: boolean;
  } = $props();

  let over = $state(false);
  let menuOpen = $state(false);
  let scrubbing = $state<number | null>(null);
  let hover = $state<{ left: number; width: number; time: number } | null>(null);
  let root = $state<HTMLElement>();

  const duration = $derived(video.effectiveDurationSeconds);
  const position = $derived(scrubbing ?? video.positionMs / 1000);
  const volume = $derived(preferences.values.videoVolume);
  const paused = $derived(!video.playing);
  const tile = $derived(hover ? storyboardFrame(video.storyboard, hover.time, duration) : null);

  $effect(() => {
    holding = over || menuOpen || scrubbing !== null;
  });

  function hoverAt(event: PointerEvent) {
    if (duration <= 0 || !root) {
      return;
    }
    const bar = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const x = event.clientX - bar.left;
    const fraction = Math.min(1, Math.max(0, (x - thumbInset) / (bar.width - 2 * thumbInset)));
    const edge = root.getBoundingClientRect();
    const width = Math.min(fullscreen ? previewWidthFullscreen : previewWidth, edge.width - 12);
    const left = Math.min(Math.max(x - width / 2, edge.left - bar.left + 6), edge.right - bar.left - width - 6);
    hover = { left, width, time: fraction * duration };
  }

  function release(event: Event) {
    scrubbing = null;
    void video.seek(Number((event.currentTarget as HTMLInputElement).value) * 1000);
  }
</script>

<div
  class="watch-controls"
  bind:this={root}
  class:watch-controls--hidden={hidden}
  role="presentation"
  onpointerenter={() => (over = true)}
  onpointerleave={() => (over = false)}
>
  {#if !video.isLive}
    <button
      type="button"
      class="watch-controls__button"
      aria-label={paused ? t("video.play") : t("video.pause")}
      onclick={() => video.togglePlay()}
    >
      <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        {#if paused}
          <path d="M8 6.5v11a1 1 0 0 0 1.5.86l9-5.5a1 1 0 0 0 0-1.72l-9-5.5A1 1 0 0 0 8 6.5z" />
        {:else}
          <rect x="6" y="5" width="4" height="14" rx="1" />
          <rect x="14" y="5" width="4" height="14" rx="1" />
        {/if}
      </svg>
    </button>
  {/if}
  {#if video.isLive}
    <span class="watch-controls__live">
      <span class="watch-controls__dot"></span>
      <span>{t("screen.live")}</span>
    </span>
    <span class="watch-controls__spacer"></span>
  {:else}
    <span class="watch-controls__time">{formatMediaTime(position)} / {formatMediaTime(duration)}</span>
    <div class="watch-controls__seek" role="presentation" onpointermove={hoverAt} onpointerleave={() => (hover = null)}>
      {#if hover}
        <div class="watch-controls__scrub" style:left="{hover.left}px" style:width="{hover.width}px">
          {#if tile}
            {@const height = (tile.height * hover.width) / tile.width}
            <span
              class="watch-controls__preview"
              style:height="{height}px"
              style:background-image="url('{tile.url}')"
              style:background-size="{tile.columns * hover.width}px auto"
              style:background-position="-{tile.column * hover.width}px -{tile.row * height}px"
            ></span>
          {/if}
          <span class="watch-controls__scrub-time">{formatMediaTime(hover.time)}</span>
        </div>
      {/if}
      <input
        class="watch-controls__range watch-controls__range--seek"
        type="range"
        min="0"
        max={duration}
        step="any"
        value={position}
        disabled={duration <= 0}
        style:--fill="{duration ? (position / duration) * 100 : 0}%"
        aria-label={t("video.seek")}
        oninput={(event) => (scrubbing = Number(event.currentTarget.value))}
        onchange={release}
      />
    </div>
  {/if}
  <PlayerVolume
    value={volume}
    label={t("video.volume")}
    toggleLabel={volume === 0 ? t("video.unmute") : t("video.mute")}
    onchange={(value) => video.setVolume(value)}
    ontoggle={() => video.toggleMute()}
  />
  <WatchSettings bind:open={menuOpen} {hidden} />
  <button
    type="button"
    class="watch-controls__button"
    aria-label={fullscreen ? t("chat.exitFullscreen") : t("chat.fullscreen")}
    onclick={onfullscreen}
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
      {#if fullscreen}
        <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />
      {:else}
        <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
      {/if}
    </svg>
  </button>
</div>

<style>
  .watch-controls {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    padding: 18px 10px 8px;
    display: flex;
    align-items: center;
    gap: 8px;
    background: linear-gradient(0deg, rgba(0, 0, 0, 0.75), transparent);
    color: var(--muted-color);
    transition:
      opacity ease 0.2s,
      visibility 0s linear 0s;
  }

  .watch-controls--hidden:not(:has(:global([data-dragging]))) {
    visibility: hidden;
    opacity: 0;
    pointer-events: none;
    transition:
      opacity ease 0.2s,
      visibility 0s linear 0.2s;
  }

  .watch-controls__button {
    width: 32px;
    height: 32px;
    flex: none;
    padding: 0;
    display: grid;
    place-items: center;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--muted-color);
  }

  .watch-controls__button:hover {
    background: rgba(255, 255, 255, 0.12);
  }

  .watch-controls__button svg {
    width: 18px;
  }

  .watch-controls__time {
    flex: none;
    font-size: var(--small-font-size);
    font-variant-numeric: tabular-nums;
  }

  .watch-controls__live {
    height: 32px;
    flex: none;
    padding: 0 8px;
    display: flex;
    align-items: center;
    gap: 6px;
    color: #f0f1f7;
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.04em;
  }

  .watch-controls__dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--error-color);
  }

  .watch-controls__spacer {
    flex: 1;
  }

  .watch-controls__seek {
    position: relative;
    min-width: 0;
    flex-grow: 1;
  }

  .watch-controls__scrub {
    position: absolute;
    bottom: calc(100% + 10px);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    pointer-events: none;
  }

  .watch-controls__preview {
    width: 100%;
    border-radius: 6px;
    outline: 1px solid rgba(255, 255, 255, 0.85);
    outline-offset: -1px;
    background-color: #000000;
    background-repeat: no-repeat;
  }

  .watch-controls__scrub-time {
    padding: 2px 8px;
    border-radius: 10px;
    background: rgba(13, 13, 13, 0.85);
    font-size: var(--small-font-size);
    font-variant-numeric: tabular-nums;
  }

  .watch-controls__range {
    --fill: 0%;
    height: 16px;
    margin: 0;
    appearance: none;
    background: transparent;
    cursor: pointer;
  }

  .watch-controls__range:disabled {
    cursor: default;
  }

  .watch-controls__range--seek {
    width: 100%;
    display: block;
  }

  .watch-controls__range::-webkit-slider-runnable-track {
    height: 4px;
    border-radius: 2px;
    background: linear-gradient(90deg, var(--brand-color) var(--fill), rgba(255, 255, 255, 0.25) var(--fill));
  }

  .watch-controls__range::-webkit-slider-thumb {
    width: 12px;
    height: 12px;
    margin-top: -4px;
    appearance: none;
    border-radius: 50%;
    background: var(--muted-color);
  }

  @container (max-width: 420px) {
    .watch-controls__time {
      display: none;
    }
  }
</style>
