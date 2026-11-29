import { extractYouTubeVideoId } from "./content-guard";
import { buildProceduralTrackCoverSvg, preloadTrackCover } from "./cover-art";
import type {
  DetectedMusicRef,
  MusicProvider,
  MusicProviderId,
  PlayerAdapter,
  PlayerAdapterEvents,
  ResolvedMusicMeta,
} from "./types";

function cleanText(raw: string | undefined, maxLen = 120): string {
  if (!raw) return "";
  return raw
    .replace(/<[^>]*>/g, "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, maxLen);
}

function parseSafeHttpsUrl(raw: string): URL | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 512) return null;
  try {
    const u = new URL(trimmed);
    if (u.protocol !== "https:") return null;
    const h = u.hostname.toLowerCase();
    if (
      h === "localhost" ||
      h === "::1" ||
      h.endsWith(".local") ||
      /^127\./.test(h) ||
      /^10\./.test(h) ||
      /^192\.168\./.test(h) ||
      /^169\.254\./.test(h)
    ) {
      return null;
    }
    return u;
  } catch {
    return null;
  }
}

type OEmbedData = { title?: string; author_name?: string; thumbnail_url?: string };
type OEmbedResult = { ok: true; data: OEmbedData } | { ok: false; status: number };

const oEmbedResultCache = new Map<string, { at: number; result: OEmbedResult }>();
const oEmbedInFlight = new Map<string, Promise<OEmbedResult>>();
const OEMBED_CACHE_TTL_MS = 10 * 60 * 1000;

async function fetchOEmbedSafe(endpoint: string, timeoutMs = 2200): Promise<OEmbedResult> {
  if (typeof fetch === "undefined") return { ok: false, status: 0 };

  const cached = oEmbedResultCache.get(endpoint);
  if (cached && Date.now() - cached.at < OEMBED_CACHE_TTL_MS) {
    return cached.result;
  }

  const running = oEmbedInFlight.get(endpoint);
  if (running) return running;

  const task = (async (): Promise<OEmbedResult> => {
    try {
      const ctrl = new AbortController();
      const timer = typeof window !== "undefined" ? window.setTimeout(() => ctrl.abort(), timeoutMs) : null;
      const res = await fetch(endpoint, { signal: ctrl.signal });
      if (timer !== null) window.clearTimeout(timer);
      if (!res.ok) {
        const fail: OEmbedResult = { ok: false, status: res.status };
        if (res.status >= 400 && res.status < 500) {
          oEmbedResultCache.set(endpoint, { at: Date.now(), result: fail });
        }
        return fail;
      }
      const data = (await res.json()) as OEmbedData;
      const okRes: OEmbedResult = { ok: true, data };
      oEmbedResultCache.set(endpoint, { at: Date.now(), result: okRes });
      return okRes;
    } catch {
      return { ok: false, status: 0 };
    } finally {
      oEmbedInFlight.delete(endpoint);
    }
  })();

  oEmbedInFlight.set(endpoint, task);
  return task;
}

export const CC0_TWENTY_TRACKS: ResolvedMusicMeta[] = [
  ["cc0-01", "Sinal da Meia-Noite", "Ludra Audio Lab", "Lo-Fi", 96000, 82, [220, 261.63, 329.63, 293.66]],
  ["cc0-02", "Pulso do Lobby", "Ludra Audio Lab", "Synth", 112000, 108, [261.63, 329.63, 392, 440]],
  ["cc0-03", "Neblina Roxa", "Ludra Audio Lab", "Ambient", 128000, 72, [174.61, 220, 261.63, 329.63]],
  ["cc0-04", "Fase Bonus", "Ludra Audio Lab", "Chiptune", 84000, 126, [329.63, 392, 440, 523.25]],
  ["cc0-05", "Ultima Rodada", "Ludra Audio Lab", "Tatico", 90000, 118, [164.81, 196, 220, 246.94]],
  ["cc0-06", "Chuva na Janela", "Ludra Audio Lab", "Lo-Fi", 104000, 78, [196, 246.94, 293.66, 369.99]],
  ["cc0-07", "Horizonte Neon", "Ludra Audio Lab", "Synth", 115000, 112, [293.66, 369.99, 440, 587.33]],
  ["cc0-08", "Estacao Orbital", "Ludra Audio Lab", "Ambient", 132000, 68, [146.83, 220, 261.63, 293.66]],
  ["cc0-09", "Moeda Dourada", "Ludra Audio Lab", "Chiptune", 76000, 132, [392, 440, 523.25, 659.25]],
  ["cc0-10", "Zona Segura", "Ludra Audio Lab", "Tatico", 98000, 110, [196, 233.08, 293.66, 349.23]],
  ["cc0-11", "Cafe das Tres", "Ludra Audio Lab", "Lo-Fi", 94000, 80, [246.94, 293.66, 369.99, 329.63]],
  ["cc0-12", "Circuito Aberto", "Ludra Audio Lab", "Synth", 108000, 116, [220, 277.18, 329.63, 440]],
  ["cc0-13", "Brisa Polar", "Ludra Audio Lab", "Ambient", 124000, 70, [164.81, 246.94, 293.66, 329.63]],
  ["cc0-14", "Chefe Final", "Ludra Audio Lab", "Chiptune", 88000, 138, [220, 261.63, 311.13, 329.63]],
  ["cc0-15", "Ponto de Controle", "Ludra Audio Lab", "Tatico", 102000, 114, [174.61, 207.65, 261.63, 311.13]],
  ["cc0-16", "Fita Cassete", "Ludra Audio Lab", "Lo-Fi", 92000, 84, [207.65, 246.94, 311.13, 369.99]],
  ["cc0-17", "Onda Analogica", "Ludra Audio Lab", "Synth", 118000, 106, [261.63, 311.13, 392, 466.16]],
  ["cc0-18", "Noite Clara", "Ludra Audio Lab", "Ambient", 136000, 66, [130.81, 196, 246.94, 293.66]],
  ["cc0-19", "Salto Duplo", "Ludra Audio Lab", "Chiptune", 80000, 128, [349.23, 440, 523.25, 587.33]],
  ["cc0-20", "Retorno a Base", "Ludra Audio Lab", "Tatico", 100000, 104, [185, 220, 277.18, 329.63]],
].map(([id, title, artist, genre, durationMs, bpm, notes]) => ({
  provider: "test" as const,
  providerLabel: "TESTE CC0",
  id: id as string,
  title: title as string,
  artist: artist as string,
  genre: genre as string,
  coverUrl: buildProceduralTrackCoverSvg(id as string, "test"),
  durationMs: durationMs as number,
  canonicalUrl: "https://ludra.app/docs/music-sources#testprovider",
  licenseNote: "CC0 1.0 (Domínio Público) · Faixa original incluída no Ludra · Capa gerada pelo Ludra",
  cc0Notes: notes as number[],
  cc0Bpm: bpm as number,
}));

