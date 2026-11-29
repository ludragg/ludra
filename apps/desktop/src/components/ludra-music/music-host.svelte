<script lang="ts">
  import { onDestroy, tick } from "svelte";
  import LudraTrackDock from "@/components/ludra-music/ludra-track-dock.svelte";
  import TrackCover from "@/components/ludra-music/track-cover.svelte";
  import {
    ALL_MUSIC_PROVIDERS,
    buildProceduralTrackCoverSvg,
    DRIFT_THRESHOLD_MS,
    preloadTrackCover,
    type MusicListenState,
    type PlayerAdapter,
    type PlayerAdapterEvents,
  } from "@/services/ludra-music";
  import { chat } from "@/stores/chat.svelte";
  import { getSessionExpectedMs, ludraMusicStore, shouldSeekDrift } from "@/stores/ludra-music.svelte";

  const userId = $derived(chat.user?.id ?? "local-preview");
  const session = $derived(ludraMusicStore.getCurrentVoiceSession());
  const currentTrack = $derived(session ? (session.queue[session.currentIndex] ?? null) : null);

  const isDj = $derived(
    !session
      ? false
      : session.callRef?.type === "group"
        ? true
        : ludraMusicStore.isDjOrAdmin(session.communityId, userId),
  );
  const isTogetherWidget = $derived(Boolean(currentTrack && currentTrack.embedUrl));
  const remoteControl = $derived(currentTrack?.remoteControl ?? "per-track");
  const isAutomatic = $derived(remoteControl === "automatic");
  const supportsVolume = $derived(Boolean(currentTrack?.supportsVolume));
  const hasConsent = $derived(
    !currentTrack || !isTogetherWidget ? true : ludraMusicStore.hasConsentedService(currentTrack.provider),
  );

  let nowTick = $state(Date.now());
  let playerHost = $state<HTMLElement>();
  let dockEl = $state<HTMLElement>();
  let drawerEl = $state<HTMLElement>();
  let voiceBarHeight = $state(126);
  let dockLeft = $state(56);
  let dockWidth = $state(250);
  let adapter: PlayerAdapter | null = null;
  let adapterReady = $state(false);
  let mountedProviderKey = $state<string | null>(null);
  let loadedTrackKey = $state<string | null>(null);
  let perTrackStartedKey = $state<string | null>(null);
  let lastSeekAt = 0;
  let trackLoadedAtMs = 0;
  let lastSyncedPauseState: boolean | null = null;
  let prevProgressPos = 0;

  let widgetLoading = $state(false);
  let widgetError = $state<string | null>(null);
  let measuredPaused = $state(true);
  let measuredBuffering = $state(false);
  let measuredPositionMs = $state(0);
  let measuredUpdatedAt = $state(0);
  let measuredDurationMs = $state(0);
  let measuredPreview = $state(false);
  let seekingMs = $state<number | null>(null);
  let browserBlocked = $state(false);
  let pausedByOtherPlayer = $state(false);
  let localUserPaused = $state(false);
  let userClickedPlay = $state(false);
  let wasPlayingBeforePause = false;
  let originalDocTitle = typeof document !== "undefined" ? document.title : "Ludra";

  const timer =
    typeof window !== "undefined"
      ? window.setInterval(() => {
          if (!document.hidden && session) nowTick = Date.now();
        }, 500)
      : undefined;

  $effect(() => {
    void session?.id;
    if (typeof document === "undefined") {
      voiceBarHeight = 0;
      return;
    }
    const bottomSelector = ".sidebar__footer";
    const hostSelector = ".sidebar";
    const measure = () => {
      const hostEl = document.querySelector<HTMLElement>(hostSelector);
      if (hostEl) {
        const rect = hostEl.getBoundingClientRect();
        const innerW = hostEl.clientWidth || rect.width;
        if (innerW > 0) {
          const nextLeft = Math.round(rect.left);
          const nextWidth = Math.round(innerW);
          if (dockLeft !== nextLeft) dockLeft = nextLeft;
          if (dockWidth !== nextWidth) dockWidth = nextWidth;
        }
      } else {
        if (dockLeft !== 56) dockLeft = 56;
        if (dockWidth !== 250) dockWidth = 250;
      }

      const bottomEl = document.querySelector<HTMLElement>(bottomSelector);
      if (bottomEl) {
        const h = Math.round(bottomEl.getBoundingClientRect().height);
        if (h > 0 && voiceBarHeight !== h) voiceBarHeight = h;
      } else {
        if (voiceBarHeight !== 0) voiceBarHeight = 0;
      }
    };
    measure();
    const onResize = () => measure();
    window.addEventListener("resize", onResize);
    const observed: HTMLElement[] = [];
    const hostEl = document.querySelector<HTMLElement>(hostSelector);
    if (hostEl) observed.push(hostEl);
    const bottomEl = document.querySelector<HTMLElement>(bottomSelector);
    if (bottomEl) observed.push(bottomEl);
    if (observed.length === 0 || typeof ResizeObserver === "undefined") {
      return () => window.removeEventListener("resize", onResize);
    }
    const ro = new ResizeObserver(() => measure());
    for (const el of observed) ro.observe(el);
    return () => {
      window.removeEventListener("resize", onResize);
      ro.disconnect();
    };
  });

  $effect(() => {
    if (typeof document === "undefined") return;
    const onVisibility = () => {
      if (!document.hidden) {
        nowTick = Date.now();
        if (document.title.startsWith("Clique para continuar")) {
          document.title = originalDocTitle;
        }
        if (
          adapter &&
          session &&
          currentTrack &&
          isAutomatic &&
          !measuredBuffering &&
          ludraMusicStore.localPositionAdvancing &&
          session.participants.length > 1 &&
          Date.now() - trackLoadedAtMs >= 8000
        ) {
          const exp = getSessionExpectedMs(session, Date.now());
          const driftLimit = isTogetherWidget ? 5000 : DRIFT_THRESHOLD_MS;
          if (shouldSeekDrift(exp, adapter.getPositionMs(), lastSeekAt, Date.now(), driftLimit)) {
            lastSeekAt = Date.now();
            adapter.seek(exp);
          }
        }
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  });

  $effect(() => {
    if (!ludraMusicStore.musicPopoverOpen) return;
    void tick().then(() => {
      const firstFocusable = drawerEl?.querySelector<HTMLElement>(
        'button:not(:disabled), a[href], input:not(:disabled), [tabindex]:not([tabindex="-1"])',
      );
      firstFocusable?.focus();
    });
  });

  onDestroy(() => {
    if (timer !== undefined) window.clearInterval(timer);
    destroyAdapter();
  });

  function destroyAdapter() {
    adapter?.destroy();
    adapter = null;
    adapterReady = false;
    mountedProviderKey = null;
    loadedTrackKey = null;
    lastSyncedPauseState = null;
    prevProgressPos = 0;
    widgetLoading = false;
    widgetError = null;
    measuredPaused = true;
    measuredBuffering = false;
    measuredPositionMs = 0;
    measuredUpdatedAt = 0;
    seekingMs = null;
    measuredPreview = false;
    pausedByOtherPlayer = false;
    localUserPaused = false;
    wasPlayingBeforePause = false;
    ludraMusicStore.localPositionAdvancing = false;
    ludraMusicStore.currentWidgetError = null;
  }

  function closePopover(returnFocus = true) {
    ludraMusicStore.musicPopoverOpen = false;
    seekingMs = null;
    if (returnFocus) {
      ludraMusicStore.musicPopoverTriggerEl?.focus();
    }
  }

  let embedHostEl = $state<HTMLElement>();

  function onWindowPointerDown(e: PointerEvent) {
    if (!ludraMusicStore.musicPopoverOpen) return;
    const target = e.target as Node;
    if (drawerEl?.contains(target)) return;
    if (embedHostEl?.contains(target)) return;
    if (dockEl?.contains(target)) return;
    if (ludraMusicStore.musicPopoverTriggerEl?.contains(target)) return;
    closePopover(false);
  }

  function onWindowKeyDown(e: KeyboardEvent) {
    if (!ludraMusicStore.musicPopoverOpen) return;
    if (e.key === "Escape") {
      e.preventDefault();
      closePopover(true);
      return;
    }
    if (e.key === "Tab" && drawerEl) {
      const focusables = Array.from(
        drawerEl.querySelectorAll<HTMLElement>(
          'button:not(:disabled), a[href], input:not(:disabled), [tabindex]:not([tabindex="-1"])',
        ),
      );
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  }

  const expectedMs = $derived(session ? getSessionExpectedMs(session, nowTick) : 0);
  const providerSessionKey = $derived(session && currentTrack ? `${session.id}:${currentTrack.provider}` : null);
  const trackKey = $derived(
    session && currentTrack ? `${session.id}:${currentTrack.queueItemId}:${session.playbackNonce ?? 0}` : null,
  );
  const waitingPerTrackClick = $derived(
    Boolean(isTogetherWidget && !isAutomatic && trackKey && perTrackStartedKey !== trackKey),
  );

  const displayDurationMs = $derived.by(() => {
    if (isTogetherWidget && measuredDurationMs > 0) return measuredDurationMs;
    return currentTrack?.durationMs || 0;
  });

  const displayPositionMs = $derived.by(() => {
    if (seekingMs !== null) return seekingMs;
    const raw = isTogetherWidget
      ? !measuredPaused && !measuredBuffering && measuredUpdatedAt > 0
        ? measuredPositionMs + Math.max(0, nowTick - measuredUpdatedAt)
        : measuredPositionMs
      : expectedMs;
    return displayDurationMs > 0 ? Math.max(0, Math.min(displayDurationMs, raw)) : Math.max(0, raw);
  });

  const displayRemainingMs = $derived(displayDurationMs > 0 ? Math.max(0, displayDurationMs - displayPositionMs) : 0);

  const progressPercent = $derived(
    displayDurationMs > 0 ? Math.max(0, Math.min(100, (displayPositionMs / displayDurationMs) * 100)) : 0,
  );

  const isPlayingVisual = $derived(
    isTogetherWidget ? !measuredPaused && !ludraMusicStore.localStopped : session?.pausedAtMs === null,
  );

  const listenState = $derived.by((): MusicListenState => {
    if (ludraMusicStore.controllingOtherTab) return "OUVINDO EM OUTRA ABA";
    if (!hasConsent) return "SEM CONTA";
    if (pausedByOtherPlayer) return "PAUSADO POR OUTRO PLAYER";
    if (browserBlocked) return "BLOQUEADO PELO NAVEGADOR";
    if (!isTogetherWidget && session) {
      return session.pausedAtMs !== null ? "PAUSADO" : "TOCANDO";
    }
    if (session?.pausedAtMs !== null && userClickedPlay) return "PAUSADO";
    if (ludraMusicStore.outOfSync) return "FORA DE SINCRONIA";
    if (measuredPreview) return "PRÉVIA";
    if (ludraMusicStore.localPositionAdvancing && !measuredPaused) return "TOCANDO";
    return "AGUARDANDO CLIQUE";
  });

  $effect(() => {
    ludraMusicStore.currentListenState = listenState;
  });

  const showOfficialEmbed = $derived(
    Boolean(
      currentTrack &&
      isTogetherWidget &&
      hasConsent &&
      !ludraMusicStore.localStopped &&
      !ludraMusicStore.controllingOtherTab &&
      !waitingPerTrackClick,
    ),
  );

  $effect(() => {
    const nextTrack = session ? session.queue[session.currentIndex + 1] : null;
    if (nextTrack?.coverUrl) {
      preloadTrackCover(nextTrack.coverUrl);
    }
  });

  $effect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    if (!session || !currentTrack || isTogetherWidget) {
      navigator.mediaSession.metadata = null;
      return;
    }
    const artworkSrc = currentTrack.coverUrl || buildProceduralTrackCoverSvg(currentTrack.id, currentTrack.provider);
    if (typeof MediaMetadata !== "undefined") {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: currentTrack.title,
        artist: currentTrack.artist,
        album: currentTrack.provider === "test" ? "Ludra Música · Faixa de teste" : currentTrack.providerLabel,
        artwork: [{ src: artworkSrc, sizes: "128x128", type: "image/svg+xml" }],
      });
    }
    navigator.mediaSession.playbackState = session.pausedAtMs !== null ? "paused" : "playing";
    try {
      navigator.mediaSession.setActionHandler("play", () => handlePlayPauseToggle());
      navigator.mediaSession.setActionHandler("pause", () => handlePlayPauseToggle());
      navigator.mediaSession.setActionHandler("nexttrack", () => skipOrVote());
      navigator.mediaSession.setActionHandler("previoustrack", () => {
        if (isDj) ludraMusicStore.previousSession(session.id);
      });
    } catch {}
  });

  function createDirectHttpAudioAdapter(events: PlayerAdapterEvents): PlayerAdapter {
    const audio = new Audio();
    audio.preload = "auto";
    audio.crossOrigin = "anonymous";
    let timerId: number | null = null;

    const emitProgress = () => {
      events.onProgress?.({
        positionMs: Math.round((audio.currentTime || 0) * 1000),
        durationMs: Number.isFinite(audio.duration) ? Math.round(audio.duration * 1000) : 0,
        isPaused: audio.paused,
        isBuffering: audio.readyState < 3 && !audio.paused,
      });
    };

    audio.addEventListener("canplay", () => events.onReady?.());
    audio.addEventListener("play", () => {
      events.onStateChange?.("playing");
      emitProgress();
    });
    audio.addEventListener("pause", () => {
      events.onStateChange?.("paused");
      emitProgress();
    });
    audio.addEventListener("ended", () => {
      events.onStateChange?.("ended");
      events.onEnded?.();
    });
    audio.addEventListener("error", () => {
      events.onError?.("Não foi possível reproduzir este link de áudio.");
    });

    if (typeof window !== "undefined") {
      timerId = window.setInterval(emitProgress, 500);
    }

    return {
      load(url: string, startMs: number) {
        audio.src = url;
        audio.currentTime = Math.max(0, startMs / 1000);
        void audio.play().catch(() => {
          events.onError?.("autoplay-blocked");
        });
      },
      play() {
        void audio.play().catch(() => {
          events.onError?.("autoplay-blocked");
        });
      },
      pause() {
        audio.pause();
      },
      seek(ms: number) {
        audio.currentTime = Math.max(0, ms / 1000);
        emitProgress();
      },
      getPositionMs() {
        return Math.round((audio.currentTime || 0) * 1000);
      },
      setVolume(v: number) {
        audio.volume = Math.max(0, Math.min(1, v / 100));
      },
      destroy() {
        if (timerId !== null && typeof window !== "undefined") window.clearInterval(timerId);
        audio.pause();
        audio.src = "";
      },
    };
  }

  $effect(() => {
    const isRoomLocalAudio = Boolean(
      currentTrack && !isTogetherWidget && (currentTrack.provider === "test" || currentTrack.provider === "http"),
    );
    const canMountAdapter = Boolean(
      session &&
      currentTrack &&
      (isRoomLocalAudio || isTogetherWidget) &&
      !ludraMusicStore.localStopped &&
      hasConsent &&
      !waitingPerTrackClick &&
      !ludraMusicStore.controllingOtherTab,
    );
    if (!canMountAdapter) {
      if (adapter) destroyAdapter();
      return;
    }

    if (!session || !currentTrack || !providerSessionKey || !trackKey) return;
    if (!isRoomLocalAudio && !playerHost) return;
    const hostEl = playerHost ?? dockEl;
    if (!hostEl) return;

    if (adapter && mountedProviderKey === providerSessionKey) {
      if (loadedTrackKey !== trackKey) {
        loadedTrackKey = trackKey;
        trackLoadedAtMs = Date.now();
        lastSyncedPauseState = session.pausedAtMs !== null;
        prevProgressPos = 0;
        measuredBuffering = true;
        measuredPositionMs = 0;
        measuredUpdatedAt = 0;
        seekingMs = null;
        measuredPreview = false;
        pausedByOtherPlayer = false;
        localUserPaused = false;
        browserBlocked = false;
        widgetError = null;
        ludraMusicStore.currentWidgetError = null;
        wasPlayingBeforePause = false;
        const rawExpected = getSessionExpectedMs(session, Date.now());

        const startMs = rawExpected < 5000 ? 0 : rawExpected;
        const loadTarget =
          currentTrack.provider === "test"
            ? currentTrack.id
            : (currentTrack.embedUrl ?? currentTrack.canonicalUrl ?? currentTrack.id);
        if (adapter.loadTrack) {
          adapter.loadTrack(loadTarget, startMs);
        } else {
          adapter.load(loadTarget, startMs);
        }
        if (session.pausedAtMs !== null) {
          adapter.pause();
        }
      }
      return;
    }

    destroyAdapter();
    const provider = ALL_MUSIC_PROVIDERS.find((p) => p.id === currentTrack.provider);
    if (!provider?.createPlayer && currentTrack.provider !== "http") {
      widgetError = "Player indisponível para este serviço.";
      ludraMusicStore.currentWidgetError = widgetError;
      return;
    }

    mountedProviderKey = providerSessionKey;
    loadedTrackKey = trackKey;
    trackLoadedAtMs = Date.now();
    lastSyncedPauseState = session.pausedAtMs !== null;
    widgetLoading = true;
    widgetError = null;
    ludraMusicStore.currentWidgetError = null;
    measuredPaused = true;
    measuredBuffering = true;
    measuredPositionMs = 0;
    measuredDurationMs = 0;
    measuredPreview = false;
    browserBlocked = false;
    pausedByOtherPlayer = false;
    localUserPaused = session.pausedAtMs !== null;
    wasPlayingBeforePause = false;
    ludraMusicStore.previewOnlyWarning = false;
    ludraMusicStore.outOfSync = false;
    ludraMusicStore.localPositionAdvancing = false;

    prevProgressPos = 0;
    const adapterEvents: PlayerAdapterEvents = {
      onReady: () => {
        adapterReady = true;
        widgetLoading = false;
        widgetError = null;
        ludraMusicStore.currentWidgetError = null;
        if (
          (userClickedPlay || ludraMusicStore.listeningUnlocked || isRoomLocalAudio) &&
          (!isTogetherWidget || isAutomatic) &&
          session.pausedAtMs === null
        ) {
          adapter?.play();
        }
      },
      onEnded: () => ludraMusicStore.skipSession(session.id, { fromAutoEnd: true }),
      onError: (reason) => {
        widgetLoading = false;
        measuredBuffering = false;
        ludraMusicStore.localPositionAdvancing = false;
        if (reason === "autoplay-blocked") {
          browserBlocked = true;
          if (typeof document !== "undefined" && document.hidden) {
            originalDocTitle = document.title.startsWith("Clique para continuar") ? originalDocTitle : document.title;
            document.title = "Clique para continuar a música · Ludra";
          }
        } else {
          widgetError = reason || "Falha ao carregar o player oficial.";
          ludraMusicStore.currentWidgetError = widgetError;
        }
      },
      onPreviewOnly: (durMs) => {
        if (durMs && durMs <= 35_000) {
          measuredPreview = true;
          ludraMusicStore.previewOnlyWarning = true;
        }
      },
      onProgress: ({ positionMs, durationMs, isPaused, isBuffering }) => {
        widgetLoading = false;
        const advancing = !isPaused && positionMs > prevProgressPos;
        prevProgressPos = positionMs;
        measuredBuffering = Boolean(isBuffering);
        const pauseStateChanged = measuredPaused !== isPaused;
        const ignoreZeroReset =
          positionMs === 0 &&
          measuredPositionMs > 1500 &&
          (Boolean(isBuffering) || (isPaused && (session.pausedAtMs !== null || localUserPaused)));
        if (
          !ignoreZeroReset &&
          (pauseStateChanged || ludraMusicStore.musicPopoverOpen || Math.abs(measuredPositionMs - positionMs) >= 900)
        ) {
          measuredPositionMs = positionMs;
          measuredUpdatedAt = Date.now();
        }
        if (durationMs !== measuredDurationMs) {
          measuredDurationMs = durationMs;
        }
        if (measuredPaused !== isPaused) {
          measuredPaused = isPaused;
        }
        const nowPlaying = advancing || (!isPaused && positionMs > 0);
        if (ludraMusicStore.localPositionAdvancing !== nowPlaying) {
          ludraMusicStore.localPositionAdvancing = nowPlaying;
        }

        if (nowPlaying) {
          wasPlayingBeforePause = true;
          localUserPaused = false;
          browserBlocked = false;
          pausedByOtherPlayer = false;
          ludraMusicStore.outOfSync = false;
          if (durationMs > 3000) {
            ludraMusicStore.syncMeasuredTrackDuration(session.id, currentTrack.queueItemId, durationMs);
          }
        } else if (
          isPaused &&
          !isBuffering &&
          wasPlayingBeforePause &&
          session.pausedAtMs === null &&
          !localUserPaused
        ) {
          if (currentTrack.provider === "spotify") {
            pausedByOtherPlayer = true;
          } else {
            ludraMusicStore.outOfSync = true;
          }
        }
      },
      onStateChange: (st) => {
        if (st === "buffering") {
          measuredBuffering = true;
        } else if (st === "paused") {
          measuredBuffering = false;
          measuredPaused = true;
        } else if (st === "playing") {
          measuredBuffering = false;
          measuredPaused = false;
        }
      },
    };
    adapter =
      currentTrack.provider === "http"
        ? createDirectHttpAudioAdapter(adapterEvents)
        : provider!.createPlayer!(hostEl, adapterEvents);
    if (supportsVolume || isRoomLocalAudio) {
      adapter.setVolume(ludraMusicStore.localVolume);
    }
    const rawExpected = getSessionExpectedMs(session, Date.now());
    const startMs = rawExpected < 5000 ? 0 : rawExpected;
    const initialTarget =
      currentTrack.provider === "test"
        ? currentTrack.id
        : (currentTrack.embedUrl ?? currentTrack.canonicalUrl ?? currentTrack.id);
    adapter.load(initialTarget, startMs);
    if (session.pausedAtMs !== null) {
      adapter.pause();
    } else if (
      (userClickedPlay || ludraMusicStore.listeningUnlocked || isRoomLocalAudio) &&
      (!isTogetherWidget || isAutomatic)
    ) {
      adapter.play();
    }
  });

  $effect(() => {
    const vol = ludraMusicStore.localVolume;
    if (adapter && (supportsVolume || !isTogetherWidget)) {
      adapter.setVolume(vol);
    }
  });

  $effect(() => {
    void adapterReady;
    if (!adapter || !session || !currentTrack) return;
    if (isTogetherWidget && !isAutomatic) return;
    const isPausedBySession = session.pausedAtMs !== null;
    if (lastSyncedPauseState === isPausedBySession) return;
    lastSyncedPauseState = isPausedBySession;

    const canControl =
      !isTogetherWidget ||
      userClickedPlay ||
      ludraMusicStore.listeningUnlocked ||
      wasPlayingBeforePause ||
      ludraMusicStore.localPositionAdvancing;
    if (!canControl) return;

    if (isPausedBySession) {
      localUserPaused = true;
      if (!measuredPaused || !isTogetherWidget) {
        const currentPos = adapter.getPositionMs();
        if (currentPos > 0) {
          measuredPositionMs = currentPos;
          measuredUpdatedAt = Date.now();
        }
        measuredPaused = true;
        adapter.pause();
      }
    } else {
      localUserPaused = false;
      pausedByOtherPlayer = false;
      if (!isTogetherWidget || (measuredPaused && !measuredBuffering)) {
        adapter.play();
      }
    }
  });

  $effect(() => {
    if (!adapter || !session || !currentTrack || !isAutomatic) return;
    if (session.pausedAtMs !== null || measuredPaused || measuredBuffering) return;
    if (!ludraMusicStore.localPositionAdvancing) return;
    if (typeof document !== "undefined" && document.hidden) return;
    if (Date.now() - trackLoadedAtMs < 8000) return;
    if (session.participants.length <= 1) return;

    const driftLimit = isTogetherWidget ? 5000 : DRIFT_THRESHOLD_MS;
    if (shouldSeekDrift(expectedMs, adapter.getPositionMs(), lastSeekAt, nowTick, driftLimit)) {
      lastSeekAt = nowTick;
      adapter.seek(expectedMs);
    }
  });

  function handleUserPlayClick() {
    if (!currentTrack) return;
    if (isTogetherWidget && !hasConsent) {
      ludraMusicStore.requestServiceConsent(currentTrack.provider, currentTrack.providerLabel);
      return;
    }
    userClickedPlay = true;
    localUserPaused = false;
    browserBlocked = false;
    pausedByOtherPlayer = false;
    widgetError = null;
    ludraMusicStore.currentWidgetError = null;
    if (waitingPerTrackClick && trackKey) {
      perTrackStartedKey = trackKey;
    }
    ludraMusicStore.claimTabLeadership();
    ludraMusicStore.unlockListening();
    if (typeof document !== "undefined" && document.title.startsWith("Clique para continuar")) {
      document.title = originalDocTitle;
    }
    if (session && session.pausedAtMs !== null && isDj) {
      lastSyncedPauseState = false;
      ludraMusicStore.togglePauseSession(session.id);
    }
    adapter?.play();
  }

  function handlePlayPauseToggle() {
    if (!session) return;
    if (!isTogetherWidget) {
      const willResume = session.pausedAtMs !== null;
      localUserPaused = !willResume;
      if (isDj) {
        lastSyncedPauseState = !willResume;
        const currentPos = adapter ? adapter.getPositionMs() : displayPositionMs;
        ludraMusicStore.togglePauseSession(session.id, willResume ? undefined : currentPos);
      }
      if (willResume) adapter?.play();
      else adapter?.pause();
      return;
    }
    if (
      !isPlayingVisual ||
      ludraMusicStore.localStopped ||
      ludraMusicStore.controllingOtherTab ||
      pausedByOtherPlayer
    ) {
      handleUserPlayClick();
      return;
    }
    const currentPos = Math.max(displayPositionMs, adapter?.getPositionMs() ?? 0);
    localUserPaused = true;
    measuredPaused = true;
    measuredPositionMs = currentPos;
    measuredUpdatedAt = Date.now();
    if (isDj) {
      lastSyncedPauseState = true;
      ludraMusicStore.togglePauseSession(session.id, currentPos);
    }
    adapter?.pause();
  }

  function handleSeekPreview(ms: number) {
    seekingMs = Math.max(0, Math.min(displayDurationMs, Math.round(ms)));
  }

  function handleSeekCommit(ms: number) {
    if (!session) {
      seekingMs = null;
      return;
    }
    const clamped = Math.max(0, Math.min(displayDurationMs || ms, Math.round(ms)));
    seekingMs = null;
    measuredPositionMs = clamped;
    measuredUpdatedAt = Date.now();
    lastSeekAt = Date.now();
    adapter?.seek(clamped);
    if (isDj) {
      ludraMusicStore.seekSession(session.id, clamped);
    }
  }

  function formatMs(ms: number): string {
    const s = Math.max(0, Math.floor(ms / 1000));
    return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  }

  function skipOrVote() {
    if (!session) return;
    if (isDj) {
      ludraMusicStore.skipSession(session.id);
    } else {
      ludraMusicStore.voteSkipSession(session.id, userId);
    }
  }
