export type ContentGuardResult =
  | { ok: true }
  | {
      ok: false;
      kind: "video" | "podcast" | "unsupported";
      serviceLabel: string;
      message: string;
    };

const VIDEO_HOSTS: { pattern: RegExp; label: string }[] = [
  { pattern: /(^|\.)vimeo\.com$/i, label: "Vimeo" },
  { pattern: /(^|\.)twitch\.tv$/i, label: "Twitch" },
  { pattern: /(^|\.)tiktok\.com$/i, label: "TikTok" },
  { pattern: /(^|\.)instagram\.com$/i, label: "Instagram" },
  { pattern: /(^|\.)facebook\.com$/i, label: "Facebook" },
  { pattern: /(^|\.)fb\.watch$/i, label: "Facebook" },
  { pattern: /(^|\.)dailymotion\.com$/i, label: "Dailymotion" },
  { pattern: /(^|\.)dai\.ly$/i, label: "Dailymotion" },
];

const YOUTUBE_HOST_RE = /(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)$/i;
const YOUTUBE_VIDEO_ID_RE = /^[a-zA-Z0-9_-]{11}$/;

export function extractYouTubeVideoId(url: URL): string | null {
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  if (host === "youtu.be") {
    const id = url.pathname.split("/").filter(Boolean)[0] ?? "";
    return YOUTUBE_VIDEO_ID_RE.test(id) ? id : null;
  }
  if (
    host === "youtube.com" ||
    host === "m.youtube.com" ||
    host === "music.youtube.com" ||
    host === "youtube-nocookie.com"
  ) {
    const vParam = url.searchParams.get("v") ?? "";
    if (YOUTUBE_VIDEO_ID_RE.test(vParam)) return vParam;
    const match = /^\/(?:embed|shorts|live|v)\/([a-zA-Z0-9_-]{11})(?:\/|$)/.exec(url.pathname);
    if (match) return match[1];
  }
  return null;
}

const ALLOWED_MUSIC_HOSTS = [
  /(^|\.)youtube\.com$/i,
  /(^|\.)youtu\.be$/i,
  /(^|\.)youtube-nocookie\.com$/i,
  /(^|\.)spotify\.com$/i,
  /(^|\.)music\.apple\.com$/i,
  /(^|\.)deezer\.com$/i,
  /(^|\.)soundcloud\.com$/i,
  /(^|\.)mixcloud\.com$/i,
  /(^|\.)bandcamp\.com$/i,
  /(^|\.)tidal\.com$/i,
  /(^|\.)streams\.ludra\.app$/i,
];

const DIRECT_AUDIO_EXT_RE = /\.(mp3|ogg|oga|opus|flac|wav|m4a|aac)(\?.*)?$/i;

export function classifyMusicContent(rawInput: string): ContentGuardResult {
  const cleaned = rawInput.trim();
  if (!cleaned) {
    return {
      ok: false,
      kind: "unsupported",
      serviceLabel: "link vazio",
      message: "O Ludra Música toca só músicas. Informe um link de música ou busque uma faixa.",
    };
  }

  if (!/^https?:\/\//i.test(cleaned)) {
    return { ok: true };
  }

  let url: URL;
  try {
    url = new URL(cleaned);
  } catch {
    return {
      ok: false,
      kind: "unsupported",
      serviceLabel: "link inválido",
      message: "O Ludra Música toca só músicas. Esse link é inválido.",
    };
  }

  const host = url.hostname.toLowerCase();
  const path = url.pathname.toLowerCase();

  for (const vh of VIDEO_HOSTS) {
    if (vh.pattern.test(host)) {
      return {
        ok: false,
        kind: "video",
        serviceLabel: vh.label,
        message: "O Ludra Música toca só músicas. Esse link é de vídeo.",
      };
    }
  }

  if (
    /(^|\.)podcasts\.apple\.com$/i.test(host) ||
    (/(^|\.)spotify\.com$/i.test(host) && /\/(episode|show|episodes|shows)\//i.test(path)) ||
    (/(^|\.)deezer\.com$/i.test(host) && /\/(episode|show|podcast)\//i.test(path)) ||
    (/(^|\.)music\.apple\.com$/i.test(host) && /\/podcast\//i.test(path))
  ) {
    return {
      ok: false,
      kind: "podcast",
      serviceLabel: "podcast",
      message: "O Ludra Música toca só músicas. Esse link é de podcast.",
    };
  }

  if (YOUTUBE_HOST_RE.test(host)) {
    if (!extractYouTubeVideoId(url)) {
      return {
        ok: false,
        kind: "unsupported",
        serviceLabel: "YouTube",
        message: "Use um link direto de música do YouTube (ex.: youtube.com/watch?v=... ou youtu.be/...).",
      };
    }
    return { ok: true };
  }

  if (/(^|\.)spotify\.com$/i.test(host)) {
    if (!/\/(track|album|playlist|artist)\/[a-zA-Z0-9]+/i.test(url.pathname)) {
      return {
        ok: false,
        kind: "unsupported",
        serviceLabel: "Spotify",
        message: "O Ludra Música toca só músicas. Use um link de faixa, álbum, playlist ou artista do Spotify.",
      };
    }
    return { ok: true };
  }

  if (DIRECT_AUDIO_EXT_RE.test(url.pathname)) {
    return { ok: true };
  }

  if (ALLOWED_MUSIC_HOSTS.some((re) => re.test(host))) {
    return { ok: true };
  }

  return {
    ok: false,
    kind: "unsupported",
    serviceLabel: host,
    message: `O Ludra Música toca só músicas. Esse link é de ${host}.`,
  };
}
