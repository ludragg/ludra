<script lang="ts">
  import {
    buildProceduralTrackCoverSvg,
    isTrackCoverReady,
    markTrackCoverReady,
    type MusicProviderId,
  } from "@/services/ludra-music";

  export interface TrackCoverRef {
    id: string;
    title: string;
    provider?: MusicProviderId;
    providerLabel?: string;
    coverUrl?: string;
    embeddedCoverUrl?: string;
    stationCoverUrl?: string;
    canonicalUrl?: string;
  }

  let {
    trackRef,
    size = 40,
    rounded = 6,
    decorative = false,
    showServiceLink = false,
  }: {
    trackRef: TrackCoverRef;
    size?: number;
    rounded?: number;
    decorative?: boolean;
    showServiceLink?: boolean;
  } = $props();

  let fallbackStep = $state(0);
  let loaded = $state(false);
  let imgEl = $state<HTMLImageElement>();

  const proceduralUri = $derived(buildProceduralTrackCoverSvg(trackRef.id || trackRef.title, trackRef.provider));

  const candidates = $derived.by(() => {
    const list: string[] = [];
    if (trackRef.coverUrl) list.push(trackRef.coverUrl);
    if (trackRef.embeddedCoverUrl) list.push(trackRef.embeddedCoverUrl);
    if (trackRef.stationCoverUrl) list.push(trackRef.stationCoverUrl);
    list.push(proceduralUri);
    return list;
  });

  const activeSrc = $derived(candidates[Math.min(fallbackStep, candidates.length - 1)] ?? proceduralUri);
  const isProcedural = $derived(activeSrc === proceduralUri);
  const isYtLetterboxed = $derived(/i\.ytimg\.com\/vi\/[^/]+\/hqdefault\.jpg/i.test(activeSrc));
  const isReady = $derived(loaded || isProcedural || isTrackCoverReady(activeSrc));
  const altText = $derived(decorative ? "" : `Capa de ${trackRef.title}`);
  const externalHref = $derived(
    showServiceLink &&
      trackRef.canonicalUrl &&
      /^https:\/\//i.test(trackRef.canonicalUrl) &&
      !trackRef.canonicalUrl.includes("ludra.app")
      ? trackRef.canonicalUrl
      : null,
  );
  const serviceTitle = $derived(
    trackRef.providerLabel ? `Abrir no ${trackRef.providerLabel}` : `Abrir ${trackRef.title}`,
  );

  $effect(() => {
    void trackRef.id;
    void trackRef.coverUrl;
    fallbackStep = 0;
    const targetSrc = trackRef.coverUrl || trackRef.embeddedCoverUrl || trackRef.stationCoverUrl || proceduralUri;
    if (
      targetSrc === proceduralUri ||
      isTrackCoverReady(targetSrc) ||
      (imgEl && imgEl.complete && imgEl.naturalWidth > 0 && imgEl.currentSrc === targetSrc)
    ) {
      loaded = true;
    } else {
      loaded = false;
    }
  });

  function handleLoad() {
    markTrackCoverReady(activeSrc);
    loaded = true;
  }

  function handleError() {
    if (fallbackStep < candidates.length - 1) {
      fallbackStep += 1;
      loaded = false;
    } else {
      loaded = true;
    }
  }
</script>

{#if externalHref}
  <a
    class="tcover tcover--link"
    data-testid="track-cover"
    data-procedural={isProcedural ? "true" : "false"}
    href={externalHref}
    target="_blank"
    rel="noopener noreferrer"
    title={serviceTitle}
    aria-label={serviceTitle}
    style:width={`${size}px`}
    style:height={`${size}px`}
    style:border-radius={`${rounded}px`}
  >
    {#if !isReady}
      <span class="tcover__skel" aria-hidden="true"></span>
    {/if}
    <img
      bind:this={imgEl}
      src={activeSrc}
      alt={altText}
      width={size}
      height={size}
      decoding="sync"
      fetchpriority="high"
      referrerpolicy="no-referrer"
      class:tcover__img--ready={isReady}
      class:tcover__img--yt-crop={isYtLetterboxed}
      onload={handleLoad}
      onerror={handleError}
    />
  </a>
{:else}
  <span
    class="tcover"
    data-testid="track-cover"
    data-procedural={isProcedural ? "true" : "false"}
    style:width={`${size}px`}
    style:height={`${size}px`}
    style:border-radius={`${rounded}px`}
  >
    {#if !isReady}
      <span class="tcover__skel" aria-hidden="true"></span>
    {/if}
    <img
      bind:this={imgEl}
      src={activeSrc}
      alt={altText}
      width={size}
      height={size}
      decoding="sync"
      fetchpriority="high"
      referrerpolicy="no-referrer"
      class:tcover__img--ready={isReady}
      class:tcover__img--yt-crop={isYtLetterboxed}
      onload={handleLoad}
      onerror={handleError}
    />
  </span>
{/if}

<style>
  .tcover {
    position: relative;
    display: inline-block;
    flex: none;
    overflow: hidden;
    background: #171722;
  }

  .tcover--link {
    text-decoration: none;
  }

  .tcover--link:focus-visible {
    outline: 2px solid #8b5cf6;
    outline-offset: 2px;
  }

  .tcover__skel {
    position: absolute;
    inset: 0;
    background: linear-gradient(90deg, #171722 25%, #202030 50%, #171722 75%);
    background-size: 200% 100%;
    animation: tcover-shimmer 1.3s ease-in-out infinite;
  }

  @keyframes tcover-shimmer {
    0% {
      background-position: 200% 0;
    }
    100% {
      background-position: -200% 0;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .tcover__skel {
      animation: none;
    }
  }

  .tcover img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
    opacity: 0;
    transition: opacity 60ms ease;
  }

  .tcover img.tcover__img--ready {
    opacity: 1;
  }

  .tcover img.tcover__img--yt-crop {
    transform: scale(1.36);
  }

  @media (prefers-reduced-motion: reduce) {
    .tcover img {
      transition: none;
    }
  }
</style>
