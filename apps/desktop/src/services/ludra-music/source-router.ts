import { classifyMusicContent } from "./content-guard";
import { buildProceduralTrackCoverSvg } from "./cover-art";
import {
  CC0_TWENTY_TRACKS,
  detectAndRouteProvider,
  preloadSpotifyIframeApi,
  preloadYouTubeIframeApi,
} from "./providers";
import type { DetectedMusicRef, MusicProviderId, MusicRemoteControlMode, ResolvedMusicMeta } from "./types";

export interface AllowedRadioStation {
  id: string;
  title: string;
  artist: string;
  genre: string;
  streamUrl: string;
  licenseNote: string;
}

export const CALL_ALLOWED_RADIOS: AllowedRadioStation[] = [
  {
    id: "radio-lofi-cc0",
    title: "Rádio Ludra Lo-Fi (CC0)",
    artist: "Curadoria Livre Ludra",
    genre: "Lo-Fi",
    streamUrl: "https://streams.ludra.app/cc0/lofi.ogg",
    licenseNote: "Domínio Público (CC0) · Retransmissão permitida na call",
  },
  {
    id: "radio-synth-cc0",
    title: "Rádio Ludra Synthwave (CC0)",
    artist: "Curadoria Livre Ludra",
    genre: "Synthwave",
    streamUrl: "https://streams.ludra.app/cc0/synthwave.ogg",
    licenseNote: "Domínio Público (CC0) · Retransmissão permitida na call",
  },
  {
    id: "radio-ambient-cc0",
    title: "Rádio Ludra Focus Ambient (CC0)",
    artist: "Curadoria Livre Ludra",
    genre: "Ambient",
    streamUrl: "https://streams.ludra.app/cc0/ambient.ogg",
    licenseNote: "Domínio Público (CC0) · Retransmissão permitida na call",
  },
];

const DIRECT_AUDIO_EXT_RE = /\.(mp3|ogg|oga|opus|flac|wav|m4a|aac)(\?.*)?$/i;
const PRIVATE_HOST_RE =
  /^(localhost|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+|::1|\[::1\]|0\.0\.0\.0)$/i;

export const TOGETHER_AUDIO_PROVIDERS = new Set<MusicProviderId>([
  "youtube",
  "spotify",
  "apple-music",
  "soundcloud",
  "deezer",
  "mixcloud",
  "bandcamp",
]);

export type SourceRouteResult =
  | {
      ok: true;
      mode: "room" | "together";
      callAllowed: boolean;
      providerId: MusicProviderId;
      providerLabel: string;
      remoteControl: MusicRemoteControlMode;
      duckingAllowed: boolean;
      ref: DetectedMusicRef;
      meta: ResolvedMusicMeta;
    }
  | {
      ok: false;
      kind: "rejected" | "unavailable" | "error";
      rejectKind?: "video" | "podcast" | "unsupported";
      serviceLabel?: string;
      error: string;
    };

function isSafeHttpsUrl(raw: string): URL | null {
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:") return null;
    if (PRIVATE_HOST_RE.test(u.hostname)) return null;
    return u;
  } catch {
    return null;
  }
}

export function buildCc0Meta(idOrQuery: string): ResolvedMusicMeta | null {
  const q = idOrQuery.trim().toLowerCase();
  const track =
    CC0_TWENTY_TRACKS.find((t) => t.id.toLowerCase() === q) ??
    CC0_TWENTY_TRACKS.find(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.artist.toLowerCase().includes(q) ||
        (t.genre ?? "").toLowerCase().includes(q),
    );
  if (!track) return null;
  return {
    ...track,
    remoteControl: "automatic",
    duckingAllowed: true,
    availability: {
      callAllowed: true,
      source: "Catálogo CC0 Ludra",
      license: track.licenseNote,
    },
  };
}

