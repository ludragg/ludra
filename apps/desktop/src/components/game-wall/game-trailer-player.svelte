<script lang="ts" module>
  import type { GameTrailerData } from "@/protocol/ludra/v1/server_pb";
  import { chat } from "@/stores/chat.svelte";

  const maxMetaCacheEntries = 32;
  const maxSegmentCacheBytes = 32 * 1024 * 1024;

  const metaCache = new Map<string, GameTrailerData>();
  const metaInflight = new Map<string, Promise<GameTrailerData>>();
  const segCache = new Map<string, Uint8Array>();
  const segInflight = new Map<string, Promise<Uint8Array>>();
  let segCacheBytes = 0;

  function metaKey(gameId: string, index: number): string {
    return `${gameId}:${index}`;
  }

  function segKey(gameId: string, index: number, track: string, segment: number): string {
    return `${gameId}:${index}:${track}:${segment}`;
  }

  function cacheMeta(key: string, data: GameTrailerData) {
    if (metaCache.has(key)) {
      metaCache.delete(key);
    }
    metaCache.set(key, data);
    while (metaCache.size > maxMetaCacheEntries) {
      const oldest = metaCache.keys().next().value;
      if (!oldest) {
        break;
      }
      metaCache.delete(oldest);
    }
  }

  function cacheSegment(key: string, bytes: Uint8Array) {
    if (bytes.byteLength === 0 || bytes.byteLength > maxSegmentCacheBytes / 2) {
      return;
    }
    const prev = segCache.get(key);
    if (prev) {
      segCacheBytes -= prev.byteLength;
      segCache.delete(key);
    }
    while (segCacheBytes + bytes.byteLength > maxSegmentCacheBytes && segCache.size > 0) {
      const oldestKey = segCache.keys().next().value;
      if (!oldestKey) {
        break;
      }
      const oldest = segCache.get(oldestKey);
      if (oldest) {
        segCacheBytes -= oldest.byteLength;
      }
      segCache.delete(oldestKey);
    }
    segCache.set(key, bytes);
    segCacheBytes += bytes.byteLength;
  }

  function fetchTrailerMeta(gameId: string, index: number): Promise<GameTrailerData> {
    const key = metaKey(gameId, index);
    const cached = metaCache.get(key);
    if (cached) {
      return Promise.resolve(cached);
    }
    const pending = metaInflight.get(key);
    if (pending) {
      return pending;
    }
    const promise = chat
      .gameTrailer(gameId, index)
      .then((data) => {
        cacheMeta(key, data);
        return data;
      })
      .finally(() => {
        metaInflight.delete(key);
      });
    metaInflight.set(key, promise);
    return promise;
  }

  function fetchTrailerSegment(gameId: string, index: number, track: string, segment: number): Promise<Uint8Array> {
    const key = segKey(gameId, index, track, segment);
    const cached = segCache.get(key);
    if (cached) {
      segCache.delete(key);
      segCache.set(key, cached);
      return Promise.resolve(cached);
    }
    const pending = segInflight.get(key);
    if (pending) {
      return pending;
    }
    const promise = chat
      .gameTrailer(gameId, index, track, segment)
      .then((res) => {
        if (res.data.byteLength > 0) {
          cacheSegment(key, res.data);
        }
        return res.data;
      })
      .finally(() => {
        segInflight.delete(key);
      });
    segInflight.set(key, promise);
    return promise;
  }

  function prewarmTrailer(gameId: string, index: number) {
    void fetchTrailerMeta(gameId, index)
      .then((meta) => {
        if (meta.fallbackMp4) {
          void fetchTrailerSegment(gameId, index, "micro", 0).catch(() => {});
          return;
        }
        if (typeof MediaSource === "undefined" || !MediaSource.isTypeSupported(meta.videoMime)) {
          return;
        }
        const hasAudio = !!meta.audioMime && MediaSource.isTypeSupported(meta.audioMime);
        void fetchTrailerSegment(gameId, index, "video", 0).catch(() => {});
        void fetchTrailerSegment(gameId, index, "video", 1).catch(() => {});
        if (hasAudio) {
          void fetchTrailerSegment(gameId, index, "audio", 0).catch(() => {});
          void fetchTrailerSegment(gameId, index, "audio", 1).catch(() => {});
        }
      })
      .catch(() => {});
  }