export async function playDeviceAudioTest(): Promise<{ ok: boolean; error?: string }> {
  if (typeof window === "undefined") return { ok: false, error: "Ambiente sem navegador." };
  try {
    const sampleRate = 22050;
    const totalSec = 0.75;
    const samples = Math.floor(sampleRate * totalSec);
    const buffer = new ArrayBuffer(44 + samples * 2);
    const view = new DataView(buffer);
    const writeStr = (off: number, s: string) => {
      for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
    };
    writeStr(0, "RIFF");
    view.setUint32(4, 36 + samples * 2, true);
    writeStr(8, "WAVEfmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, "data");
    view.setUint32(40, samples * 2, true);
    const notes = [440, 554.37, 659.25];
    for (let i = 0; i < samples; i++) {
      const noteIdx = Math.min(notes.length - 1, Math.floor((i / samples) * notes.length));
      const freq = notes[noteIdx];
      const env = Math.sin((Math.PI * i) / samples);
      const val = Math.sin((2 * Math.PI * freq * i) / sampleRate) * 0.25 * env;
      view.setInt16(44 + i * 2, Math.round(val * 32767), true);
    }
    const url = URL.createObjectURL(new Blob([buffer], { type: "audio/wav" }));
    const audio = new Audio(url);
    audio.volume = 0.7;
    await audio.play();
    audio.onended = () => URL.revokeObjectURL(url);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

interface SpotifyEmbedController {
  loadUri: (uri: string) => void;
  play: () => void;
  pause: () => void;
  resume: () => void;
  togglePlay: () => void;
  seek: (seconds: number) => void;
  destroy: () => void;
  addListener: (event: string, cb: (ev: { data?: Record<string, unknown> }) => void) => void;
}

interface SpotifyIFrameAPI {
  createController: (
    el: HTMLElement,
    opts: { uri: string; width?: string | number; height?: string | number; theme?: string },
    cb: (controller: SpotifyEmbedController) => void,
  ) => void;
}

let spotifyApiPromise: Promise<SpotifyIFrameAPI | null> | null = null;

function loadSpotifyIframeApi(): Promise<SpotifyIFrameAPI | null> {
  if (typeof window === "undefined" || typeof document === "undefined") return Promise.resolve(null);
  const w = window as unknown as {
    __ludraSpotifyApi?: SpotifyIFrameAPI;
    __ludraSpotifyApiReady?: boolean;
    onSpotifyIframeApiReady?: (api: SpotifyIFrameAPI) => void;
  };
  if (w.__ludraSpotifyApi) return Promise.resolve(w.__ludraSpotifyApi);
  if (spotifyApiPromise) return spotifyApiPromise;

  spotifyApiPromise = new Promise((resolve) => {
    let settled = false;
    const finish = (api: SpotifyIFrameAPI | null, scriptEl?: HTMLScriptElement) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      if (!api) {
        spotifyApiPromise = null;
        scriptEl?.remove();
      }
      resolve(api);
    };

    const timeout = window.setTimeout(() => finish(null), 5000);
    const prev = w.onSpotifyIframeApiReady;
    w.onSpotifyIframeApiReady = (api: SpotifyIFrameAPI) => {
      w.__ludraSpotifyApi = api;
      w.__ludraSpotifyApiReady = true;
      prev?.(api);
      finish(api);
    };

    if (!document.querySelector('script[src*="open.spotify.com/embed/iframe-api/v1"]')) {
      const s = document.createElement("script");
      s.src = "https://open.spotify.com/embed/iframe-api/v1";
      s.async = true;
      s.onerror = () => finish(null, s);
      document.head.appendChild(s);
    }
  });
  return spotifyApiPromise;
}

export function preloadSpotifyIframeApi(): void {
  void loadSpotifyIframeApi();
}

function spotifyUrlToUri(embedUrlOrUri: string): string {
  if (embedUrlOrUri.startsWith("spotify:")) return embedUrlOrUri;
  const m = /\/(?:embed\/)?(track|album|playlist|artist)\/([a-zA-Z0-9]{10,32})/.exec(embedUrlOrUri);
  return m ? `spotify:${m[1]}:${m[2]}` : embedUrlOrUri;
}

function createSpotifyIframeApiAdapter(container: HTMLElement, events: PlayerAdapterEvents): PlayerAdapter {
  let controller: SpotifyEmbedController | null = null;
  let controllerReady = false;
  let fallbackIframe: HTMLIFrameElement | null = null;
  let lastPositionMs = 0;
  let lastDurationMs = 0;
  let lastIsPaused = true;
  let lastIsBuffering = false;
  let destroyed = false;
  let pendingPlay = false;
  let playRequestedAt = 0;
  let pendingSeekMs = 0;
  let pendingSeekBaseAt = 0;
  let pendingSeekAttempts = 0;
  let lastSeekAttemptAt = 0;
  let maxObservedPosMs = 0;
  let endedDispatched = false;
  let hasStartedTrack = false;
  let pausedPositionMs = 0;
  let resumeGuardTargetMs = 0;
  let resumeGuardUntil = 0;
  let resumeSeekSettlingUntil = 0;
  let resumeSeekExpectedMs = 0;
  let pauseRequestedAt = 0;
  const PLAY_COOLDOWN_MS = 1200;

  const firePlayOnce = () => {
    if (!controller || !controllerReady || destroyed) {
      pendingPlay = true;
      return;
    }

    if (!lastIsPaused || lastIsBuffering) {
      pendingPlay = false;
      return;
    }
    const now = Date.now();
    if (now - playRequestedAt < PLAY_COOLDOWN_MS) {
      pendingPlay = false;
      return;
    }
    pendingPlay = false;
    pauseRequestedAt = 0;
    playRequestedAt = now;

    const resumePosMs = Math.max(pausedPositionMs, lastPositionMs);
    const shouldResume = hasStartedTrack && !endedDispatched;
    if (shouldResume && resumePosMs >= 1500) {
      resumeGuardTargetMs = resumePosMs;
      resumeGuardUntil = now + 4500;
    } else {
      resumeGuardTargetMs = 0;
      resumeGuardUntil = 0;
    }

    try {
      if (shouldResume) {
        if (typeof controller.resume === "function") {
          controller.resume();
        } else if (typeof controller.togglePlay === "function") {
          controller.togglePlay();
        } else {
          controller.play();
        }
      } else {
        controller.play();
      }
    } catch {
      resumeGuardTargetMs = 0;
      resumeGuardUntil = 0;
      events.onError?.("autoplay-blocked");
    }
  };

  const updateTelemetry = (patch: {
    controllerReady?: boolean;
    isPaused?: boolean | null;
    isBuffering?: boolean | null;
    positionMs?: number | null;
    durationMs?: number | null;
    positionAdvancing?: boolean;
  }) => {
    if (typeof window === "undefined") return;
    const w = window as unknown as { __ludraSpotifyTelemetry?: Record<string, unknown> };
    w.__ludraSpotifyTelemetry = { ...(w.__ludraSpotifyTelemetry ?? {}), ...patch };
  };

  const mountFallbackIframe = (embedUrl: string) => {
    container.innerHTML = "";
    const el = document.createElement("iframe");
    el.src = embedUrl;
    el.title = "Player oficial Spotify";
    el.loading = "eager";
    el.allow = "autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture";
    el.style.width = "100%";
    el.style.minWidth = "280px";
    el.style.height = "80px";
    el.style.border = "0";
    el.style.display = "block";
    container.appendChild(el);
    fallbackIframe = el;
    updateTelemetry({ controllerReady: false, isPaused: true, positionAdvancing: false });
    events.onReady?.();
    events.onStateChange?.("paused");
  };

  return {
    load(embedUrl: string, startMs: number) {
      container.innerHTML = "";
      lastPositionMs = 0;
      lastDurationMs = 0;
      lastIsPaused = true;
      lastIsBuffering = false;
      playRequestedAt = 0;

      pendingSeekMs = startMs >= 5000 ? startMs : 0;
      pendingSeekBaseAt = Date.now();
      pendingSeekAttempts = 0;
      lastSeekAttemptAt = 0;
      maxObservedPosMs = 0;
      endedDispatched = false;
      hasStartedTrack = false;
      pausedPositionMs = 0;
      resumeGuardTargetMs = 0;
      resumeGuardUntil = 0;
      resumeSeekSettlingUntil = 0;
      resumeSeekExpectedMs = 0;
      pauseRequestedAt = 0;
      const uri = spotifyUrlToUri(embedUrl);

      const mountTarget = document.createElement("div");
      mountTarget.style.width = "100%";
      mountTarget.style.minWidth = "280px";
      container.appendChild(mountTarget);

      void loadSpotifyIframeApi().then((api) => {
        if (destroyed) return;
        if (!api) {
          mountFallbackIframe(embedUrl);
          return;
        }
        try {
          api.createController(mountTarget, { uri, width: "100%", height: 80, theme: "dark" }, (ctrl) => {
            if (destroyed) {
              ctrl.destroy();
              return;
            }

            const createdIframe = container.querySelector("iframe");
            if (createdIframe) {
              createdIframe.loading = "eager";
              createdIframe.setAttribute("loading", "eager");
            }
            controller = ctrl;
            updateTelemetry({
              controllerReady: true,
              isPaused: true,
              positionMs: 0,
              durationMs: 0,
              positionAdvancing: false,
            });

            ctrl.addListener("ready", () => {
              if (destroyed) return;
              controllerReady = true;
              const targetMs = pendingSeekMs >= 5000 ? pendingSeekMs + Math.max(0, Date.now() - pendingSeekBaseAt) : 0;
              if (targetMs >= 5000) {
                try {
                  ctrl.seek(Math.floor(targetMs / 1000));
                } catch {}
              }
              events.onReady?.();
              if (pendingPlay) {
                firePlayOnce();
              }
            });

            ctrl.addListener("playback_update", (ev) => {
              if (destroyed) return;
              const d = ev.data ?? {};
              const isPaused = Boolean(d.isPaused);
              const isBuffering = Boolean(d.isBuffering);
              const positionMs = typeof d.position === "number" ? d.position : 0;
              const durationMs = typeof d.duration === "number" ? d.duration : 0;
              const nowMs = Date.now();

              if (pauseRequestedAt > 0) {
                if (isPaused) {
                  pauseRequestedAt = 0;
                } else if (nowMs - pauseRequestedAt < 450) {
                  if (positionMs > 0) {
                    lastPositionMs = positionMs;
                    pausedPositionMs = positionMs;
                  }
                  return;
                } else {
                  pauseRequestedAt = 0;
                }
              }

              if (!isPaused || positionMs > 0) {
                hasStartedTrack = true;
              }

              if (resumeGuardTargetMs > 0) {
                if (nowMs > resumeGuardUntil) {
                  resumeGuardTargetMs = 0;
                  resumeGuardUntil = 0;
                } else if (!isPaused && !isBuffering) {
                  if (positionMs >= resumeGuardTargetMs - 2500) {
                    resumeGuardTargetMs = 0;
                    resumeGuardUntil = 0;
                  } else if (positionMs < 1500 && resumeGuardTargetMs >= 2000) {
                    const targetSec = Math.floor(resumeGuardTargetMs / 1000);
                    const restoredMs = resumeGuardTargetMs;
                    resumeGuardTargetMs = 0;
                    resumeGuardUntil = 0;
                    resumeSeekExpectedMs = restoredMs;
                    resumeSeekSettlingUntil = nowMs + 1200;
                    lastPositionMs = restoredMs;
                    pausedPositionMs = restoredMs;
                    try {
                      ctrl.seek(targetSec);
                    } catch {}
                    return;
                  }
                }
              }

              if (resumeSeekSettlingUntil > 0) {
                if (nowMs > resumeSeekSettlingUntil || positionMs >= resumeSeekExpectedMs - 2500) {
                  resumeSeekSettlingUntil = 0;
                  resumeSeekExpectedMs = 0;
                } else if (positionMs < 1500) {
                  return;
                }
              }

              const effectivePositionMs =
                isBuffering && positionMs === 0 && resumeGuardTargetMs > 0 ? resumeGuardTargetMs : positionMs;
              const advancing = !isPaused && effectivePositionMs > lastPositionMs;

              if (!isPaused && !isBuffering && pendingSeekMs >= 5000) {
                const elapsed = Math.max(0, nowMs - pendingSeekBaseAt);
                const rawTargetMs = pendingSeekMs + elapsed;
                const clampedTargetMs = durationMs > 5000 ? Math.min(rawTargetMs, durationMs - 2000) : rawTargetMs;
                const drift = Math.abs(effectivePositionMs - clampedTargetMs);
                if (drift <= 3500 || clampedTargetMs < 5000) {
                  pendingSeekMs = 0;
                } else if (pendingSeekAttempts < 1 && nowMs - lastSeekAttemptAt >= 800) {
                  pendingSeekAttempts += 1;
                  lastSeekAttemptAt = nowMs;
                  try {
                    ctrl.seek(Math.floor(clampedTargetMs / 1000));
                  } catch {
                    pendingSeekMs = 0;
                  }
                  pendingSeekMs = 0;
                }
              }

              if (!isPaused && effectivePositionMs > maxObservedPosMs) {
                maxObservedPosMs = effectivePositionMs;
              }

              if (effectivePositionMs > 0) {
                pausedPositionMs = effectivePositionMs;
              }

              if (isPaused && !isBuffering && !lastIsPaused) {
                playRequestedAt = 0;
              }

              lastPositionMs = effectivePositionMs;
              lastDurationMs = durationMs;
              lastIsPaused = isPaused;
              lastIsBuffering = isBuffering;

              updateTelemetry({
                controllerReady: true,
                isPaused,
                isBuffering,
                positionMs: effectivePositionMs,
                durationMs,
                positionAdvancing: advancing,
              });

              events.onProgress?.({ positionMs: effectivePositionMs, durationMs, isPaused, isBuffering });
              events.onStateChange?.(isBuffering ? "buffering" : isPaused ? "paused" : "playing");

              if (durationMs > 0 && durationMs <= 35_000) {
                events.onPreviewOnly?.(durationMs);
              }

              if (
                !endedDispatched &&
                durationMs > 5000 &&
                isPaused &&
                maxObservedPosMs >= durationMs - 2500 &&
                (effectivePositionMs === 0 || effectivePositionMs >= durationMs - 1500)
              ) {
                endedDispatched = true;
                hasStartedTrack = false;
                pausedPositionMs = 0;
                resumeGuardTargetMs = 0;
                resumeGuardUntil = 0;
                events.onStateChange?.("ended");
                events.onEnded?.();
              }
            });
          });
        } catch {
          mountFallbackIframe(embedUrl);
        }
      });
    },
    loadTrack(embedUrl: string, startMs: number) {
      const uri = spotifyUrlToUri(embedUrl);
      lastPositionMs = 0;
      lastDurationMs = 0;
      lastIsPaused = true;
      lastIsBuffering = false;
      playRequestedAt = 0;

      pendingSeekMs = startMs >= 5000 ? startMs : 0;
      pendingSeekBaseAt = Date.now();
      pendingSeekAttempts = 0;
      lastSeekAttemptAt = 0;
      maxObservedPosMs = 0;
      endedDispatched = false;
      hasStartedTrack = false;
      pausedPositionMs = 0;
      resumeGuardTargetMs = 0;
      resumeGuardUntil = 0;
      resumeSeekSettlingUntil = 0;
      resumeSeekExpectedMs = 0;
      pauseRequestedAt = 0;
      if (controller) {
        try {
          controller.loadUri(uri);
          if (startMs >= 5000) {
            controller.seek(Math.floor(startMs / 1000));
          }
          firePlayOnce();
        } catch {
          events.onError?.("autoplay-blocked");
        }
      } else {
        this.load(embedUrl, startMs);
      }
    },
    play() {
      firePlayOnce();
    },
    pause() {
      pendingPlay = false;
      playRequestedAt = 0;
      resumeGuardTargetMs = 0;
      resumeGuardUntil = 0;
      resumeSeekSettlingUntil = 0;
      resumeSeekExpectedMs = 0;
      if (lastPositionMs > 0) {
        pausedPositionMs = lastPositionMs;
      }
      if (controller && !lastIsPaused) {
        lastIsPaused = true;
        pauseRequestedAt = Date.now();
        try {
          if (typeof controller.pause === "function") {
            controller.pause();
          } else if (typeof controller.togglePlay === "function") {
            controller.togglePlay();
          }
        } catch {}
      }
    },
    seek(ms: number) {
      const clampedMs = Math.max(0, ms);
      lastPositionMs = clampedMs;
      pausedPositionMs = clampedMs;
      resumeGuardTargetMs = 0;
      resumeGuardUntil = 0;
      resumeSeekSettlingUntil = 0;
      resumeSeekExpectedMs = 0;
      if (controller) {
        try {
          controller.seek(Math.floor(clampedMs / 1000));
        } catch {}
      }
    },
    getPositionMs() {
      return lastPositionMs;
    },
    setVolume() {},
    destroy() {
      destroyed = true;
      controllerReady = false;
      pendingPlay = false;
      lastIsBuffering = false;
      playRequestedAt = 0;
      hasStartedTrack = false;
      pausedPositionMs = 0;
      resumeGuardTargetMs = 0;
      resumeGuardUntil = 0;
      resumeSeekSettlingUntil = 0;
      resumeSeekExpectedMs = 0;
      pauseRequestedAt = 0;
      try {
        controller?.destroy();
      } catch {}
      controller = null;
      if (fallbackIframe?.parentNode) fallbackIframe.parentNode.removeChild(fallbackIframe);
      fallbackIframe = null;
    },
  };
}

function createOfficialIframeAdapter(
  provider: MusicProviderId,
  container: HTMLElement,
  events: PlayerAdapterEvents,
): PlayerAdapter {
  let iframe: HTMLIFrameElement | null = null;
  let playing = false;
  let clockMs = Date.now();
  let offsetMs = 0;

  return {
    load(embedUrl: string, startMs: number) {
      container.innerHTML = "";
      offsetMs = Math.max(0, startMs);
      clockMs = Date.now();
      playing = false;

      const el = document.createElement("iframe");
      el.src = embedUrl;
      el.title = `Player oficial ${provider}`;
      el.loading = "eager";
      el.allow =
        provider === "apple-music"
          ? "autoplay *; encrypted-media *; fullscreen *; clipboard-write"
          : "autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture";
      el.style.width = "100%";
      el.style.minWidth = "280px";
      el.style.border = "0";
      el.style.display = "block";
      if (provider === "deezer") {
        el.style.height = "120px";
      } else if (provider === "apple-music") {
        el.style.height = "175px";
      } else if (provider === "soundcloud") {
        el.style.height = "116px";
      } else if (provider === "mixcloud") {
        el.style.height = "60px";
      } else if (provider === "bandcamp") {
        el.style.height = "42px";
      } else {
        el.style.height = "80px";
      }

      el.onload = () => {
        events.onReady?.();

        events.onStateChange?.("paused");
      };
      container.appendChild(el);
      iframe = el;
    },
    play() {
      if (!playing) {
        playing = true;
        clockMs = Date.now();
        events.onStateChange?.("playing");
      }
    },
    pause() {
      if (playing) {
        offsetMs = this.getPositionMs();
        playing = false;
        events.onStateChange?.("paused");
      }
    },
    seek(ms: number) {
      offsetMs = Math.max(0, ms);
      clockMs = Date.now();
    },
    getPositionMs() {
      return playing ? offsetMs + (Date.now() - clockMs) : offsetMs;
    },
    setVolume() {},
    destroy() {
      playing = false;
      if (iframe?.parentNode) iframe.parentNode.removeChild(iframe);
      iframe = null;
    },
  };
}

interface YouTubePlayerInstance {
  loadVideoById: (opts: { videoId: string; startSeconds?: number } | string, startSeconds?: number) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  setVolume: (volume: number) => void;
  unMute?: () => void;
  getIframe?: () => HTMLIFrameElement;
  destroy: () => void;
}

interface YouTubeIFrameAPI {
  Player: new (
    element: HTMLElement,
    options: {
      width?: string | number;
      height?: string | number;
      videoId: string;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: () => void;
        onStateChange?: (ev: { data: number }) => void;
        onError?: (ev: { data: number }) => void;
      };
    },
  ) => YouTubePlayerInstance;
}

let youtubeApiPromise: Promise<YouTubeIFrameAPI | null> | null = null;

function loadYouTubeIframeApi(): Promise<YouTubeIFrameAPI | null> {
  if (typeof window === "undefined" || typeof document === "undefined") return Promise.resolve(null);
  const w = window as unknown as {
    __ludraYouTubeApi?: YouTubeIFrameAPI;
    YT?: YouTubeIFrameAPI;
    onYouTubeIframeAPIReady?: () => void;
  };
  if (w.__ludraYouTubeApi?.Player) return Promise.resolve(w.__ludraYouTubeApi);
  if (w.YT?.Player) return Promise.resolve(w.YT);
  if (youtubeApiPromise) return youtubeApiPromise;

  youtubeApiPromise = new Promise((resolve) => {
    let settled = false;
    const finish = (api: YouTubeIFrameAPI | null, scriptEl?: HTMLScriptElement) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      if (!api) {
        youtubeApiPromise = null;
        scriptEl?.remove();
      }
      resolve(api);
    };

    const timeout = window.setTimeout(() => {
      finish(w.__ludraYouTubeApi?.Player ? w.__ludraYouTubeApi : w.YT?.Player ? w.YT : null);
    }, 6000);

    const prev = w.onYouTubeIframeAPIReady;
    w.onYouTubeIframeAPIReady = () => {
      prev?.();
      finish(w.__ludraYouTubeApi?.Player ? w.__ludraYouTubeApi : w.YT?.Player ? w.YT : null);
    };

    if (!document.querySelector('script[src*="youtube.com/iframe_api"]')) {
      const s = document.createElement("script");
      s.src = "https://www.youtube.com/iframe_api";
      s.async = true;
      s.onerror = () => finish(null, s);
      document.head.appendChild(s);
    }
  });
  return youtubeApiPromise;
}

