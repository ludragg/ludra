<script lang="ts">
  import CallIcon from "@/components/call-icon/call-icon.svelte";
  import { t } from "@/i18n";
  import { formatMusicTime, music } from "@/stores/music.svelte";

  let { onopen }: { onopen: () => void } = $props();

  const uid = $props.id();

  let wrapEl = $state<HTMLElement>();
  let viewportEl = $state<HTMLElement>();
  let measureEl = $state<HTMLElement>();
  let open = $state(false);
  let overflows = $state(false);
  let marqueeDurationSec = $state(10);

  const track = $derived(music.room?.current ?? null);
  const thumb = $derived(track ? (music.thumbs[track.videoId] ?? "") : "");
  const spinning = $derived(music.listening && music.playing);
  const tooltip = $derived(track ? (track.author ? `${track.title} — ${track.author}` : track.title) : "");
  const remainingSec = $derived.by(() => {
    if (!track || music.effectiveDurationSeconds <= 0) {
      return 0;
    }
    return Math.max(0, music.effectiveDurationSeconds - Math.floor(music.positionMs / 1000));
  });
  const rightTime = $derived.by(() => {
    if (!track) {
      return "";
    }
    if (music.buffering) {
      return t("music.syncing");
    }
    return music.effectiveDurationSeconds > 0
      ? `-${formatMusicTime(remainingSec)}`
      : music.isLive
        ? t("music.live")
        : "";
  });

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

  $effect(() => {
    if (!track || music.popupOpen) {
      open = false;
    }
  });

  function onPlayToggle() {
    if (!music.listening) {
      void music.setListening(true);
      return;
    }
    void music.togglePlay();
  }

  function openQueue() {
    open = false;
    onopen();
  }

  function onpointerdown(event: PointerEvent) {
    if (open && !wrapEl?.contains(event.target as Node)) {
      open = false;
    }
  }

  function onkeydown(event: KeyboardEvent) {
    if (open && event.key === "Escape") {
      open = false;
    }
  }
</script>

<svelte:window {onpointerdown} {onkeydown} />