</script>

<svelte:window onpointerdown={onWindowPointerDown} onkeydown={onWindowKeyDown} />

{#if session && currentTrack}
  {@const needsDirectEmbedClick = Boolean(
    ludraMusicStore.musicPopoverOpen && showOfficialEmbed && !widgetError && (browserBlocked || waitingPerTrackClick),
  )}
  {@const subtitleText =
    currentTrack.artist && currentTrack.artist.toLowerCase() !== currentTrack.providerLabel.toLowerCase()
      ? currentTrack.artist
      : currentTrack.providerLabel}
  <aside
    class="mdmini mdmini--sidebar"
    class:mdmini--open={ludraMusicStore.musicPopoverOpen}
    data-testid="music-dock"
    style:--mdmini-bottom={`${voiceBarHeight}px`}
    style:--mdmini-left={`${dockLeft}px`}
    style:--mdmini-width={`${dockWidth}px`}
    bind:this={dockEl}
    aria-label="Ludra Música na call"
  >
    <div class="sr-only" aria-live="polite">
      {#if currentTrack}
        {listenState}: {currentTrack.title} de {currentTrack.artist}
      {/if}
    </div>

    {#if ludraMusicStore.musicPopoverOpen}
      <div
        bind:this={drawerEl}
        class="mdmini__player"
        class:mdmini__player--with-fallback={needsDirectEmbedClick}
        data-testid="music-popover"
        role="dialog"
        aria-label={`Controles de ${currentTrack.title}`}
      >
        <div class="mdmini__phead">
          <TrackCover trackRef={currentTrack} size={40} rounded={6} decorative />
          <div class="mdmini__pmeta">
            <strong class="mdmini__ptitle" title={currentTrack.title}>{currentTrack.title}</strong>
            <span class="mdmini__partist" title={subtitleText}>{subtitleText}</span>
          </div>
          <button
            type="button"
            class="mdmini__pplay"
            data-testid="music-mini-play-btn"
            aria-label={isPlayingVisual ? "Pausar música" : "Tocar música"}
            title={isPlayingVisual ? "Pausar" : "Tocar"}
            onclick={handlePlayPauseToggle}
          >
            {#if isPlayingVisual}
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

        <div class="mdmini__seek-wrap">
          <input
            type="range"
            class="mdmini__seek"
            data-testid="music-mini-seek"
            min="0"
            max={Math.max(1000, displayDurationMs)}
            step="1000"
            value={displayPositionMs}
            disabled={displayDurationMs <= 0}
            aria-label="Linha do tempo da música"
            style:--seek-pct={`${progressPercent}%`}
            oninput={(e) => handleSeekPreview(Number((e.currentTarget as HTMLInputElement).value))}
            onchange={(e) => handleSeekCommit(Number((e.currentTarget as HTMLInputElement).value))}
          />
          <div class="mdmini__times" data-testid="music-mini-times">
            <span>{formatMs(displayPositionMs)}</span>
            <span>{displayDurationMs > 0 ? `-${formatMs(displayRemainingMs)}` : "AO VIVO"}</span>
          </div>
        </div>
      </div>
    {/if}

    {#if currentTrack && isTogetherWidget && showOfficialEmbed && !widgetError}
      <div
        bind:this={embedHostEl}
        class="mhost__embed-dock"
        class:mhost__embed-dock--open={needsDirectEmbedClick}
        data-testid="music-official-embed-host"
      >
        <div class="mhost__widget" class:mhost__widget--loading={widgetLoading} bind:this={playerHost}></div>
      </div>
    {/if}

    <div class="mdmini__slot" data-testid="music-dock-slot">
      <LudraTrackDock
        track={currentTrack}
        playing={isPlayingVisual}
        loading={false}
        onOpenPopover={() => (ludraMusicStore.musicPopoverOpen = !ludraMusicStore.musicPopoverOpen)}
      />
    </div>
  </aside>
{/if}

<style>
  .mdmini {
    position: fixed;
    left: var(--mdmini-left, 56px);
    bottom: var(--mdmini-bottom, 0px);
    width: var(--mdmini-width, 250px);
    padding: 0 16px 8px;
    background: transparent;
    border: 0;
    border-radius: 0;
    box-shadow: none;
    box-sizing: border-box;
    display: flex;
    align-items: center;
    z-index: 30;
  }

  .mdmini--open {
    z-index: 65;
  }

  .mdmini__slot {
    width: 100%;
    min-width: 0;
    display: flex;
    align-items: center;
  }

  .mdmini__player {
    position: absolute;
    left: 16px;
    right: 16px;
    bottom: calc(100% + 2px);
    padding: 10px;
    border-radius: 6px;
    background: #17171b;
    border: 1px solid var(--border-color, rgba(255, 255, 255, 0.08));
    display: flex;
    flex-direction: column;
    gap: 10px;
    box-sizing: border-box;
    z-index: 86;
  }

  .mdmini__player--with-fallback {
    bottom: calc(100% + 92px);
  }

  .mdmini__phead {
    display: flex;
    align-items: center;
    gap: 9px;
    min-width: 0;
  }

  .mdmini__pmeta {
    min-width: 0;
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .mdmini__ptitle {
    font-size: 13px;
    font-weight: 600;
    line-height: 1.25;
    color: var(--muted-color, #f0f1f7);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .mdmini__partist {
    font-size: 11px;
    line-height: 1.2;
    color: var(--subtle-color, #8e919b);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .mdmini__pplay {
    width: 30px;
    height: 30px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: var(--muted-color, #f0f1f7);
    color: var(--dark-background-color, #0d0d0d);
    display: grid;
    place-items: center;
    flex: none;
    cursor: pointer;
    transition:
      background 0.12s ease,
      transform 0.12s ease;
  }

  .mdmini__pplay:hover {
    background: var(--brand-color, #c77dff);
  }

  .mdmini__pplay:focus-visible,
  .mdmini__seek:focus-visible {
    outline: 1px solid var(--brand-color, #c77dff);
    outline-offset: 2px;
  }

  .mdmini__seek-wrap {
    display: flex;
    flex-direction: column;
    gap: 5px;
    width: 100%;
  }

  .mdmini__seek {
    -webkit-appearance: none;
    appearance: none;
    width: 100%;
    height: 6px;
    margin: 0;
    border-radius: 3px;
    background: linear-gradient(
      90deg,
      var(--brand-color, #c77dff) 0%,
      var(--brand-color, #c77dff) var(--seek-pct, 0%),
      rgba(255, 255, 255, 0.16) var(--seek-pct, 0%),
      rgba(255, 255, 255, 0.16) 100%
    );
    cursor: pointer;
  }

  .mdmini__seek:disabled {
    opacity: 0.45;
    cursor: default;
  }

  .mdmini__seek::-webkit-slider-thumb {
    -webkit-appearance: none;
    appearance: none;
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: var(--muted-color, #f0f1f7);
    border: 0;
    cursor: pointer;
    transition: transform 0.1s ease;
  }

  .mdmini__seek:hover::-webkit-slider-thumb {
    transform: scale(1.15);
  }

  .mdmini__seek::-moz-range-thumb {
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: var(--muted-color, #f0f1f7);
    border: 0;
    cursor: pointer;
  }

  .mdmini__times {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 11px;
    font-variant-numeric: tabular-nums;
    line-height: 1.1;
    color: var(--subtle-color, #8e919b);
  }

  .mhost__embed-dock {
    position: fixed;
    left: 56px;
    bottom: 0;
    width: 300px;
    height: 80px;
    opacity: 0.001;
    pointer-events: none;
    overflow: hidden;
    z-index: 0;
  }

  .mhost__embed-dock--open {
    position: absolute;
    left: 16px;
    bottom: calc(100% + 4px);
    width: 300px;
    height: 80px;
    opacity: 1;
    pointer-events: auto;
    z-index: 86;
    border-radius: 8px;
    border: 1px solid var(--border-color, rgba(255, 255, 255, 0.1));
    background: var(--dark-background-color, #0d0d0d);
    overflow: hidden;
  }

  .mhost__widget {
    width: 300px;
    height: 80px;
    overflow: hidden;
    background: var(--dark-background-color, #0d0d0d);
    line-height: 0;
  }

  .mhost__widget :global(iframe) {
    display: block;
    width: 300px;
    height: 80px;
    border: 0;
    border-radius: 8px;
  }

  .mhost__widget--loading {
    background: linear-gradient(90deg, #161621 25%, #1d1d2b 50%, #161621 75%);
    background-size: 200% 100%;
    animation: mdmini-shimmer 1.4s ease-in-out infinite;
    border-radius: 8px;
  }

  @keyframes mdmini-shimmer {
    0% {
      background-position: 200% 0;
    }
    100% {
      background-position: -200% 0;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .mhost__widget--loading,
    .mdmini__pplay,
    .mdmini__seek::-webkit-slider-thumb {
      animation: none;
      transition: none;
    }
  }

  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
  }

  @media (max-width: 768px) {
    .mdmini {
      left: 0;
      right: 0;
      width: auto;
      min-width: 240px;
    }
  }
</style>