export function preloadYouTubeIframeApi(): void {
  void loadYouTubeIframeApi();
}

function youtubeUrlToVideoId(embedUrlOrId: string): string {
  const trimmed = embedUrlOrId.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
  try {
    const parsed = new URL(trimmed);
    const extracted = extractYouTubeVideoId(parsed);
    if (extracted) return extracted;
  } catch {}
  const m = /(?:embed\/|v=|youtu\.be\/|shorts\/|live\/)([a-zA-Z0-9_-]{11})/.exec(trimmed);
  return m ? m[1] : trimmed;
}

function createYouTubeIframeApiAdapter(container: HTMLElement, events: PlayerAdapterEvents): PlayerAdapter {
  let player: YouTubePlayerInstance | null = null;
  let playerReady = false;
  let activeVideoId: string | null = null;
  let destroyed = false;
  let pendingPlay = false;
  let pausedByUser = false;
  let pendingVolume = 75;
  let lastPositionMs = 0;
  let lastDurationMs = 0;
  let lastIsPaused = true;
  let lastIsBuffering = false;
  let endedDispatched = false;
  let progressTimer: number | null = null;
  let autoplayCheckTimer: number | null = null;
  let fallbackIframe: HTMLIFrameElement | null = null;

  const stopProgressPoll = () => {
    if (progressTimer !== null && typeof window !== "undefined") {
      window.clearInterval(progressTimer);
      progressTimer = null;
    }
  };

  const stopAutoplayCheck = () => {
    if (autoplayCheckTimer !== null && typeof window !== "undefined") {
      window.clearTimeout(autoplayCheckTimer);
      autoplayCheckTimer = null;
    }
  };

  const emitProgress = (overridePaused?: boolean, overrideBuffering?: boolean) => {
    if (destroyed) return;
    if (player && playerReady) {
      try {
        const curSec = Number(player.getCurrentTime?.() ?? 0);
        const durSec = Number(player.getDuration?.() ?? 0);
        if (Number.isFinite(curSec) && curSec >= 0) {
          const curMs = Math.round(curSec * 1000);
          if (!(curMs === 0 && lastPositionMs > 1500 && (overridePaused ?? lastIsPaused))) {
            lastPositionMs = curMs;
          }
        }
        if (Number.isFinite(durSec) && durSec > 0) {
          lastDurationMs = Math.round(durSec * 1000);
        }
      } catch {}
    }
    const isPaused = overridePaused ?? lastIsPaused;
    const isBuffering = overrideBuffering ?? lastIsBuffering;
    events.onProgress?.({
      positionMs: lastPositionMs,
      durationMs: lastDurationMs,
      isPaused,
      isBuffering,
    });
  };

  const startProgressPoll = () => {
    stopProgressPoll();
    if (typeof window === "undefined") return;
    progressTimer = window.setInterval(() => {
      if (!player || !playerReady || destroyed) return;
      emitProgress();
    }, 500);
  };

  const scheduleAutoplayGuard = () => {
    stopAutoplayCheck();
    if (typeof window === "undefined") return;
    autoplayCheckTimer = window.setTimeout(() => {
      autoplayCheckTimer = null;
      if (destroyed || pausedByUser || !player || !playerReady) return;
      try {
        const st = player.getPlayerState?.();

        if ((st === -1 || st === 5) && lastPositionMs === 0) {
          events.onError?.("autoplay-blocked");
        }
      } catch {}
    }, 3500);
  };

  const mountFallbackIframe = (videoId: string, startMs: number) => {
    if (destroyed) return;
    container.innerHTML = "";
    const el = document.createElement("iframe");
    const startSec = Math.max(0, Math.floor(startMs / 1000));
    el.src = `https://www.youtube.com/embed/${videoId}?autoplay=1&playsinline=1&rel=0&start=${startSec}`;
    el.title = "Player oficial YouTube";
    el.loading = "eager";
    el.allow = "autoplay; encrypted-media; picture-in-picture";
    el.style.width = "100%";
    el.style.height = "80px";
    el.style.border = "0";
    el.style.display = "block";
    el.onload = () => {
      events.onReady?.();
      events.onStateChange?.("paused");
    };
    container.appendChild(el);
    fallbackIframe = el;
  };

  return {
    load(embedUrlOrId: string, startMs: number) {
      const videoId = youtubeUrlToVideoId(embedUrlOrId);
      activeVideoId = videoId;
      const startSeconds = Math.max(0, Math.floor(startMs / 1000));
      lastPositionMs = startMs >= 5000 ? startMs : 0;
      lastDurationMs = 0;
      lastIsPaused = true;
      lastIsBuffering = true;
      endedDispatched = false;
      stopProgressPoll();
      stopAutoplayCheck();
      container.innerHTML = "";

      const mountNode = document.createElement("div");
      mountNode.style.width = "100%";
      mountNode.style.height = "80px";
      container.appendChild(mountNode);

      void loadYouTubeIframeApi().then((api) => {
        if (destroyed) return;
        if (!api?.Player) {
          mountFallbackIframe(videoId, startMs);
          return;
        }
        try {
          const origin =
            typeof window !== "undefined" && window.location?.origin && window.location.origin !== "null"
              ? window.location.origin
              : undefined;
          const playerVars: Record<string, string | number> = {
            autoplay: pendingPlay && !pausedByUser ? 1 : 0,
            controls: 1,
            disablekb: 1,
            enablejsapi: 1,
            fs: 0,
            iv_load_policy: 3,
            modestbranding: 1,
            playsinline: 1,
            rel: 0,
          };
          if (startSeconds >= 5) playerVars.start = startSeconds;
          if (origin) playerVars.origin = origin;

          player = new api.Player(mountNode, {
            width: "300",
            height: "80",
            videoId,
            playerVars,
            events: {
              onReady: () => {
                if (destroyed) return;
                playerReady = true;
                try {
                  const iframeEl = player?.getIframe?.();
                  if (iframeEl) {
                    iframeEl.setAttribute("allow", "autoplay; encrypted-media; picture-in-picture");
                  }
                  player?.setVolume(pendingVolume);
                  if (pendingVolume > 0) player?.unMute?.();
                } catch {}
                events.onReady?.();
                if (pausedByUser) {
                  lastIsPaused = true;
                  lastIsBuffering = false;
                  try {
                    player?.pauseVideo();
                  } catch {}
                  emitProgress(true, false);
                } else if (pendingPlay) {
                  pendingPlay = false;
                  try {
                    player?.playVideo();
                  } catch {
                    events.onError?.("autoplay-blocked");
                  }
                  scheduleAutoplayGuard();
                }
              },
              onStateChange: (ev) => {
                if (destroyed) return;
                const st = ev?.data;
                if (st === 1) {
                  stopAutoplayCheck();
                  pausedByUser = false;
                  lastIsPaused = false;
                  lastIsBuffering = false;
                  endedDispatched = false;
                  events.onStateChange?.("playing");
                  emitProgress(false, false);
                  startProgressPoll();
                } else if (st === 2) {
                  stopAutoplayCheck();
                  stopProgressPoll();
                  lastIsPaused = true;
                  lastIsBuffering = false;
                  events.onStateChange?.("paused");
                  emitProgress(true, false);
                } else if (st === 3) {
                  lastIsBuffering = true;
                  events.onStateChange?.("buffering");
                  emitProgress(lastIsPaused, true);
                } else if (st === 0) {
                  stopAutoplayCheck();
                  stopProgressPoll();
                  lastIsPaused = true;
                  lastIsBuffering = false;
                  if (!endedDispatched) {
                    endedDispatched = true;
                    events.onStateChange?.("ended");
                    events.onEnded?.();
                  }
                } else if (st === -1 || st === 5) {
                  lastIsPaused = true;
                  lastIsBuffering = false;
                  events.onStateChange?.("paused");
                }
              },
              onError: (ev) => {
                if (destroyed) return;
                stopAutoplayCheck();
                stopProgressPoll();
                const code = ev?.data;
                if (code === 101 || code === 150) {
                  events.onError?.("Esta música do YouTube tem incorporação bloqueada pelo autor.");
                } else if (code === 100) {
                  events.onError?.("Música do YouTube não encontrada ou privada.");
                } else {
                  events.onError?.("Não foi possível reproduzir essa música do YouTube.");
                }
              },
            },
          });
        } catch {
          mountFallbackIframe(videoId, startMs);
        }
      });
    },
    loadTrack(embedUrlOrId: string, startMs: number) {
      const videoId = youtubeUrlToVideoId(embedUrlOrId);
      const isSameVideo = activeVideoId !== null && videoId === activeVideoId;
      activeVideoId = videoId;
      const startSeconds = startMs >= 5000 ? Math.floor(startMs / 1000) : 0;
      lastPositionMs = startSeconds * 1000;
      if (!isSameVideo) {
        lastDurationMs = 0;
      }
      lastIsPaused = true;
      lastIsBuffering = true;
      endedDispatched = false;
      pausedByUser = false;
      stopProgressPoll();
      stopAutoplayCheck();
      if (player && playerReady) {
        try {
          const state = player.getPlayerState?.();
          if (isSameVideo && state !== -1) {
            player.seekTo(startSeconds, true);
            player.playVideo();
          } else {
            player.loadVideoById({ videoId, startSeconds });
          }
          scheduleAutoplayGuard();
        } catch {
          events.onError?.("autoplay-blocked");
        }
      } else {
        this.load(embedUrlOrId, startMs);
      }
    },
    play() {
      pausedByUser = false;
      if (!player || !playerReady || destroyed) {
        pendingPlay = true;
        return;
      }
      pendingPlay = false;
      try {
        player.playVideo();
        scheduleAutoplayGuard();
      } catch {
        events.onError?.("autoplay-blocked");
      }
    },
    pause() {
      pendingPlay = false;
      pausedByUser = true;
      stopAutoplayCheck();
      stopProgressPoll();
      if (player && playerReady && !destroyed) {
        try {
          const curSec = Number(player.getCurrentTime?.() ?? 0);
          if (Number.isFinite(curSec) && curSec > 0) {
            lastPositionMs = Math.round(curSec * 1000);
          }
          player.pauseVideo();
        } catch {}
      }
      lastIsPaused = true;
      lastIsBuffering = false;
      events.onStateChange?.("paused");
      emitProgress(true, false);
    },
    seek(ms: number) {
      const clampedMs = Math.max(0, ms);
      lastPositionMs = clampedMs;
      if (player && playerReady && !destroyed) {
        try {
          player.seekTo(clampedMs / 1000, true);
        } catch {}
      }
      emitProgress();
    },
    getPositionMs() {
      if (player && playerReady && !destroyed && !lastIsPaused) {
        try {
          const curSec = Number(player.getCurrentTime?.() ?? 0);
          if (Number.isFinite(curSec) && curSec >= 0) {
            lastPositionMs = Math.round(curSec * 1000);
          }
        } catch {}
      }
      return lastPositionMs;
    },
    setVolume(v: number) {
      pendingVolume = Math.max(0, Math.min(100, Math.round(v)));
      if (player && playerReady && !destroyed) {
        try {
          player.setVolume(pendingVolume);
          if (pendingVolume > 0) player.unMute?.();
        } catch {}
      }
    },
    destroy() {
      destroyed = true;
      playerReady = false;
      activeVideoId = null;
      pendingPlay = false;
      stopProgressPoll();
      stopAutoplayCheck();
      try {
        player?.destroy();
      } catch {}
      player = null;
      if (fallbackIframe?.parentNode) fallbackIframe.parentNode.removeChild(fallbackIframe);
      fallbackIframe = null;
    },
  };
}

