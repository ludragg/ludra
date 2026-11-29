<script lang="ts">
  import TrackCover from "@/components/ludra-music/track-cover.svelte";
  import type { TrackRef } from "@/services/ludra-music";

  let {
    track,
    playing = false,
    loading = false,
    onOpenPopover,
  }: {
    track: TrackRef;
    playing?: boolean;
    loading?: boolean;
    onOpenPopover: () => void;
  } = $props();

  const uid = $props.id();

  let viewportEl = $state<HTMLElement>();
  let measureEl = $state<HTMLElement>();
  let overflows = $state(false);
  let marqueeDurationSec = $state(10);

  function measureMarquee() {
    if (!viewportEl || !measureEl) {
      overflows = false;
      return;
    }
    const viewW = viewportEl.clientWidth;
    const textW = measureEl.scrollWidth;
    const shouldScroll = viewW > 0 && textW > viewW + 2;
    overflows = shouldScroll;
    if (shouldScroll) {
      marqueeDurationSec = Math.max(8, Math.round((textW + 32) / 28));
    }
  }

  $effect(() => {
    void track.title;
    void track.queueItemId;
    measureMarquee();
    if (typeof ResizeObserver === "undefined" || !viewportEl) return;
    const ro = new ResizeObserver(() => measureMarquee());
    ro.observe(viewportEl);
    return () => ro.disconnect();
  });
</script>