</script>

<script lang="ts">
  import { clock } from "@/helpers/time";
  import { t } from "@/i18n";
  import { gameMediaUrl } from "@/services/server";

  const bufferAheadSegments = 5;
  const maxConcurrentSegments = 2;

  let {
    gameId,
    index,
    name,
  }: {
    gameId: string;
    index: number;
    name: string;
  } = $props();

  let wrapEl = $state<HTMLDivElement | null>(null);
  let videoEl = $state<HTMLVideoElement | null>(null);
  let started = $state(false);
  let loading = $state(false);
  let buffering = $state(false);
  let failed = $state(false);
  let playing = $state(false);
  let current = $state(0);
  let duration = $state(0);
  let volume = $state(0.8);
  let muted = $state(false);
  let fullscreen = $state(false);
  let posterFailed = $state(false);

  let activeGen = 0;
  let activeUrl: string | null = null;
  let pumpFn: ((urgent?: boolean) => void) | null = null;

  const posterUrl = $derived(gameMediaUrl(gameId, "trailer", index));
  const progressPct = $derived(duration > 0 ? Math.min(100, (current / duration) * 100) : 0);

  $effect(() => {
    const id = gameId;
    const idx = index;
    teardown();
    started = false;
    loading = false;
    buffering = false;
    failed = false;
    playing = false;
    current = 0;
    duration = 0;
    posterFailed = false;
    prewarmTrailer(id, idx);
    return () => {
      teardown();
    };
  });

  $effect(() => {
    if (videoEl) {
      videoEl.volume = volume;
      videoEl.muted = muted;
    }
  });

  function teardown() {
    activeGen += 1;
    pumpFn = null;
    if (videoEl) {
      videoEl.pause();
      videoEl.removeAttribute("src");
      videoEl.load();
    }
    if (activeUrl) {
      URL.revokeObjectURL(activeUrl);
      activeUrl = null;
    }
  }

  function waitUpdateEnd(sb: SourceBuffer): Promise<void> {
    if (!sb.updating) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      sb.addEventListener("updateend", () => resolve(), { once: true });
    });
  }

  function createAppender(ms: MediaSource, sb: SourceBuffer, gen: number) {
    let tail: Promise<boolean> = Promise.resolve(true);
    return (bytes: Uint8Array): Promise<boolean> => {
      const next = tail.then(async () => {
        if (gen !== activeGen || ms.readyState !== "open" || bytes.byteLength === 0) {
          return false;
        }
        await waitUpdateEnd(sb);
        if (gen !== activeGen || ms.readyState !== "open") {
          return false;
        }
        try {
          sb.appendBuffer(bytes.slice());
          await waitUpdateEnd(sb);
          return gen === activeGen;
        } catch {
          return false;
        }
      });
      tail = next.catch(() => false);
      return next;
    };
  }

  async function start() {
    if (loading || started) {
      return;
    }
    teardown();
    const gen = ++activeGen;
    started = true;
    loading = true;
    buffering = false;
    failed = false;

    try {
      const meta = await fetchTrailerMeta(gameId, index);
      if (gen !== activeGen) {
        return;
      }

      if (meta.fallbackMp4) {
        const bytes = await fetchTrailerSegment(gameId, index, "micro", 0);
        if (gen !== activeGen || bytes.byteLength === 0) {
          if (gen === activeGen) {
            failed = true;
            loading = false;
          }
          return;
        }
        const blobUrl = URL.createObjectURL(new Blob([bytes.slice()], { type: "video/mp4" }));
        activeUrl = blobUrl;
        if (videoEl) {
          videoEl.src = blobUrl;
          videoEl.volume = volume;
          videoEl.muted = muted;
          await videoEl.play().catch(() => {});
        }
        loading = false;
        return;
      }

      if (typeof MediaSource === "undefined" || !MediaSource.isTypeSupported(meta.videoMime)) {
        failed = true;
        loading = false;
        return;
      }

      const hasAudio = !!meta.audioMime && MediaSource.isTypeSupported(meta.audioMime);
      const vInitPromise = fetchTrailerSegment(gameId, index, "video", 0);
      const aInitPromise = hasAudio ? fetchTrailerSegment(gameId, index, "audio", 0) : Promise.resolve(null);
      const vFirstPromise = fetchTrailerSegment(gameId, index, "video", 1);
      const aFirstPromise = hasAudio ? fetchTrailerSegment(gameId, index, "audio", 1) : Promise.resolve(null);

      const ms = new MediaSource();
      const blobUrl = URL.createObjectURL(ms);
      activeUrl = blobUrl;

      const openPromise = new Promise<void>((resolve, reject) => {
        ms.addEventListener("sourceopen", () => resolve(), { once: true });
        ms.addEventListener("error", () => reject(new Error("mse")), { once: true });
      });

      if (!videoEl) {
        loading = false;
        return;
      }
      videoEl.src = blobUrl;
      videoEl.volume = volume;
      videoEl.muted = muted;

      const [, videoInit, audioInit] = await Promise.all([openPromise, vInitPromise, aInitPromise]);
      if (gen !== activeGen || ms.readyState !== "open") {
        return;
      }

      const totalSec = meta.durationMs / 1000;
      const segSec = Math.max(0.5, meta.segmentMs / 1000);
      const totalSegs = Math.max(1, meta.segmentCount);
      duration = totalSec;
      try {
        ms.duration = totalSec;
      } catch {
        duration = totalSec;
      }

      const videoSb = ms.addSourceBuffer(meta.videoMime);
      const audioSb = hasAudio ? ms.addSourceBuffer(meta.audioMime) : null;
      const appendVideo = createAppender(ms, videoSb, gen);
      const appendAudio = audioSb ? createAppender(ms, audioSb, gen) : null;

      const [vInitOk] = await Promise.all([
        appendVideo(videoInit),
        appendAudio && audioInit && audioInit.byteLength > 0 ? appendAudio(audioInit) : Promise.resolve(true),
      ]);
      if (!vInitOk || gen !== activeGen) {
        if (gen === activeGen) {
          failed = true;
          loading = false;
        }
        return;
      }

      const [vFirst, aFirst] = await Promise.all([vFirstPromise, aFirstPromise]);
      if (gen !== activeGen || ms.readyState !== "open") {
        return;
      }
      const [vFirstOk] = await Promise.all([
        appendVideo(vFirst),
        appendAudio && aFirst && aFirst.byteLength > 0 ? appendAudio(aFirst) : Promise.resolve(true),
      ]);
      if (!vFirstOk || gen !== activeGen) {
        if (gen === activeGen) {
          failed = true;
          loading = false;
        }
        return;
      }

      const loaded = new Set<number>([1]);
      const inFlight = new Set<number>();
      let ended = false;

      loading = false;
      void videoEl.play().catch(() => {});

      const finishIfDone = () => {
        if (
          !ended &&
          gen === activeGen &&
          ms.readyState === "open" &&
          loaded.size >= totalSegs &&
          inFlight.size === 0 &&
          !videoSb.updating &&
          (!audioSb || !audioSb.updating)
        ) {
          ended = true;
          try {
            ms.endOfStream();
          } catch {
            ended = true;
          }
        }
      };

      const fetchAndAppend = (seg: number) => {
        if (gen !== activeGen || loaded.has(seg) || inFlight.has(seg)) {
          return;
        }
        inFlight.add(seg);
        void Promise.all([
          fetchTrailerSegment(gameId, index, "video", seg),
          appendAudio ? fetchTrailerSegment(gameId, index, "audio", seg) : Promise.resolve(null),
        ])
          .then(async ([vChunk, aChunk]) => {
            if (gen !== activeGen || ms.readyState !== "open") {
              return;
            }
            const [ok] = await Promise.all([
              appendVideo(vChunk),
              appendAudio && aChunk && aChunk.byteLength > 0 ? appendAudio(aChunk) : Promise.resolve(true),
            ]);
            if (ok && gen === activeGen) {
              loaded.add(seg);
            }
          })
          .catch(() => {})
          .finally(() => {
            inFlight.delete(seg);
            if (gen === activeGen) {
              finishIfDone();
              pump(false);
            }
          });
      };

      const pump = (urgent = false) => {
        if (gen !== activeGen || ms.readyState !== "open") {
          return;
        }
        const nowTime = videoEl?.currentTime ?? 0;
        const currentSeg = Math.max(1, Math.min(totalSegs, Math.floor(nowTime / segSec) + 1));
        if (
          urgent &&
          !loaded.has(currentSeg) &&
          !inFlight.has(currentSeg) &&
          inFlight.size < maxConcurrentSegments + 1
        ) {
          fetchAndAppend(currentSeg);
        }
        const endSeg = Math.min(totalSegs, currentSeg + bufferAheadSegments - 1);
        for (let s = currentSeg; s <= endSeg && inFlight.size < maxConcurrentSegments; s += 1) {
          if (!loaded.has(s) && !inFlight.has(s)) {
            fetchAndAppend(s);
          }
        }
        finishIfDone();
      };

      pumpFn = (urgent = false) => {
        pump(urgent);
      };
      pump(false);
    } catch {
      if (gen === activeGen) {
        failed = true;
        loading = false;
      }
    }
  }

  function togglePlay() {
    if (!started) {
      void start();
      return;
    }
    if (!videoEl) {
      return;
    }
    if (videoEl.paused) {
      void videoEl.play().catch(() => {});
    } else {
      videoEl.pause();
    }
  }

  function onSeek(event: Event) {
    if (!videoEl) {
      return;
    }
    const target = Number((event.currentTarget as HTMLInputElement).value);
    videoEl.currentTime = target;
    current = target;
    pumpFn?.(true);
  }

  function onVolume(event: Event) {
    const val = Number((event.currentTarget as HTMLInputElement).value);
    volume = val;
    muted = val === 0;
  }

  function toggleMute() {
    muted = !muted;
    if (!muted && volume === 0) {
      volume = 0.7;
    }
  }

  function toggleFullscreen() {
    if (!wrapEl) {
      return;
    }
    if (document.fullscreenElement === wrapEl) {
      void document.exitFullscreen().catch(() => {});
    } else {
      void wrapEl.requestFullscreen().catch(() => {});
    }
  }

  function onFullscreenChange() {
    fullscreen = document.fullscreenElement === wrapEl;
  }

  function retry() {
    metaCache.delete(metaKey(gameId, index));
    started = false;
    failed = false;
    void start();
  }