export const YouTubeEmbedProvider: MusicProvider = {
  id: "youtube",
  label: "YOUTUBE",
  available: true,
  remoteControl: "automatic",
  duckingAllowed: false,
  supportsVolume: true,
  mode: () => "together",
  detect(raw) {
    const u = parseSafeHttpsUrl(raw);
    if (!u) return null;
    const videoId = extractYouTubeVideoId(u);
    if (!videoId) return null;
    return {
      provider: "youtube",
      id: videoId,
      kind: "track",
      canonicalUrl: `https://www.youtube.com/watch?v=${videoId}`,
      embedUrl: `https://www.youtube.com/embed/${videoId}?enablejsapi=1&playsinline=1&rel=0`,
    };
  },
  async resolve(ref) {
    const fallbackThumb = `https://i.ytimg.com/vi/${ref.id}/hqdefault.jpg`;
    preloadTrackCover(fallbackThumb);
    const oeRes = await fetchOEmbedSafe(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(ref.canonicalUrl)}&format=json`,
    );
    if (!oeRes.ok && oeRes.status >= 400 && oeRes.status < 500) {
      throw new Error("Não foi possível carregar essa música do YouTube");
    }
    const oe = oeRes.ok ? oeRes.data : null;
    const coverUrl = oe?.thumbnail_url || fallbackThumb;
    preloadTrackCover(coverUrl);
    const rawArtist = cleanText(oe?.author_name, 80).replace(/\s*-\s*Topic$/i, "");
    return {
      provider: "youtube",
      providerLabel: "YOUTUBE",
      id: ref.id,
      title: cleanText(oe?.title) || `Música do YouTube (${ref.id})`,
      artist: rawArtist || "YouTube",
      coverUrl,
      durationMs: 210_000,
      canonicalUrl: ref.canonicalUrl,
      embedUrl: ref.embedUrl,
      remoteControl: "automatic",
      duckingAllowed: false,
      supportsVolume: true,
      licenseNote: "YouTube IFrame Player oficial",
    };
  },
  createPlayer: (c, e) => createYouTubeIframeApiAdapter(c, e),
};

export const SpotifyEmbedProvider: MusicProvider = {
  id: "spotify",
  label: "SPOTIFY",
  available: true,
  remoteControl: "automatic",
  duckingAllowed: false,
  mode: () => "together",
  detect(raw) {
    const u = parseSafeHttpsUrl(raw);
    if (!u) return null;
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    if (host !== "open.spotify.com" && host !== "play.spotify.com") return null;
    const m = /^\/(?:intl-[a-z-]+\/)?(track|album|playlist|artist)\/([a-zA-Z0-9]{10,32})/.exec(u.pathname);
    if (!m) return null;
    return {
      provider: "spotify",
      id: m[2],
      kind: "track",
      canonicalUrl: `https://open.spotify.com/${m[1]}/${m[2]}`,
      embedUrl: `https://open.spotify.com/embed/${m[1]}/${m[2]}?theme=0`,
    };
  },
  async resolve(ref) {
    const oeRes = await fetchOEmbedSafe(`https://open.spotify.com/oembed?url=${encodeURIComponent(ref.canonicalUrl)}`);
    if (!oeRes.ok && oeRes.status >= 400 && oeRes.status < 500) {
      throw new Error("Não foi possível carregar essa faixa do Spotify");
    }
    const oe = oeRes.ok ? oeRes.data : null;
    if (oe?.thumbnail_url) {
      preloadTrackCover(oe.thumbnail_url);
    }
    return {
      provider: "spotify",
      providerLabel: "SPOTIFY",
      id: ref.id,
      title: cleanText(oe?.title) || `Faixa Spotify (${ref.id.slice(0, 8)})`,
      artist: cleanText(oe?.author_name, 80) || "Spotify",
      coverUrl: oe?.thumbnail_url || "",
      durationMs: 195_000,
      canonicalUrl: ref.canonicalUrl,
      embedUrl: ref.embedUrl,
      remoteControl: "automatic",
      duckingAllowed: false,
      supportsVolume: false,
      licenseNote: "Spotify Embed oficial · Premium toca inteira, demais contas ouvem prévia de 30 s",
    };
  },
  createPlayer: (c, e) => createSpotifyIframeApiAdapter(c, e),
};

