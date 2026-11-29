const PROCEDURAL_CACHE = new Map<string, string>();
const PRELOADED_URLS = new Set<string>();
const DECODED_COVER_URLS = new Set<string>();

const PALETTE_PAIRS: [string, string][] = [
  ["#8b5cf6", "#c4b5fd"],
  ["#8b5cf6", "#38bdf8"],
  ["#a855f7", "#22c55e"],
  ["#7c3aed", "#f59e0b"],
  ["#6366f1", "#ec4899"],
  ["#8b5cf6", "#14b8a6"],
];

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

export function buildProceduralTrackCoverSvg(trackId: string, provider = "ludra"): string {
  const key = `${provider}:${trackId}`;
  const cached = PROCEDURAL_CACHE.get(key);
  if (cached) return cached;

  const h = hashString(key);
  const [c1, c2] = PALETTE_PAIRS[h % PALETTE_PAIRS.length];
  const variant = (h >> 3) % 4;
  const cx = 24 + ((h >> 6) % 32);
  const cy = 24 + ((h >> 9) % 32);

  let shapes = "";
  if (variant === 0) {
    shapes = `
      <circle cx="${cx}" cy="${cy}" r="22" fill="${c1}" fill-opacity="0.32"/>
      <polygon points="12,56 44,14 68,56" fill="none" stroke="${c1}" stroke-width="3"/>
      <circle cx="${80 - cx}" cy="${80 - cy}" r="9" fill="${c2}" fill-opacity="0.85"/>`;
  } else if (variant === 1) {
    shapes = `
      <rect x="12" y="12" width="56" height="56" rx="10" fill="none" stroke="${c1}" stroke-opacity="0.45" stroke-width="2"/>
      <polygon points="40,14 66,40 40,66 14,40" fill="${c1}" fill-opacity="0.28" stroke="${c2}" stroke-width="2.5"/>
      <circle cx="40" cy="40" r="8" fill="${c2}"/>`;
  } else if (variant === 2) {
    shapes = `
      <rect x="14" y="28" width="12" height="36" rx="3" fill="${c1}"/>
      <rect x="34" y="16" width="12" height="48" rx="3" fill="${c2}" fill-opacity="0.88"/>
      <rect x="54" y="34" width="12" height="30" rx="3" fill="${c1}" fill-opacity="0.6"/>`;
  } else {
    shapes = `
      <circle cx="40" cy="40" r="26" fill="none" stroke="${c1}" stroke-width="3"/>
      <circle cx="40" cy="40" r="15" fill="none" stroke="${c2}" stroke-width="2.5" stroke-dasharray="10 6"/>
      <rect x="35" y="35" width="10" height="10" rx="2" fill="${c2}" transform="rotate(45 40 40)"/>`;
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80">
    <rect width="80" height="80" fill="#13131d"/>
    <line x1="0" y1="20" x2="80" y2="20" stroke="#ffffff" stroke-opacity="0.04" stroke-width="1"/>
    <line x1="0" y1="60" x2="80" y2="60" stroke="#ffffff" stroke-opacity="0.04" stroke-width="1"/>
    ${shapes}
  </svg>`;

  const uri = `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
  PROCEDURAL_CACHE.set(key, uri);
  return uri;
}

export async function extractEmbeddedAudioCover(input: Blob | ArrayBuffer): Promise<string | null> {
  try {
    const buf = input instanceof ArrayBuffer ? input : await input.slice(0, 512 * 1024).arrayBuffer();
    const bytes = new Uint8Array(buf);
    if (bytes.length < 20 || bytes[0] !== 0x49 || bytes[1] !== 0x44 || bytes[2] !== 0x33) {
      return null;
    }
    const version = bytes[3];
    const tagSize =
      ((bytes[6] & 0x7f) << 21) | ((bytes[7] & 0x7f) << 14) | ((bytes[8] & 0x7f) << 7) | (bytes[9] & 0x7f);
    const limit = Math.min(bytes.length, 10 + tagSize);
    let pos = 10;

    while (pos + 10 < limit) {
      const frameId = String.fromCharCode(bytes[pos], bytes[pos + 1], bytes[pos + 2], bytes[pos + 3]);
      if (frameId === "\0\0\0\0") break;
      const frameSize =
        version === 4
          ? ((bytes[pos + 4] & 0x7f) << 21) |
            ((bytes[pos + 5] & 0x7f) << 14) |
            ((bytes[pos + 6] & 0x7f) << 7) |
            (bytes[pos + 7] & 0x7f)
          : (bytes[pos + 4] << 24) | (bytes[pos + 5] << 16) | (bytes[pos + 6] << 8) | bytes[pos + 7];
      if (frameSize <= 0 || pos + 10 + frameSize > limit) break;

      if (frameId === "APIC") {
        let p = pos + 10;
        const end = p + frameSize;
        const textEncoding = bytes[p++];
        let mimeEnd = p;
        while (mimeEnd < end && bytes[mimeEnd] !== 0) mimeEnd++;
        const mime = new TextDecoder("latin1").decode(bytes.subarray(p, mimeEnd)) || "image/jpeg";
        p = mimeEnd + 1;
        p += 1;
        if (textEncoding === 1 || textEncoding === 2) {
          while (p + 1 < end && !(bytes[p] === 0 && bytes[p + 1] === 0)) p += 2;
          p += 2;
        } else {
          while (p < end && bytes[p] !== 0) p++;
          p += 1;
        }
        if (p < end) {
          const imgBytes = bytes.subarray(p, end);
          let bin = "";
          for (let i = 0; i < imgBytes.length; i++) bin += String.fromCharCode(imgBytes[i]);
          return `data:${mime};base64,${btoa(bin)}`;
        }
      }
      pos += 10 + frameSize;
    }
    return null;
  } catch {
    return null;
  }
}

export function isTrackCoverReady(url: string | undefined): boolean {
  return Boolean(url && DECODED_COVER_URLS.has(url));
}

export function markTrackCoverReady(url: string | undefined): void {
  if (url) DECODED_COVER_URLS.add(url);
}

export function preloadTrackCover(url: string | undefined) {
  if (!url || typeof Image === "undefined" || PRELOADED_URLS.has(url)) return;
  PRELOADED_URLS.add(url);
  const img = new Image();
  img.referrerPolicy = "no-referrer";
  img.decoding = "sync";
  if ("fetchPriority" in img) {
    (img as HTMLImageElement & { fetchPriority: string }).fetchPriority = "high";
  }
  const onReady = () => {
    DECODED_COVER_URLS.add(url);
  };
  img.onload = () => {
    if (typeof img.decode === "function") {
      void img.decode().then(onReady, onReady);
    } else {
      onReady();
    }
  };
  img.onerror = () => {
    PRELOADED_URLS.delete(url);
  };
  img.src = url;
}
