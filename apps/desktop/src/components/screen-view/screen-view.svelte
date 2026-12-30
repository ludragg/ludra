<script lang="ts">
  import Spinner from "@/components/spinner/spinner.svelte";
  import PlayerVolume from "@/components/player-volume/player-volume.svelte";
  import ViewerBadge from "@/components/viewer-badge/viewer-badge.svelte";
  import { followPointerArea } from "@/helpers/pointer-area";
  import { t } from "@/i18n";
  import { preferences } from "@/stores/preferences.svelte";

  const idleAfter = 2500;

  let {
    stream,
    userId,
    name,
    quality,
    viewers,
    onclose,
  }: {
    stream: MediaStream | null;
    userId: string;
    name: string;
    quality: string;
    viewers: string[];
    onclose: () => void;
  } = $props();

  let idle = $state(false);
  let holding = $state(false);
  let idleTimer: number | undefined;
  let unmuted = 100;

  const volume = $derived(preferences.values.streamVolumes[userId] ?? 100);
  const hidden = $derived(idle && !holding && !!stream);
  const label = $derived(quality.replace(/\s+/g, "").replace(/^(\d+)p(\d+)$/, "$1 $2FPS"));

  function wake() {
    idle = false;
    window.clearTimeout(idleTimer);
    idleTimer = window.setTimeout(() => (idle = true), idleAfter);
  }

  function rest() {
    window.clearTimeout(idleTimer);
    idle = true;
    holding = false;
  }

  $effect(() => {
    wake();
    return () => window.clearTimeout(idleTimer);
  });

  function follow(element: HTMLElement) {
    return followPointerArea(element, wake, rest);
  }

  function changeVolume(percent: number) {
    const { [userId]: _previous, ...others } = preferences.values.streamVolumes;
    preferences.set("streamVolumes", { ...others, [userId]: percent });
  }

  function toggleMute() {
    if (volume > 0) {
      unmuted = volume;
      changeVolume(0);
    } else {
      changeVolume(unmuted);
    }
  }

  let frame = $state<HTMLElement>();
  let video = $state<HTMLVideoElement>();
  let fullscreen = $state(false);
  let ratio = $state(16 / 9);
  let framed = $state(false);

  function measure() {
    if (video?.videoWidth && video.videoHeight) {
      ratio = video.videoWidth / video.videoHeight;
      framed = true;
    }
  }

  $effect(() => {
    if (video && video.srcObject !== stream) {
      framed = false;
      video.srcObject = stream;
      video.play().catch(() => undefined);
    }
  });

  function toggleFullscreen() {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => undefined);
    } else {
      frame?.requestFullscreen().catch(() => undefined);
    }
  }
</script>

<svelte:document onfullscreenchange={() => (fullscreen = document.fullscreenElement === frame)} />

<div
  class="screen-view"
  class:screen-view--fullscreen={fullscreen}
  class:screen-view--idle={hidden}
  style:--ratio={Math.max(ratio, 16 / 9)}
  role="presentation"
  bind:this={frame}
  {@attach follow}