export const AppleMusicEmbedProvider: MusicProvider = {
  id: "apple-music",
  label: "APPLE MUSIC",
  available: true,
  remoteControl: "per-track",
  duckingAllowed: false,
  mode: () => "together",
  detect(raw) {
    const u = parseSafeHttpsUrl(raw);
    if (!u) return null;
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    if (host !== "music.apple.com" && host !== "embed.music.apple.com") return null;
    if (!/^\/[a-z]{2}\/(album|song|playlist)\//i.test(u.pathname)) return null;
    const id = `${u.pathname}${u.search}`;
    return {
      provider: "apple-music",
      id,
      kind: "track",
      canonicalUrl: `https://music.apple.com${id}`,
      embedUrl: `https://embed.music.apple.com${id}`,
    };
  },
  async resolve(ref) {
    const slug = decodeURIComponent(ref.id.split("/")[3] ?? "Apple Music").replace(/-/g, " ");
    return {
      provider: "apple-music",
      providerLabel: "APPLE MUSIC",
      id: ref.id,
      title: cleanText(slug) || "Faixa Apple Music",
      artist: "Apple Music",
      coverUrl: "",
      durationMs: 200_000,
      canonicalUrl: ref.canonicalUrl,
      embedUrl: ref.embedUrl,
      remoteControl: "per-track",
      duckingAllowed: false,
      licenseNote: "Apple Music Embed oficial · assinatura ativa exigida para faixa inteira",
    };
  },
  createPlayer: (c, e) => createOfficialIframeAdapter("apple-music", c, e),
};

export const SoundCloudWidgetProvider: MusicProvider = {
  id: "soundcloud",
  label: "SOUNDCLOUD",
  available: true,
  remoteControl: "automatic",
  duckingAllowed: false,
  mode: () => "together",
  detect(raw) {
    const u = parseSafeHttpsUrl(raw);
    if (!u) return null;
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    if (host !== "soundcloud.com" && host !== "m.soundcloud.com") return null;
    const parts = u.pathname.split("/").filter(Boolean);
    if (parts.length < 2) return null;
    const canonical = `https://soundcloud.com/${parts[0]}/${parts[1]}`;
    return {
      provider: "soundcloud",
      id: `${parts[0]}/${parts[1]}`,
      kind: "track",
      canonicalUrl: canonical,
      embedUrl: `https://w.soundcloud.com/player/?url=${encodeURIComponent(canonical)}&color=%238b5cf6&hide_related=true&show_teaser=false`,
    };
  },
  async resolve(ref) {
    const oeRes = await fetchOEmbedSafe(
      `https://soundcloud.com/oembed?format=json&url=${encodeURIComponent(ref.canonicalUrl)}`,
    );
    const oe = oeRes.ok ? oeRes.data : null;
    if (oe?.thumbnail_url) {
      preloadTrackCover(oe.thumbnail_url);
    }
    return {
      provider: "soundcloud",
      providerLabel: "SOUNDCLOUD",
      id: ref.id,
      title: cleanText(oe?.title) || ref.id.split("/")[1].replace(/-/g, " "),
      artist: cleanText(oe?.author_name, 80) || ref.id.split("/")[0],
      coverUrl: oe?.thumbnail_url || "",
      durationMs: 185_000,
      canonicalUrl: ref.canonicalUrl,
      embedUrl: ref.embedUrl,
      remoteControl: "automatic",
      duckingAllowed: false,
      licenseNote: "SoundCloud HTML5 Widget oficial",
    };
  },
  createPlayer: (c, e) => createOfficialIframeAdapter("soundcloud", c, e),
};

export const DeezerWidgetProvider: MusicProvider = {
  id: "deezer",
  label: "DEEZER",
  available: true,
  remoteControl: "per-track",
  duckingAllowed: false,
  mode: () => "together",
  detect(raw) {
    const u = parseSafeHttpsUrl(raw);
    if (!u) return null;
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    if (host !== "deezer.com") return null;
    const m = /^\/(?:[a-z]{2}\/)?(track|album|playlist|artist)\/(\d{4,16})/.exec(u.pathname);
    if (!m) return null;
    return {
      provider: "deezer",
      id: m[2],
      kind: "track",
      canonicalUrl: `https://www.deezer.com/${m[1]}/${m[2]}`,
      embedUrl: `https://widget.deezer.com/widget/dark/${m[1]}/${m[2]}`,
    };
  },
  async resolve(ref) {
    return {
      provider: "deezer",
      providerLabel: "DEEZER",
      id: ref.id,
      title: `Música Deezer #${ref.id}`,
      artist: "Deezer",
      coverUrl: "",
      durationMs: 180_000,
      canonicalUrl: ref.canonicalUrl,
      embedUrl: ref.embedUrl,
      remoteControl: "per-track",
      duckingAllowed: false,
      licenseNote: "Deezer Widget oficial · prévia de 30 s sem conta elegível",
    };
  },
  createPlayer: (c, e) => createOfficialIframeAdapter("deezer", c, e),
};

export const MixcloudWidgetProvider: MusicProvider = {
  id: "mixcloud",
  label: "MIXCLOUD",
  available: true,
  remoteControl: "per-track",
  duckingAllowed: false,
  mode: () => "together",
  detect(raw) {
    const u = parseSafeHttpsUrl(raw);
    if (!u) return null;
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    if (host !== "mixcloud.com") return null;
    const parts = u.pathname.split("/").filter(Boolean);
    if (parts.length < 2 || parts[0] === "live") return null;
    const feed = `/${parts[0]}/${parts[1]}/`;
    return {
      provider: "mixcloud",
      id: feed,
      kind: "mix",
      canonicalUrl: `https://www.mixcloud.com${feed}`,
      embedUrl: `https://www.mixcloud.com/widget/iframe/?hide_cover=1&mini=1&feed=${encodeURIComponent(feed)}`,
    };
  },
  async resolve(ref) {
    const parts = ref.id.split("/").filter(Boolean);
    return {
      provider: "mixcloud",
      providerLabel: "MIXCLOUD",
      id: ref.id,
      title: cleanText(parts[1]?.replace(/-/g, " ")) || "Set Mixcloud",
      artist: cleanText(parts[0], 80) || "Mixcloud",
      coverUrl: "",
      durationMs: 1800_000,
      canonicalUrl: ref.canonicalUrl,
      embedUrl: ref.embedUrl,
      remoteControl: "per-track",
      duckingAllowed: false,
      licenseNote: "Mixcloud Widget oficial (sets/mixes sob demanda)",
    };
  },
  createPlayer: (c, e) => createOfficialIframeAdapter("mixcloud", c, e),
};

export const BandcampEmbedProvider: MusicProvider = {
  id: "bandcamp",
  label: "BANDCAMP",
  available: true,
  remoteControl: "per-track",
  duckingAllowed: false,
  mode: () => "together",
  detect(raw) {
    const u = parseSafeHttpsUrl(raw);
    if (!u) return null;
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    if (host !== "bandcamp.com" || !u.pathname.startsWith("/EmbeddedPlayer/")) return null;
    return {
      provider: "bandcamp",
      id: u.pathname,
      kind: "track",
      canonicalUrl: u.toString(),
      embedUrl: u.toString(),
    };
  },
  async resolve(ref) {
    return {
      provider: "bandcamp",
      providerLabel: "BANDCAMP",
      id: ref.id,
      title: "Faixa / Álbum Bandcamp",
      artist: "Bandcamp",
      coverUrl: "",
      durationMs: 200_000,
      canonicalUrl: ref.canonicalUrl,
      embedUrl: ref.embedUrl,
      licenseNote: "Bandcamp EmbeddedPlayer oficial",
    };
  },
  createPlayer: (c, e) => createOfficialIframeAdapter("bandcamp", c, e),
};

let sharedAudioCtx: AudioContext | null = null;

export function primeBrowserAudio(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const AudioCtx =
    window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  try {
    sharedAudioCtx = sharedAudioCtx ?? new AudioCtx();
    if (sharedAudioCtx.state === "suspended") {
      void sharedAudioCtx.resume();
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

export const TestCc0Provider: MusicProvider = {
  id: "test",
  label: "FAIXA DE TESTE",
  available: true,
  mode: () => "room",
  detect(raw) {
    const q = raw.trim().toLowerCase();
    if (!q || /^https?:\/\//i.test(q) || /^spotify:/i.test(q) || q.includes("spotify.com")) return null;

    if (q === "teste" || q === "test" || q === "cc0") {
      const first = CC0_TWENTY_TRACKS[0];
      return { provider: "test", id: first.id, kind: "track", canonicalUrl: first.canonicalUrl };
    }
    const cleanQ = q.startsWith("teste ") ? q.slice(6).trim() : q;
    const found = CC0_TWENTY_TRACKS.find(
      (t) =>
        t.id.toLowerCase() === cleanQ ||
        t.title.toLowerCase() === cleanQ ||
        (q.startsWith("teste ") &&
          (t.title.toLowerCase().includes(cleanQ) || (t.genre?.toLowerCase().includes(cleanQ) ?? false))),
    );
    if (!found) return null;
    return { provider: "test", id: found.id, kind: "track", canonicalUrl: found.canonicalUrl };
  },
  async resolve(ref) {
    return CC0_TWENTY_TRACKS.find((t) => t.id === ref.id) ?? CC0_TWENTY_TRACKS[0];
  },
  createPlayer(_container, events) {
    let ctx: AudioContext | null = null;
    let timer: number | null = null;
    let playing = false;
    let offsetMs = 0;
    let clockMs = Date.now();
    let volume = 0.4;
    let activeTrack: ResolvedMusicMeta | null = null;
    let step = 0;

    const stopAudio = () => {
      if (timer !== null && typeof window !== "undefined") {
        window.clearInterval(timer);
        timer = null;
      }
    };

    const tick = () => {
      if (!ctx || !activeTrack?.cc0Notes?.length) return;
      const pos = playing ? offsetMs + (Date.now() - clockMs) : offsetMs;
      events.onProgress?.({
        positionMs: Math.min(pos, activeTrack.durationMs),
        durationMs: activeTrack.durationMs,
        isPaused: !playing,
        isBuffering: false,
      });
      if (pos >= activeTrack.durationMs) {
        stopAudio();
        playing = false;
        events.onStateChange?.("ended");
        events.onEnded?.();
        return;
      }
      const freq = activeTrack.cc0Notes[step % activeTrack.cc0Notes.length];
      step += 1;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = activeTrack.genre === "Chiptune" ? "square" : "triangle";
      osc.frequency.setValueAtTime(freq, now);
      const vol = Math.max(0.001, Math.min(0.28, volume * 0.42));
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(vol, now + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.45);
    };

    const startAudio = () => {
      stopAudio();
      if (typeof window === "undefined" || !activeTrack) return;
      try {
        ctx = ctx ?? primeBrowserAudio();
        if (!ctx) return;
        if (ctx.state === "suspended") void ctx.resume();
        const stepMs = Math.max(240, Math.round(60_000 / (activeTrack.cc0Bpm ?? 90)));
        tick();
        timer = window.setInterval(tick, stepMs);
      } catch {}
    };

    return {
      load(id: string, startMs: number) {
        activeTrack = CC0_TWENTY_TRACKS.find((t) => t.id === id) ?? CC0_TWENTY_TRACKS[0];
        offsetMs = Math.max(0, startMs);
        clockMs = Date.now();
        playing = true;
        step = Math.floor(startMs / 500);
        startAudio();
        events.onReady?.();
        events.onStateChange?.("playing");
        events.onProgress?.({
          positionMs: offsetMs,
          durationMs: activeTrack.durationMs,
          isPaused: false,
          isBuffering: false,
        });
      },
      play() {
        if (!playing) {
          playing = true;
          clockMs = Date.now();
          startAudio();
          events.onStateChange?.("playing");
          events.onProgress?.({
            positionMs: offsetMs,
            durationMs: activeTrack?.durationMs ?? 0,
            isPaused: false,
            isBuffering: false,
          });
        }
      },
      pause() {
        if (playing) {
          offsetMs = this.getPositionMs();
          playing = false;
          stopAudio();
          events.onStateChange?.("paused");
          events.onProgress?.({
            positionMs: offsetMs,
            durationMs: activeTrack?.durationMs ?? 0,
            isPaused: true,
            isBuffering: false,
          });
        }
      },
      seek(ms: number) {
        offsetMs = Math.max(0, ms);
        clockMs = Date.now();
        step = Math.floor(offsetMs / 500);
        events.onProgress?.({
          positionMs: offsetMs,
          durationMs: activeTrack?.durationMs ?? 0,
          isPaused: !playing,
          isBuffering: false,
        });
      },
      getPositionMs() {
        return playing ? offsetMs + (Date.now() - clockMs) : offsetMs;
      },
      setVolume(v: number) {
        volume = Math.max(0, Math.min(1, v / 100));
      },
      destroy() {
        playing = false;
        stopAudio();
      },
    };
  },
};

export const LicensedProvider: MusicProvider = {
  id: "licensed",
  label: "CATÁLOGO LICENCIADO",
  available: false,
  mode: () => "room",
  detect: () => null,
  async resolve() {
    throw new Error("Catálogo licenciado pendente de contrato comercial (Fase 3).");
  },
};

export const ALL_MUSIC_PROVIDERS: MusicProvider[] = [
  YouTubeEmbedProvider,
  SpotifyEmbedProvider,
  AppleMusicEmbedProvider,
  SoundCloudWidgetProvider,
  DeezerWidgetProvider,
  MixcloudWidgetProvider,
  BandcampEmbedProvider,
  TestCc0Provider,
];

export function searchTestCatalog(query: string): ResolvedMusicMeta[] {
  const q = query.trim().toLowerCase();
  if (!q) return CC0_TWENTY_TRACKS.slice(0, 5);
  return CC0_TWENTY_TRACKS.filter(
    (t) => t.title.toLowerCase().includes(q) || (t.genre?.toLowerCase().includes(q) ?? false) || t.id.includes(q),
  ).slice(0, 6);
}

export type ProviderRouteResult =
  { ok: true; provider: MusicProvider; ref: DetectedMusicRef } | { ok: false; error: string };

export function detectAndRouteProvider(raw: string, enabledMap: Record<string, boolean> = {}): ProviderRouteResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return {
      ok: false,
      error: "Informe um link de música do YouTube (ex.: https://www.youtube.com/watch?v=...) ou busque uma faixa.",
    };
  }

  if (/^https?:\/\//i.test(trimmed)) {
    const u = parseSafeHttpsUrl(trimmed);
    if (!u) {
      return { ok: false, error: "Link inválido ou não seguro. Use um link HTTPS público." };
    }
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    if (host === "tidal.com" || host.endsWith(".tidal.com")) {
      return {
        ok: false,
        error: "Tidal está indisponível por política de uso. Cole um link de música do YouTube.",
      };
    }
  }

  for (const provider of ALL_MUSIC_PROVIDERS) {
    const ref = provider.detect(trimmed);
    if (!ref) continue;
    if (enabledMap[provider.id] === false) {
      return {
        ok: false,
        error: `A fonte ${provider.label} foi desativada nas configurações.`,
      };
    }
    return { ok: true, provider, ref };
  }

  return {
    ok: false,
    error: "Link não reconhecido. Cole um link de música do YouTube (youtube.com/watch?v=... ou youtu.be/...).",
  };
}