{#if track}
  <div class="sidebar-music-wrap" bind:this={wrapEl}>
    {#if open}
      <div class="sidebar-music__player" role="dialog" aria-label={track.title}>
        <div class="sidebar-music__phead">
          <span class="sidebar-music__pcover">
            {#if thumb}
              <img src={thumb} alt="" class="sidebar-music__cover" />
            {:else}
              <span class="sidebar-music__fallback">
                <CallIcon name="music" />
              </span>
            {/if}
          </span>
          <div class="sidebar-music__pmeta">
            <strong class="sidebar-music__ptitle" data-tooltip={track.title}>{track.title}</strong>
            {#if track.author}
              <span class="sidebar-music__partist" data-tooltip={track.author}>{track.author}</span>
            {/if}
          </div>
          <button
            type="button"
            class="sidebar-music__pplay"
            aria-label={spinning ? t("music.pause") : t("music.play")}
            data-tooltip={spinning ? t("music.pause") : t("music.play")}
            onclick={onPlayToggle}
          >
            {#if spinning}
              <svg viewBox="0 0 24 24" fill="currentColor" width="15" height="15" aria-hidden="true">
                <rect x="6" y="4" width="4" height="16" rx="1" />
                <rect x="14" y="4" width="4" height="16" rx="1" />
              </svg>
            {:else}
              <svg viewBox="0 0 24 24" fill="currentColor" width="15" height="15" aria-hidden="true">
                <polygon points="7 4 20 12 7 20 7 4" />
              </svg>
            {/if}
          </button>
        </div>

        <div class="sidebar-music__progress-wrap">
          <div class="sidebar-music__progress-track" aria-hidden="true">
            <div class="sidebar-music__progress-fill" style:width="{music.progress}%"></div>
          </div>
          <div class="sidebar-music__times">
            <span>{formatMusicTime(music.positionMs / 1000)}</span>
            <span>{rightTime}</span>
          </div>
        </div>

        <div class="sidebar-music__pfoot">
          <button type="button" class="sidebar-music__paction" onclick={openQueue}>
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              aria-hidden="true"
            >
              <path d="M4 6h16M4 12h10M4 18h10" />
            </svg>
            <span>{t("music.queue")}</span>
          </button>
          <button
            type="button"
            class="sidebar-music__pskip"
            aria-label={t("music.skip")}
            data-tooltip={t("music.skip")}
            onclick={() => music.skip()}
          >
            <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M5 4l10 8-10 8V4zm12 0h2v16h-2V4z" />
            </svg>
          </button>
        </div>
      </div>
    {/if}

    <button
      type="button"
      class="sidebar-music"
      class:sidebar-music--listening={music.listening}
      class:sidebar-music--open={open}
      aria-expanded={open}
      aria-label={t("music.dockLabel", { title: track.title })}
      data-tooltip={open ? undefined : tooltip}
      onclick={() => (open = !open)}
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
  </div>
{/if}

<style>
  .sidebar-music-wrap {
    position: relative;
    width: 100%;
  }

  .sidebar-music__player {
    position: absolute;
    left: 0;
    right: 0;
    bottom: calc(100% + 6px);
    padding: 10px;
    border-radius: 6px;
    background: #17171b;
    border: 1px solid var(--border-color);
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.55);
    display: flex;
    flex-direction: column;
    gap: 10px;
    z-index: 25;
  }

  .sidebar-music__phead {
    display: flex;
    align-items: center;
    gap: 9px;
    min-width: 0;
  }

  .sidebar-music__pcover {
    width: 40px;
    height: 40px;
    border-radius: 6px;
    overflow: hidden;
    flex: none;
    background: #101014;
    display: grid;
    place-items: center;
  }

  .sidebar-music__pmeta {
    min-width: 0;
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .sidebar-music__ptitle {
    font-size: var(--hint-font-size);
    font-weight: 600;
    line-height: 1.25;
    color: var(--muted-color);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .sidebar-music__partist {
    font-size: var(--tiny-font-size);
    line-height: 1.2;
    color: var(--subtle-color);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .sidebar-music__pplay {
    width: 30px;
    height: 30px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: var(--muted-color);
    color: var(--dark-background-color);
    display: grid;
    place-items: center;
    flex: none;
    transition:
      background 0.12s ease,
      transform 0.12s ease;
  }

  .sidebar-music__pplay:hover {
    background: var(--brand-color);
  }

  .sidebar-music__progress-wrap {
    display: flex;
    flex-direction: column;
    gap: 5px;
    width: 100%;
  }

  .sidebar-music__progress-track {
    width: 100%;
    height: 6px;
    border-radius: 3px;
    overflow: hidden;
    background: rgba(255, 255, 255, 0.16);
  }

  .sidebar-music__progress-fill {
    height: 100%;
    border-radius: 3px;
    background: var(--brand-color);
    transition: width 0.25s linear;
  }

  .sidebar-music__times {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: var(--tiny-font-size);
    font-variant-numeric: tabular-nums;
    line-height: 1.1;
    color: var(--subtle-color);
  }

  .sidebar-music__pfoot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding-top: 2px;
    border-top: 1px solid var(--border-color);
  }

  .sidebar-music__paction {
    height: 24px;
    padding: 0 6px;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: var(--subtle-color);
    font-size: var(--tiny-font-size);
    font-weight: 600;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    transition:
      background 0.1s ease,
      color 0.1s ease;
  }

  .sidebar-music__paction svg {
    width: 12px;
    height: 12px;
  }

  .sidebar-music__paction:hover {
    background: var(--active-color);
    color: var(--muted-color);
  }

  .sidebar-music__pskip {
    width: 24px;
    height: 24px;
    padding: 5px;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: var(--subtle-color);
    display: grid;
    place-items: center;
    transition:
      background 0.1s ease,
      color 0.1s ease;
  }

  .sidebar-music__pskip svg {
    width: 100%;
    height: 100%;
    display: block;
  }

  .sidebar-music__pskip:hover {
    background: var(--active-color);
    color: var(--muted-color);
  }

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

  .sidebar-music:hover,
  .sidebar-music--open {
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