</script>

<svelte:document onfullscreenchange={onFullscreenChange} />

<div class="game-trailer" class:game-trailer--playing={playing} bind:this={wrapEl}>
  <video
    bind:this={videoEl}
    class="game-trailer__video"
    class:game-trailer__video--visible={started && !failed}
    playsinline
    disablepictureinpicture
    onclick={togglePlay}
    onplay={() => (playing = true)}
    onplaying={() => {
      playing = true;
      buffering = false;
    }}
    oncanplay={() => (buffering = false)}
    onwaiting={() => {
      if (started && !loading && !failed) {
        buffering = true;
      }
    }}
    onpause={() => {
      playing = false;
      buffering = false;
    }}
    onended={() => {
      playing = false;
      buffering = false;
    }}
    ontimeupdate={() => {
      if (videoEl) {
        current = videoEl.currentTime;
        if (Number.isFinite(videoEl.duration) && videoEl.duration > 0) {
          duration = videoEl.duration;
        }
      }
      pumpFn?.(false);
    }}
    onseeking={() => pumpFn?.(true)}
  ></video>

  {#if started && !loading && !failed && buffering}
    <div class="game-trailer__buffering" aria-hidden="true">
      <span class="game-trailer__spinner"></span>
    </div>
  {/if}

  {#if !started || loading || failed}
    <div class="game-trailer__poster">
      {#if !posterFailed}
        <img
          class="game-trailer__poster-img"
          src={posterUrl}
          alt={t("profile.gameOverviewTrailerLabel", { name })}
          draggable="false"
          onerror={() => (posterFailed = true)}
        />
      {/if}
      <div class="game-trailer__scrim" aria-hidden="true"></div>

      {#if failed}
        <div class="game-trailer__state">
          <span class="game-trailer__error">{t("profile.gameOverviewTrailerFailed")}</span>
          <button type="button" class="game-trailer__retry" onclick={retry}>
            {t("profile.gameOverviewRetry")}
          </button>
        </div>
      {:else if loading}
        <div class="game-trailer__state">
          <span class="game-trailer__spinner" aria-hidden="true"></span>
          <span class="game-trailer__loading">{t("profile.gameOverviewTrailerLoading")}</span>
        </div>
      {:else}
        <button
          type="button"
          class="game-trailer__play"
          aria-label={t("profile.gameOverviewPlayTrailer")}
          data-tooltip={t("profile.gameOverviewPlayTrailer")}
          onclick={() => start()}
        >
          <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <polygon points="7,5 20,12 7,19" />
          </svg>
        </button>
        {#if name}
          <span class="game-trailer__caption">{name}</span>
        {/if}
      {/if}
    </div>
  {/if}

  {#if started && !failed && !loading}
    <div class="game-trailer__controls">
      <button
        type="button"
        class="game-trailer__btn"
        aria-label={playing ? t("profile.gameOverviewPauseTrailer") : t("profile.gameOverviewPlayTrailer")}
        onclick={togglePlay}
      >
        {#if playing}
          <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <rect x="6" y="5" width="4" height="14" rx="1" />
            <rect x="14" y="5" width="4" height="14" rx="1" />
          </svg>
        {:else}
          <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <polygon points="7,5 20,12 7,19" />
          </svg>
        {/if}
      </button>

      <span class="game-trailer__time">{clock(current)} / {clock(duration)}</span>

      <input
        class="game-trailer__range"
        type="range"
        min="0"
        max={duration || 1}
        step="0.1"
        value={current}
        style={`--fill: ${progressPct}%`}
        aria-label={t("profile.gameOverviewPlayTrailer")}
        oninput={onSeek}
      />

      <button
        type="button"
        class="game-trailer__btn"
        aria-label={muted ? t("profile.gameOverviewUnmuteTrailer") : t("profile.gameOverviewMuteTrailer")}
        onclick={toggleMute}
      >
        {#if muted || volume === 0}
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
            <line x1="23" y1="9" x2="17" y2="15" />
            <line x1="17" y1="9" x2="23" y2="15" />
          </svg>
        {:else}
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
            <path d="M15.5 8.5a5 5 0 0 1 0 7" />
            <path d="M19 5a9 9 0 0 1 0 14" />
          </svg>
        {/if}
      </button>

      <input
        class="game-trailer__range game-trailer__range--vol"
        type="range"
        min="0"
        max="1"
        step="0.05"
        value={muted ? 0 : volume}
        style={`--fill: ${(muted ? 0 : volume) * 100}%`}
        aria-label={t("profile.gameOverviewMuteTrailer")}
        oninput={onVolume}
      />

      <button
        type="button"
        class="game-trailer__btn"
        aria-label={fullscreen ? t("profile.gameOverviewExitFullscreen") : t("profile.gameOverviewFullscreen")}
        onclick={toggleFullscreen}
      >
        {#if fullscreen}
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <polyline points="4 14 10 14 10 20" />
            <polyline points="20 10 14 10 14 4" />
            <line x1="14" y1="10" x2="21" y2="3" />
            <line x1="3" y1="21" x2="10" y2="14" />
          </svg>
        {:else}
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <polyline points="15 3 21 3 21 9" />
            <polyline points="9 21 3 21 3 15" />
            <line x1="21" y1="3" x2="14" y2="10" />
            <line x1="3" y1="21" x2="10" y2="14" />
          </svg>
        {/if}
      </button>
    </div>
  {/if}
</div>

<style>
  .game-trailer {
    position: relative;
    width: 100%;
    height: 100%;
    background: var(--dark-background-color);
  }

  .game-trailer__video {
    width: 100%;
    height: 100%;
    display: block;
    object-fit: contain;
    background: var(--dark-background-color);
    opacity: 0;
  }

  .game-trailer__video--visible {
    opacity: 1;
  }

  .game-trailer__poster {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    background: var(--background-color);
  }

  .game-trailer__poster-img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .game-trailer__scrim {
    position: absolute;
    inset: 0;
    background: linear-gradient(180deg, rgba(13, 13, 13, 0.12) 0%, rgba(13, 13, 13, 0.65) 100%);
  }

  .game-trailer__play {
    position: relative;
    z-index: 1;
    width: 50px;
    height: 50px;
    padding: 0 0 0 3px;
    display: grid;
    place-items: center;
    border: 1px solid rgba(255, 255, 255, 0.22);
    border-radius: 50%;
    background: rgba(13, 13, 13, 0.8);
    color: var(--muted-color);
    transition:
      background ease 0.12s,
      border-color ease 0.12s,
      color ease 0.12s;
  }

  .game-trailer__play:hover {
    background: var(--brand-color);
    border-color: var(--brand-color);
    color: var(--on-brand-color);
  }

  .game-trailer__play svg {
    width: 20px;
    height: 20px;
  }

  .game-trailer__caption {
    position: absolute;
    left: 12px;
    right: 12px;
    bottom: 10px;
    z-index: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--small-font-size);
    font-weight: 600;
    color: var(--muted-color);
  }

  .game-trailer__state {
    position: relative;
    z-index: 1;
    padding: 10px 14px;
    display: flex;
    align-items: center;
    gap: 10px;
    border: 1px solid var(--border-color);
    border-radius: 8px;
    background: rgba(13, 13, 13, 0.88);
  }

  .game-trailer__spinner {
    width: 15px;
    height: 15px;
    border: 2px solid var(--border-color);
    border-top-color: var(--brand-color);
    border-radius: 50%;
    animation: game-trailer-spin 0.7s linear infinite;
  }

  .game-trailer__buffering {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    pointer-events: none;
  }

  .game-trailer__buffering .game-trailer__spinner {
    width: 22px;
    height: 22px;
  }

  .game-trailer__loading,
  .game-trailer__error {
    font-size: var(--small-font-size);
    color: var(--body-color);
  }

  .game-trailer__retry {
    height: 26px;
    padding: 0 10px;
    border: 1px solid var(--border-color);
    border-radius: 6px;
    background: var(--surface-color);
    color: var(--muted-color);
    font-size: var(--tiny-font-size);
    font-weight: 600;
  }

  .game-trailer__retry:hover {
    background: var(--active-color);
  }

  .game-trailer__controls {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    padding: 20px 10px 8px;
    display: flex;
    align-items: center;
    gap: 8px;
    background: linear-gradient(180deg, transparent 0%, rgba(13, 13, 13, 0.9) 100%);
    opacity: 1;
    transition: opacity ease 0.15s;
  }

  .game-trailer--playing .game-trailer__controls {
    opacity: 0;
  }

  .game-trailer--playing:hover .game-trailer__controls,
  .game-trailer--playing:focus-within .game-trailer__controls {
    opacity: 1;
  }

  .game-trailer__btn {
    width: 26px;
    height: 26px;
    padding: 0;
    flex: none;
    display: grid;
    place-items: center;
    border: 0;
    border-radius: 5px;
    background: transparent;
    color: var(--muted-color);
  }

  .game-trailer__btn:hover {
    background: var(--active-color);
  }

  .game-trailer__btn svg {
    width: 14px;
    height: 14px;
  }

  .game-trailer__time {
    flex: none;
    font-size: var(--tiny-font-size);
    font-variant-numeric: tabular-nums;
    color: var(--body-color);
  }

  .game-trailer__range {
    flex: 1 1 auto;
    min-width: 40px;
    height: 4px;
    margin: 0;
    appearance: none;
    border-radius: 999px;
    background: linear-gradient(
      90deg,
      var(--brand-color) 0%,
      var(--brand-color) var(--fill, 0%),
      rgba(255, 255, 255, 0.2) var(--fill, 0%)
    );
    cursor: pointer;
  }

  .game-trailer__range--vol {
    flex: 0 0 48px;
    min-width: 48px;
  }

  .game-trailer__range::-webkit-slider-thumb {
    width: 10px;
    height: 10px;
    appearance: none;
    border-radius: 50%;
    background: var(--muted-color);
  }

  @keyframes game-trailer-spin {
    to {
      transform: rotate(360deg);
    }
  }
</style>