>
  <video
    class="screen-view__video"
    bind:this={video}
    autoplay
    muted
    playsinline
    onloadedmetadata={measure}
    onresize={measure}
  >
    <track kind="captions" />
  </video>
  {#if !stream || !framed}
    <span class="screen-view__loading"><Spinner label={t("screen.loading")} /></span>
  {/if}
  <div class="screen-view__labels">
    <span class="screen-view__name">{name}</span>
    <span
      class="screen-view__viewers"
      role="presentation"
      onpointerenter={() => (holding = true)}
      onpointerleave={() => (holding = false)}
    >
      <ViewerBadge names={viewers} />
    </span>
  </div>
  <button
    type="button"
    class="screen-view__close"
    aria-label={t("screen.stopWatching")}
    data-tooltip={t("screen.stopWatching")}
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
  <div
    class="screen-view__controls"
    role="presentation"
    onpointerenter={() => (holding = true)}
    onpointerleave={() => (holding = false)}
  >
    <span class="screen-view__live">
      <span class="screen-view__dot"></span>
      <span>{t("screen.live")}</span>
    </span>
    <span class="screen-view__spacer"></span>
    {#if label}
      <span class="screen-view__quality">{label}</span>
    {/if}
    <PlayerVolume
      value={volume}
      label={t("screen.volume", { name })}
      toggleLabel={volume === 0 ? t("screen.unmute") : t("screen.mute")}
      onchange={changeVolume}
      ontoggle={toggleMute}
    />
    <button
      type="button"
      class="screen-view__button"
      aria-label={fullscreen ? t("screen.exitFullscreen") : t("screen.fullscreen")}
      onclick={toggleFullscreen}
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
</div>

<style>
  .screen-view {
    position: relative;
    width: min(calc(100cqw - 2 * var(--previews-space, 0px)), calc(100cqh * var(--ratio)));
    aspect-ratio: var(--ratio);
    flex: none;
    display: grid;
    place-items: center;
    overflow: hidden;
    border-radius: 10px;
    background: #000000;
    container-type: size;
  }

  .screen-view--fullscreen {
    width: 100vw;
    height: 100vh;
    aspect-ratio: auto;
    border-radius: 0;
  }

  .screen-view--idle {
    cursor: none;
  }

  .screen-view__video {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: contain;
    opacity: 0.999;
  }

  .screen-view__loading {
    position: relative;
    display: flex;
  }

  .screen-view__labels {
    position: absolute;
    left: 10px;
    right: 56px;
    top: 10px;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 6px;
    transition: opacity ease 0.2s;
  }

  .screen-view__name {
    min-width: 0;
    padding: 2px 8px;
    overflow: hidden;
    border-radius: 4px;
    background: rgba(0, 0, 0, 0.55);
    color: var(--muted-color);
    font-size: var(--small-font-size);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .screen-view__viewers {
    flex: none;
    display: flex;
  }

  .screen-view__close {
    position: absolute;
    right: 10px;
    top: 10px;
    width: 34px;
    height: 34px;
    padding: 8px;
    display: grid;
    place-items: center;
    border: 0;
    border-radius: 6px;
    background: rgba(0, 0, 0, 0.55);
    color: var(--muted-color);
    transition:
      background ease 0.1s,
      opacity ease 0.2s;
  }

  .screen-view__close:hover {
    background: rgba(0, 0, 0, 0.75);
  }

  .screen-view__controls {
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
    transition: opacity ease 0.2s;
  }

  .screen-view__live {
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

  .screen-view__dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--error-color);
  }

  .screen-view__spacer {
    flex: 1;
  }

  .screen-view__quality {
    flex: none;
    padding: 3px 8px;
    border-radius: 4px;
    background: rgba(255, 255, 255, 0.14);
    font-size: var(--small-font-size);
    font-variant-numeric: tabular-nums;
  }

  .screen-view__button {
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

  .screen-view__button:hover {
    background: rgba(255, 255, 255, 0.12);
  }

  .screen-view__button svg {
    width: 18px;
  }

  .screen-view--idle .screen-view__labels,
  .screen-view--idle .screen-view__close:not(:focus-visible),
  .screen-view--idle .screen-view__controls:not(:has(:focus-visible)) {
    opacity: 0;
    pointer-events: none;
  }

  @container (max-width: 300px) {
    .screen-view__quality {
      display: none;
    }
  }

  @container (max-width: 220px) {
    .screen-view__viewers,
    .screen-view__live {
      display: none;
    }
  }

  @container (max-width: 175px) {
    .screen-view__labels {
      display: none;
    }
  }

  @container (max-width: 96px) {
    .screen-view__close,
    .screen-view__controls {
      display: none;
    }
  }

  @container (max-height: 110px) {
    .screen-view__labels,
    .screen-view__close,
    .screen-view__controls {
      display: none;
    }
  }
</style>