{#if loading}
  <div class="ltdock ltdock--skeleton" data-testid="music-room-player" aria-busy="true" aria-label="Carregando música">
    <span class="ltdock__skel-cover" aria-hidden="true"></span>
    <span class="ltdock__skel-line" aria-hidden="true"></span>
  </div>
{:else}
  <button
    type="button"
    class="ltdock"
    data-testid="music-room-player"
    aria-label={`Tocando agora: ${track.title}. Clique para abrir controles e fila.`}
    title={`${track.title}${track.artist ? ` — ${track.artist}` : ""}`}
    onclick={onOpenPopover}
  >
    <span
      class="ltdock__vinyl"
      class:ltdock__vinyl--playing={playing}
      data-testid="ltdock-vinyl"
      data-spinning={playing ? "true" : "false"}
      aria-hidden="true"
    >
      <span class="ltdock__vinyl-rotor">
        <svg class="ltdock__vinyl-svg" viewBox="0 0 120 120" fill="none">
          <defs>
            <radialGradient id={`${uid}-base`} cx="50%" cy="50%" r="50%">
              <stop offset="0%" stop-color="#141418" />
              <stop offset="56%" stop-color="#0b0b0e" />
              <stop offset="72%" stop-color="#15151b" />
              <stop offset="86%" stop-color="#0a0a0d" />
              <stop offset="96%" stop-color="#181820" />
              <stop offset="100%" stop-color="#070709" />
            </radialGradient>
            <linearGradient id={`${uid}-glint`} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stop-color="#ffffff" stop-opacity="0.1" />
              <stop offset="50%" stop-color="#ffffff" stop-opacity="0" />
              <stop offset="100%" stop-color="#ffffff" stop-opacity="0.08" />
            </linearGradient>
          </defs>
          <circle cx="60" cy="60" r="59" fill={`url(#${uid}-base)`} />

          <circle cx="60" cy="60" r="56.4" stroke="rgba(255,255,255,0.14)" stroke-width="0.75" />
          <circle cx="60" cy="60" r="53.6" stroke="rgba(255,255,255,0.08)" stroke-width="0.7" />
          <circle cx="60" cy="60" r="50.6" stroke="rgba(0,0,0,0.72)" stroke-width="1" />
          <circle cx="60" cy="60" r="47.8" stroke="rgba(255,255,255,0.11)" stroke-width="0.7" />
          <circle cx="60" cy="60" r="44.8" stroke="rgba(255,255,255,0.06)" stroke-width="0.65" />
          <circle cx="60" cy="60" r="42" stroke="rgba(255,255,255,0.12)" stroke-width="0.75" />

          <circle cx="60" cy="60" r="49" stroke={`url(#${uid}-glint)`} stroke-width="13" />

          <circle cx="60" cy="60" r="39.2" stroke="rgba(0,0,0,0.88)" stroke-width="2" />
        </svg>

        <span class="ltdock__vinyl-label">
          <TrackCover trackRef={track} size={28} rounded={14} decorative />
        </span>
      </span>

      <svg class="ltdock__vinyl-gloss" viewBox="0 0 120 120" fill="none">
        <defs>
          <mask id={`${uid}-ring-mask`}>
            <circle cx="60" cy="60" r="58.6" fill="#ffffff" />
            <circle cx="60" cy="60" r="38" fill="#000000" />
          </mask>
          <filter id={`${uid}-soft`} x="-25%" y="-25%" width="150%" height="150%">
            <feGaussianBlur stdDeviation="5.5" />
          </filter>
          <linearGradient id={`${uid}-sheen`} x1="12%" y1="8%" x2="88%" y2="92%">
            <stop offset="0%" stop-color="#ffffff" stop-opacity="0.45" />
            <stop offset="50%" stop-color="#c77dff" stop-opacity="0.08" />
            <stop offset="100%" stop-color="#ffffff" stop-opacity="0.34" />
          </linearGradient>
          <linearGradient id={`${uid}-bevel`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#ffffff" stop-opacity="0.32" />
            <stop offset="48%" stop-color="#ffffff" stop-opacity="0.05" />
            <stop offset="100%" stop-color="#000000" stop-opacity="0.5" />
          </linearGradient>
        </defs>

        <g mask={`url(#${uid}-ring-mask)`}>
          <g filter={`url(#${uid}-soft)`}>
            <path d="M60 60 L20 2 L52 -2 L60 60 Z" fill={`url(#${uid}-sheen)`} opacity="0.78" />
            <path d="M60 60 L100 118 L68 122 L60 60 Z" fill={`url(#${uid}-sheen)`} opacity="0.68" />
          </g>
        </g>

        <circle cx="60" cy="60" r="58.5" stroke={`url(#${uid}-bevel)`} stroke-width="1.5" />

        <circle cx="60" cy="60" r="37.8" stroke="rgba(255,255,255,0.18)" stroke-width="0.9" />

        <circle cx="60" cy="60" r="8" fill="#0b0b0e" stroke="rgba(0,0,0,0.85)" stroke-width="1.2" />
        <circle cx="60" cy="60" r="6.1" fill="#17171c" stroke="rgba(255,255,255,0.34)" stroke-width="1.1" />
        <circle cx="60" cy="60" r="3.1" fill="#08080a" />
      </svg>
    </span>

    <span
      class="ltdock__viewport"
      class:ltdock__viewport--scrolling={overflows}
      bind:this={viewportEl}
      data-testid="ltdock-marquee-viewport"
    >
      <span class="ltdock__measure" bind:this={measureEl} aria-hidden="true">{track.title}</span>

      {#if overflows}
        <span
          class="ltdock__track"
          style:--marquee-duration={`${marqueeDurationSec}s`}
          data-testid="ltdock-marquee-track"
        >
          <span class="ltdock__title" data-testid="ltdock-title">{track.title}</span>
          <span class="ltdock__title" aria-hidden="true">{track.title}</span>
        </span>
      {:else}
        <span class="ltdock__title ltdock__title--static" data-testid="ltdock-title">{track.title}</span>
      {/if}
    </span>
  </button>
{/if}

<style>
  .ltdock {
    width: 100%;
    height: 56px;
    padding: 6px 8px;
    border: 1px solid transparent;
    border-radius: 4px;
    background: var(--surface-color, rgba(255, 255, 255, 0.04));
    color: var(--muted-color, #f0f1f7);
    display: flex;
    align-items: center;
    gap: 10px;
    text-align: left;
    cursor: pointer;
    box-sizing: border-box;
    transition:
      background 0.12s ease,
      border-color 0.12s ease;
  }

  .ltdock:hover {
    background: var(--active-color, rgba(255, 255, 255, 0.1));
    border-color: rgba(199, 125, 255, 0.3);
  }

  .ltdock:focus-visible {
    outline: 1px solid var(--brand-color, #c77dff);
    outline-offset: 2px;
  }

  .ltdock__vinyl {
    position: relative;
    width: 44px;
    height: 44px;
    flex: none;
    border-radius: 50%;
    display: grid;
    place-items: center;
    filter: drop-shadow(0 2px 4px rgba(0, 0, 0, 0.6));
  }

  .ltdock__vinyl-rotor {
    position: relative;
    width: 100%;
    height: 100%;
    border-radius: 50%;
    display: grid;
    place-items: center;
    animation: ltdock-vinyl-spin 7.5s linear infinite;
    animation-play-state: paused;
    transform-origin: center;
    backface-visibility: hidden;
  }

  .ltdock__vinyl--playing .ltdock__vinyl-rotor {
    animation-play-state: running;
  }

  .ltdock__vinyl-svg,
  .ltdock__vinyl-gloss {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    display: block;
    pointer-events: none;
  }

  .ltdock__vinyl-gloss {
    z-index: 2;
  }

  .ltdock__vinyl-label {
    position: relative;
    z-index: 1;
    width: 28px;
    height: 28px;
    border-radius: 50%;
    overflow: hidden;
    display: grid;
    place-items: center;
    background: #101014;
  }

  @keyframes ltdock-vinyl-spin {
    from {
      transform: rotate(0deg);
    }
    to {
      transform: rotate(360deg);
    }
  }

  .ltdock__viewport {
    position: relative;
    min-width: 0;
    flex: 1;
    height: 22px;
    overflow: hidden;
    contain: layout style;
    display: flex;
    align-items: center;
  }

  .ltdock__viewport--scrolling {
    mask-image: linear-gradient(90deg, transparent 0, #000 10px, #000 calc(100% - 10px), transparent 100%);
    -webkit-mask-image: linear-gradient(90deg, transparent 0, #000 10px, #000 calc(100% - 10px), transparent 100%);
  }

  .ltdock__measure {
    position: absolute;
    visibility: hidden;
    pointer-events: none;
    white-space: nowrap;
    font-size: 13.5px;
    font-weight: 600;
    line-height: 1.3;
  }

  .ltdock__track {
    display: inline-flex;
    align-items: center;
    width: max-content;
    will-change: transform;
    animation: ltdock-marquee var(--marquee-duration, 10s) linear infinite;
  }

  .ltdock:hover .ltdock__track {
    animation-play-state: paused;
  }

  .ltdock__title {
    flex: none;
    white-space: nowrap;
    padding-right: 32px;
    font-size: 13.5px;
    font-weight: 600;
    line-height: 1.3;
    color: var(--muted-color, #f0f1f7);
  }

  .ltdock__title--static {
    padding-right: 0;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  @keyframes ltdock-marquee {
    0% {
      transform: translateX(0);
    }
    100% {
      transform: translateX(-50%);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .ltdock__vinyl-rotor,
    .ltdock__track {
      animation: none;
    }

    .ltdock__viewport--scrolling {
      mask-image: none;
      -webkit-mask-image: none;
    }
  }

  .ltdock--skeleton {
    cursor: default;
    pointer-events: none;
  }

  .ltdock__skel-cover {
    width: 44px;
    height: 44px;
    border-radius: 50%;
    background: rgba(255, 255, 255, 0.08);
    flex: none;
  }

  .ltdock__skel-line {
    display: block;
    flex: 1;
    height: 12px;
    border-radius: 4px;
    background: rgba(255, 255, 255, 0.08);
  }
</style>
