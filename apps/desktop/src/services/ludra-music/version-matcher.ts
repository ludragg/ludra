import { CC0_TWENTY_TRACKS } from "./providers";
import { buildCc0Meta } from "./source-router";
import type { ResolvedMusicMeta } from "./types";

const NOISE_RE =
  /\b(official\s*video|official\s*audio|official\s*music\s*video|lyric\s*video|lyrics|hd|4k|remastered|ft\.?|feat\.?|featuring)\b/gi;

export function cleanTrackText(input: string): string {
  return input
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[()[\]{}]/g, " ")
    .replace(NOISE_RE, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenSimilarity(a: string, b: string): number {
  const ta = new Set(cleanTrackText(a).split(" ").filter(Boolean));
  const tb = new Set(cleanTrackText(b).split(" ").filter(Boolean));
  if (ta.size === 0 || tb.size === 0) return 0;
  let inter = 0;
  for (const w of ta) {
    if (tb.has(w)) inter += 1;
  }
  return inter / Math.max(ta.size, tb.size);
}

export interface VersionMatchResult {
  best: ResolvedMusicMeta | null;
  alternatives: ResolvedMusicMeta[];
}

export function findAvailableCallVersion(sourceMeta: ResolvedMusicMeta): VersionMatchResult {
  const targetText = `${sourceMeta.title} ${sourceMeta.artist}`;
  const scored: { meta: ResolvedMusicMeta; score: number }[] = [];

  for (const track of CC0_TWENTY_TRACKS) {
    const candidateText = `${track.title} ${track.artist}`;
    const sim = tokenSimilarity(targetText, candidateText);
    if (sim < 0.55) continue;

    if (sourceMeta.durationMs > 0 && track.durationMs > 0) {
      const diffRatio = Math.abs(track.durationMs - sourceMeta.durationMs) / sourceMeta.durationMs;
      if (diffRatio >= 0.05) continue;
    }

    const meta = buildCc0Meta(track.id);
    if (meta) {
      scored.push({ meta, score: sim });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return {
    best: scored[0]?.meta ?? null,
    alternatives: scored.slice(1, 4).map((s) => s.meta),
  };
}