export function buildRadioMeta(station: AllowedRadioStation): ResolvedMusicMeta {
  return {
    provider: "radio",
    providerLabel: "RÁDIO ONLINE",
    id: station.id,
    title: station.title,
    artist: station.artist,
    genre: station.genre,
    coverUrl: buildProceduralTrackCoverSvg(station.id, "radio"),
    stationCoverUrl: buildProceduralTrackCoverSvg(station.id, "radio"),
    durationMs: 0,
    canonicalUrl: station.streamUrl,
    licenseNote: station.licenseNote,
    remoteControl: "automatic",
    duckingAllowed: true,
    availability: {
      callAllowed: true,
      source: "Rádio Online",
      license: station.licenseNote,
    },
  };
}

export async function routeMusicSource(
  rawInput: string,
  enabledProviders?: Record<string, boolean>,
): Promise<SourceRouteResult> {
  const cleaned = rawInput.trim();
  if (!cleaned) {
    return {
      ok: false,
      kind: "rejected",
      rejectKind: "unsupported",
      serviceLabel: "link vazio",
      error: "O Ludra Música toca só músicas. Cole um link de música ou busque uma faixa.",
    };
  }

  const guard = classifyMusicContent(cleaned);
  if (!guard.ok) {
    return {
      ok: false,
      kind: "rejected",
      rejectKind: guard.kind,
      serviceLabel: guard.serviceLabel,
      error: guard.message,
    };
  }

  if (/^https?:\/\/([^/]*\.)?tidal\.com\b/i.test(cleaned)) {
    return {
      ok: false,
      kind: "unavailable",
      serviceLabel: "Tidal",
      error:
        "Tidal está indisponível por política de uso. Use Spotify, Apple Music, Deezer, SoundCloud, Mixcloud, Bandcamp ou uma rádio.",
    };
  }

  const lower = cleaned.toLowerCase();
  const radioMatch = CALL_ALLOWED_RADIOS.find(
    (r) =>
      r.id === lower ||
      r.streamUrl.toLowerCase() === lower ||
      (lower.includes("radio") &&
        (r.genre.toLowerCase().includes(lower.replace(/radio/g, "").trim()) || lower === "radio")),
  );
  if (radioMatch) {
    const meta = buildRadioMeta(radioMatch);
    return {
      ok: true,
      mode: "room",
      callAllowed: true,
      providerId: "radio",
      providerLabel: "RÁDIO ONLINE",
      remoteControl: "automatic",
      duckingAllowed: true,
      ref: { provider: "radio", id: radioMatch.id, kind: "track", canonicalUrl: radioMatch.streamUrl },
      meta,
    };
  }

  const parsedUrl = isSafeHttpsUrl(cleaned);
  if (parsedUrl && DIRECT_AUDIO_EXT_RE.test(parsedUrl.pathname)) {
    const fileName = decodeURIComponent(parsedUrl.pathname.split("/").pop() || "Faixa de áudio").replace(
      DIRECT_AUDIO_EXT_RE,
      "",
    );
    const meta: ResolvedMusicMeta = {
      provider: "http",
      providerLabel: "ÁUDIO HTTP",
      id: cleaned,
      title: fileName || "Áudio HTTPS",
      artist: parsedUrl.hostname,
      coverUrl: "",
      durationMs: 180_000,
      canonicalUrl: cleaned,
      remoteControl: "automatic",
      duckingAllowed: true,
      licenseNote: `Áudio HTTP direto (${parsedUrl.hostname}) · responsabilidade de direitos do remetente`,
      availability: {
        callAllowed: true,
        source: `HTTP direto (${parsedUrl.hostname})`,
        license: "Direitos confirmados pelo remetente",
      },
    };
    return {
      ok: true,
      mode: "room",
      callAllowed: true,
      providerId: "http",
      providerLabel: "ÁUDIO HTTP",
      remoteControl: "automatic",
      duckingAllowed: true,
      ref: { provider: "http", id: cleaned, kind: "track", canonicalUrl: cleaned },
      meta,
    };
  }

  const routed = detectAndRouteProvider(cleaned, enabledProviders);
  if (!routed.ok) {
    const isSpotifyLink = /spotify\.com|spotify:/i.test(cleaned);
    return {
      ok: false,
      kind: isSpotifyLink ? "error" : "unavailable",
      serviceLabel: isSpotifyLink ? "Spotify" : undefined,
      error: isSpotifyLink ? "Não foi possível carregar essa faixa do Spotify" : routed.error,
    };
  }

  let meta: ResolvedMusicMeta;
  try {
    meta = await routed.provider.resolve(routed.ref);
  } catch (err) {
    const label = routed.provider.id === "spotify" ? "Spotify" : routed.provider.label;
    return {
      ok: false,
      kind: "error",
      serviceLabel: label,
      error: err instanceof Error ? err.message : `Não foi possível carregar essa faixa do ${label}`,
    };
  }
  const isTogether = TOGETHER_AUDIO_PROVIDERS.has(routed.provider.id);
  const remoteControl: MusicRemoteControlMode =
    routed.provider.remoteControl ?? (isTogether ? "per-track" : "automatic");
  const duckingAllowed = routed.provider.duckingAllowed ?? !isTogether;

  return {
    ok: true,
    mode: isTogether ? "together" : "room",
    callAllowed: !isTogether,
    providerId: routed.provider.id,
    providerLabel: routed.provider.label,
    remoteControl,
    duckingAllowed,
    ref: routed.ref,
    meta: {
      ...meta,
      remoteControl,
      duckingAllowed,
      availability: {
        callAllowed: !isTogether,
        source: routed.provider.label,
        license: meta.licenseNote,
      },
    },
  };
}

