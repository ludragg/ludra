<script lang="ts">
  import { untrack } from "svelte";
  import CallIcon from "@/components/call-icon/call-icon.svelte";
  import Spinner from "@/components/spinner/spinner.svelte";
  import ViewerBadge from "@/components/viewer-badge/viewer-badge.svelte";
  import { followPointerArea } from "@/helpers/pointer-area";
  import { stageTransition } from "@/helpers/transition";
  import { t } from "@/i18n";
  import { MusicAction } from "@/protocol/ludra/v1/models_pb";
  import GroupMediaPopup from "@/pages/group/group-media-popup.svelte";
  import { chat } from "@/stores/chat.svelte";
  import { formatMediaTime } from "@/stores/media-room.svelte";
  import { video } from "@/stores/video.svelte";
  import WatchControls from "./watch-controls.svelte";

  const hideAfter = 2500;

  let box = $state<HTMLElement>();
  let browseButton = $state<HTMLButtonElement | null>(null);
  let dismissing = false;
  let idle = $state(false);
  let holding = $state(false);
  let peeking = $state(false);
  let fullscreen = $state(false);
  let timer: number | undefined;

  const current = $derived(video.room?.current ?? null);
  const browsing = $derived(video.popupOpen && browseButton !== null && video.popupAnchor === browseButton);
  const hidden = $derived(idle && !holding && !peeking && !browsing && video.playing);
  const viewers = $derived((video.room?.listenerIds ?? []).map((id) => chat.nameOf(id)));

  function wake() {
    idle = false;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => (idle = true), hideAfter);
  }

  function rest() {
    window.clearTimeout(timer);
    idle = true;
  }

  $effect(() => {
    wake();
    return () => window.clearTimeout(timer);
  });

  $effect(() => (video.area ? followPointerArea(video.area, wake, rest) : undefined));

  function mount(host: HTMLElement) {
    return untrack(() => video.mount(host));
  }

  function anchorPopup(button: HTMLElement) {
    return () => {
      if (untrack(() => video.popupAnchor) === button) {
        video.closePopup();
      }
    };
  }

  function toggleFullscreen() {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => undefined);
    } else {
      box?.requestFullscreen().catch(() => undefined);
    }
  }
</script>

<svelte:window onpointerdowncapture={() => (dismissing = video.popupOpen)} />
<svelte:document onfullscreenchange={() => (fullscreen = document.fullscreenElement === box)} />

