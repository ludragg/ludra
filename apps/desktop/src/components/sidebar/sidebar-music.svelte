<script lang="ts">
  import CallIcon from "@/components/call-icon/call-icon.svelte";
  import { t } from "@/i18n";
  import { music } from "@/stores/music.svelte";

  let { onopen }: { onopen: () => void } = $props();

  const uid = $props.id();

  let viewportEl = $state<HTMLElement>();
  let measureEl = $state<HTMLElement>();
  let overflows = $state(false);
  let marqueeDurationSec = $state(10);

  const track = $derived(music.room?.current ?? null);
  const thumb = $derived(track ? (music.thumbs[track.videoId] ?? "") : "");
  const spinning = $derived(music.listening && music.playing);
  const tooltip = $derived(track ? (track.author ? `${track.title} — ${track.author}` : track.title) : "");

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
    void track?.title;
    void track?.itemId;
    measureMarquee();
    if (typeof ResizeObserver === "undefined" || !viewportEl) {
      return;
    }
    const ro = new ResizeObserver(() => measureMarquee());
    ro.observe(viewportEl);
    return () => ro.disconnect();
  });
</script>

{#if track}
  <button
    type="button"
    class="sidebar-music"
    class:sidebar-music--listening={music.listening}
    aria-label={t("music.dockLabel", { title: track.title })}
    data-tooltip={tooltip}
    onclick={onopen}
  >
    <span class="sidebar-music__vinyl" class:sidebar-music__vinyl--playing={spinning} aria-hidden="true">
      <span class="sidebar-music__vinyl-rotor">
        <svg class="sidebar-music__vinyl-svg" viewBox="0 0 120 120" fill="none">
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

        <span class="sidebar-music__vinyl-label">
          {#if thumb}
            <img src={thumb} alt="" class="sidebar-music__cover" />
          {:else}
            <span class="sidebar-music__fallback">
              <CallIcon name="music" />
            </span>
          {/if}
        </span>
      </span>

      <svg class="sidebar-music__vinyl-gloss" viewBox="0 0 120 120" fill="none">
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

    <span class="sidebar-music__viewport" class:sidebar-music__viewport--scrolling={overflows} bind:this={viewportEl}>
      <span class="sidebar-music__measure" bind:this={measureEl} aria-hidden="true">{track.title}</span>

      {#if overflows}
        <span class="sidebar-music__track" style:--marquee-duration={`${marqueeDurationSec}s`}>
          <span class="sidebar-music__title">{track.title}</span>
          <span class="sidebar-music__title" aria-hidden="true">{track.title}</span>
        </span>
      {:else}
        <span class="sidebar-music__title sidebar-music__title--static">{track.title}</span>
      {/if}
    </span>
  </button>
{/if}

<style>
  .sidebar-music {
    width: 100%;
    height: 56px;
    padding: 6px 8px;
    border: 1px solid transparent;
    border-radius: 4px;
    background: var(--surface-color);
    color: var(--subtle-color);
    display: flex;
    align-items: center;
    gap: 10px;
    text-align: left;
    transition:
      background 0.12s ease,
      border-color 0.12s ease;
  }

  .sidebar-music--listening {
    color: var(--muted-color);
    border-color: rgba(199, 125, 255, 0.24);
  }

  .sidebar-music:hover {
    background: var(--active-color);
    border-color: rgba(199, 125, 255, 0.35);
  }

  .sidebar-music__vinyl {
    position: relative;
    width: 44px;
    height: 44px;
    flex: none;
    border-radius: 50%;
    display: grid;
    place-items: center;
    filter: drop-shadow(0 2px 4px rgba(0, 0, 0, 0.6));
  }

  .sidebar-music__vinyl-rotor {
    position: relative;
    width: 100%;
    height: 100%;
    border-radius: 50%;
    display: grid;
    place-items: center;
    animation: sidebar-music-vinyl-spin 7.5s linear infinite;
    animation-play-state: paused;
    transform-origin: center;
    backface-visibility: hidden;
  }

  .sidebar-music__vinyl--playing .sidebar-music__vinyl-rotor {
    animation-play-state: running;
  }

  .sidebar-music__vinyl-svg,
  .sidebar-music__vinyl-gloss {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    display: block;
    pointer-events: none;
  }

  .sidebar-music__vinyl-gloss {
    z-index: 2;
  }

  .sidebar-music__vinyl-label {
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

  .sidebar-music__cover {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .sidebar-music__fallback {
    width: 14px;
    height: 14px;
    color: var(--brand-color);
    display: grid;
    place-items: center;
  }

  @keyframes sidebar-music-vinyl-spin {
    from {
      transform: rotate(0deg);
    }
    to {
      transform: rotate(360deg);
    }
  }

  .sidebar-music__viewport {
    position: relative;
    min-width: 0;
    flex: 1;
    height: 22px;
    overflow: hidden;
    contain: layout style;
    display: flex;
    align-items: center;
  }

  .sidebar-music__viewport--scrolling {
    mask-image: linear-gradient(90deg, transparent 0, #000 10px, #000 calc(100% - 10px), transparent 100%);
    -webkit-mask-image: linear-gradient(90deg, transparent 0, #000 10px, #000 calc(100% - 10px), transparent 100%);
  }

  .sidebar-music__measure {
    position: absolute;
    visibility: hidden;
    pointer-events: none;
    white-space: nowrap;
    font-size: var(--hint-font-size);
    font-weight: 600;
    line-height: 1.3;
  }

  .sidebar-music__track {
    display: inline-flex;
    align-items: center;
    width: max-content;
    will-change: transform;
    animation: sidebar-music-marquee var(--marquee-duration, 10s) linear infinite;
  }

  .sidebar-music:hover .sidebar-music__track {
    animation-play-state: paused;
  }

  .sidebar-music__title {
    flex: none;
    white-space: nowrap;
    padding-right: 32px;
    font-size: var(--hint-font-size);
    font-weight: 600;
    line-height: 1.3;
    color: inherit;
  }

  .sidebar-music__title--static {
    padding-right: 0;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  @keyframes sidebar-music-marquee {
    0% {
      transform: translateX(0);
    }
    100% {
      transform: translateX(-50%);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .sidebar-music__vinyl-rotor,
    .sidebar-music__track {
      animation: none;
    }

    .sidebar-music__viewport--scrolling {
      mask-image: none;
      -webkit-mask-image: none;
    }
  }
</style>