export function validateMusicLinkFast(
  rawInput: string,
  enabledProviders?: Record<string, boolean>,
):
  | { ok: true; providerId: MusicProviderId; providerLabel: string }
  | { ok: false; kind: "rejected" | "unavailable" | "error"; error: string } {
  const cleaned = rawInput.trim();
  if (!cleaned) {
    return { ok: false, kind: "rejected", error: "O Ludra Música toca só músicas. Cole um link de música." };
  }
  const guard = classifyMusicContent(cleaned);
  if (!guard.ok) {
    return { ok: false, kind: "rejected", error: guard.message };
  }
  if (/^https?:\/\/([^/]*\.)?tidal\.com\b/i.test(cleaned)) {
    return {
      ok: false,
      kind: "unavailable",
      error:
        "Tidal está indisponível por política de uso. Use Spotify, Apple Music, Deezer, SoundCloud, Mixcloud, Bandcamp ou uma rádio.",
    };
  }
  const lower = cleaned.toLowerCase();
  const radioMatch = CALL_ALLOWED_RADIOS.find(
    (r) =>
      r.id === lower ||
      r.streamUrl.toLowerCase() === lower ||
      (lower.includes("radio") &&
        (r.genre.toLowerCase().includes(lower.replace(/radio/g, "").trim()) || lower === "radio")),
  );
  if (radioMatch) {
    return { ok: true, providerId: "radio", providerLabel: "RÁDIO ONLINE" };
  }
  const parsedUrl = isSafeHttpsUrl(cleaned);
  if (parsedUrl && DIRECT_AUDIO_EXT_RE.test(parsedUrl.pathname)) {
    return { ok: true, providerId: "http", providerLabel: "ÁUDIO HTTP" };
  }
  const routed = detectAndRouteProvider(cleaned, enabledProviders);
  if (!routed.ok) {
    const isSpotifyLink = /spotify\.com|spotify:/i.test(cleaned);
    return {
      ok: false,
      kind: isSpotifyLink ? "error" : "unavailable",
      error: isSpotifyLink ? "Não foi possível carregar essa faixa do Spotify" : routed.error,
    };
  }
  return { ok: true, providerId: routed.provider.id, providerLabel: routed.provider.label };
}

export function prefetchMusicLink(rawInput: string, enabledProviders?: Record<string, boolean>): void {
  const cleaned = rawInput.trim();
  if (!cleaned) return;
  const guard = classifyMusicContent(cleaned);
  if (!guard.ok) return;
  const routed = detectAndRouteProvider(cleaned, enabledProviders);
  if (!routed.ok) return;
  if (routed.provider.id === "spotify") {
    preloadSpotifyIframeApi();
  } else if (routed.provider.id === "youtube") {
    preloadYouTubeIframeApi();
  }
  void routed.provider.resolve(routed.ref).catch(() => undefined);
}