{#snippet popup()}
  {#if browsing && browseButton}
    <GroupMediaPopup media={video} anchor={browseButton} onclose={() => video.closePopup()} />
  {/if}
{/snippet}

<div
  class="watch-player"
  class:watch-player--idle={hidden}
  class:watch-player--staged={!!video.area}
  class:watch-player--pending={!video.shown}
  role="presentation"
  onpointermove={wake}
  onpointerdown={wake}
  onpointerleave={rest}
  bind:this={box}
>
  <div class="watch-player__host" {@attach mount}></div>
  <div
    class="watch-player__surface"
    role="presentation"
    onclick={() => {
      if (!dismissing) {
        video.togglePlay();
      }
    }}
  ></div>
  {#if !video.feedback && (video.buffering || (video.playing && !video.rolling))}
    <span class="watch-player__loading"><Spinner label={t("video.loading")} /></span>
  {/if}
  {#key video.feedback}
    {#if video.feedback}
      {@const { name, action, seconds } = video.feedback}
      <div class="watch-player__flash" aria-hidden="true" onanimationend={() => (video.feedback = null)}>
        {#if action !== MusicAction.SEEK}
          <span class="watch-player__flash-icon">
            <svg viewBox="0 0 24 24" fill="currentColor">
              {#if action === MusicAction.PAUSE}
                <rect x="6" y="4" width="4" height="16" rx="1" />
                <rect x="14" y="4" width="4" height="16" rx="1" />
              {:else}
                <path d="M8 5v14l11-7z" />
              {/if}
            </svg>
          </span>
        {/if}
        <span class="watch-player__flash-name">
          {action === MusicAction.SEEK ? `${formatMediaTime(seconds)} ${name}` : name}
        </span>
      </div>
    {/if}
  {/key}
  {#if !video.closing}
    <div class="watch-player__labels">
      {#if current}
        {#if current.author}
          <span class="watch-player__label watch-player__label--channel">{current.author}</span>
        {/if}
        <span class="watch-player__label">{current.title}</span>
        <span
          class="watch-player__viewers"
          role="presentation"
          onpointerenter={() => (peeking = true)}
          onpointerleave={() => (peeking = false)}
        >
          <ViewerBadge names={viewers} />
        </span>
      {/if}
    </div>
    <button
      bind:this={browseButton}
      {@attach anchorPopup}
      type="button"
      class="watch-player__corner watch-player__corner--browse"
      class:watch-player__corner--open={browsing}
      aria-label={t("video.open")}
      data-tooltip={t("video.open")}
      aria-pressed={browsing}
      onclick={() => browseButton && video.togglePopup(browseButton)}
    >
      <CallIcon name="video" />
    </button>
    <button
      type="button"
      class="watch-player__corner"
      aria-label={t("video.stopWatching")}
      data-tooltip={t("video.stopWatching")}
      onclick={() => stageTransition(() => video.unwatch())}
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
    <WatchControls {hidden} {fullscreen} onfullscreen={toggleFullscreen} bind:holding />
  {/if}
  {#if fullscreen}
    {@render popup()}
  {/if}
</div>

{#if !fullscreen}
  {@render popup()}
{/if}

<style>
  .watch-player {
    position: fixed;
    z-index: 1;
    position-anchor: --watch-stage;
    position-visibility: always;
    left: anchor(left, -200vw);
    top: anchor(top, 0px);
    width: anchor-size(width, 480px);
    height: anchor-size(height, 270px);
    overflow: hidden;
    border-radius: 10px;
    background: #000000;
    container-type: size;
  }

  .watch-player--pending {
    left: 0;
    top: 0;
    opacity: 0;
    pointer-events: none;
  }

  .watch-player:fullscreen {
    border-radius: 0;
  }

  .watch-player--idle {
    cursor: none;
  }

  .watch-player__host,
  .watch-player__surface {
    position: absolute;
    inset: 0;
  }

  .watch-player__loading {
    position: absolute;
    left: 50%;
    top: 50%;
    translate: -50% -50%;
    display: flex;
    pointer-events: none;
  }

  .watch-player__labels {
    position: absolute;
    left: 10px;
    right: 96px;
    top: 10px;
    display: flex;
    align-items: center;
    gap: 6px;
    pointer-events: none;
    transition: opacity ease 0.2s;
  }

  .watch-player__label {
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

  .watch-player__label--channel {
    max-width: 40%;
    flex: none;
  }

  .watch-player__viewers {
    flex: none;
    display: flex;
    pointer-events: auto;
  }

  .watch-player--idle .watch-player__viewers {
    pointer-events: none;
  }

  .watch-player__flash {
    position: absolute;
    left: 50%;
    top: 50%;
    width: max-content;
    translate: -50% -50%;
    display: flex;
    color: #ffffff;
    pointer-events: none;
    animation: watch-player-flash 1s ease-out forwards;
  }

  .watch-player__flash-icon {
    width: min(64px, 40cqh);
    aspect-ratio: 1;
    display: grid;
    place-items: center;
    border-radius: 50%;
    background: rgba(0, 0, 0, 0.6);
  }

  .watch-player__flash-icon svg {
    width: 44%;
    height: 44%;
  }

  .watch-player__flash-name {
    max-width: 80cqw;
    padding: 5px 12px;
    overflow: hidden;
    border-radius: 999px;
    background: rgba(0, 0, 0, 0.6);
    font-size: var(--small-font-size);
    font-weight: 700;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .watch-player__flash-icon + .watch-player__flash-name {
    position: absolute;
    left: calc(100% + 8px);
    top: 50%;
    max-width: calc(50cqw - 48px);
    translate: 0 -50%;
  }

  @keyframes watch-player-flash {
    from {
      opacity: 1;
      scale: 0.85;
    }
    15% {
      scale: 1;
    }
    65% {
      opacity: 1;
      scale: 1;
    }
    to {
      opacity: 0;
      scale: 1.1;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .watch-player__flash {
      animation-name: watch-player-flash-still;
    }
  }

  @keyframes watch-player-flash-still {
    65% {
      opacity: 1;
    }
    to {
      opacity: 0;
    }
  }

  .watch-player__corner {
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

  .watch-player__corner--browse {
    right: 50px;
  }

  .watch-player__corner:hover,
  .watch-player__corner--open {
    background: rgba(0, 0, 0, 0.75);
  }

  .watch-player--idle .watch-player__labels,
  .watch-player--idle .watch-player__corner:not(:focus-visible) {
    opacity: 0;
    pointer-events: none;
  }

  @container (max-height: 110px) {
    .watch-player__labels {
      display: none;
    }
  }
</style>