export async function routeMusicSourceFast(
  rawInput: string,
  enabledProviders?: Record<string, boolean>,
  onMetaEnriched?: (meta: ResolvedMusicMeta) => void,
  fastBudgetMs = 280,
): Promise<SourceRouteResult> {
  const cleaned = rawInput.trim();
  const quickCheck = validateMusicLinkFast(cleaned, enabledProviders);
  if (!quickCheck.ok) {
    return quickCheck;
  }

  if (quickCheck.providerId === "radio" || quickCheck.providerId === "http" || quickCheck.providerId === "test") {
    return routeMusicSource(cleaned, enabledProviders);
  }

  const routed = detectAndRouteProvider(cleaned, enabledProviders);
  if (!routed.ok) {
    return routeMusicSource(cleaned, enabledProviders);
  }

  if (routed.provider.id === "spotify") {
    preloadSpotifyIframeApi();
  } else if (routed.provider.id === "youtube") {
    preloadYouTubeIframeApi();
  }

  const isTogether = TOGETHER_AUDIO_PROVIDERS.has(routed.provider.id);
  const remoteControl: MusicRemoteControlMode =
    routed.provider.remoteControl ?? (isTogether ? "per-track" : "automatic");
  const duckingAllowed = routed.provider.duckingAllowed ?? !isTogether;

  const wrapResult = (meta: ResolvedMusicMeta): SourceRouteResult => ({
    ok: true,
    mode: isTogether ? "together" : "room",
    callAllowed: !isTogether,
    providerId: routed.provider.id,
    providerLabel: routed.provider.label,
    remoteControl,
    duckingAllowed,
    ref: routed.ref,
    meta: {
      ...meta,
      remoteControl,
      duckingAllowed,
      availability: {
        callAllowed: !isTogether,
        source: routed.provider.label,
        license: meta.licenseNote,
      },
    },
  });

  const resolvePromise = routed.provider.resolve(routed.ref);
  let resolvedFast: { ok: true; meta: ResolvedMusicMeta } | { ok: false; err: unknown } | null = null;

  await Promise.race([
    resolvePromise.then(
      (meta) => {
        resolvedFast = { ok: true, meta };
      },
      (err) => {
        resolvedFast = { ok: false, err };
      },
    ),
    new Promise<void>((r) => setTimeout(r, fastBudgetMs)),
  ]);

  if (resolvedFast !== null) {
    const settled = resolvedFast as { ok: true; meta: ResolvedMusicMeta } | { ok: false; err: unknown };
    if (settled.ok) {
      return wrapResult(settled.meta);
    }
    const label = routed.provider.id === "spotify" ? "Spotify" : routed.provider.label;
    return {
      ok: false,
      kind: "error",
      serviceLabel: label,
      error: settled.err instanceof Error ? settled.err.message : `Não foi possível carregar essa faixa do ${label}`,
    };
  }

  void resolvePromise.then(
    (fullMeta) => onMetaEnriched?.(fullMeta),
    () => undefined,
  );

  const fallbackTitle =
    routed.provider.id === "soundcloud"
      ? decodeURIComponent(routed.ref.id.split("/")[1] || "Faixa SoundCloud").replace(/-/g, " ")
      : `Carregando faixa (${routed.provider.label})…`;

  const immediateCover =
    routed.provider.id === "youtube" ? `https://i.ytimg.com/vi/${routed.ref.id}/hqdefault.jpg` : "";

  const immediateMeta: ResolvedMusicMeta = {
    provider: routed.provider.id,
    providerLabel: routed.provider.label,
    id: routed.ref.id,
    title: fallbackTitle,
    artist:
      routed.provider.id === "youtube"
        ? "YouTube"
        : routed.provider.id === "spotify"
          ? "Spotify"
          : routed.provider.label,
    coverUrl: immediateCover,
    durationMs: 195_000,
    canonicalUrl: routed.ref.canonicalUrl,
    embedUrl: routed.ref.embedUrl,
    remoteControl,
    duckingAllowed,
    supportsVolume: routed.provider.supportsVolume ?? false,
    licenseNote: `Player oficial ${routed.provider.label}`,
  };

  return wrapResult(immediateMeta);
}
