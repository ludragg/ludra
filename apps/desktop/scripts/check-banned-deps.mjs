#!/usr/bin/env node

import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DESKTOP_ROOT = path.resolve(__dirname, "..");
const REPO_ROOT = path.resolve(DESKTOP_ROOT, "..", "..");

const BANNED_PACKAGES = [
  "ytdl-core",
  "@distube/ytdl-core",
  "youtube-dl",
  "youtube-dl-exec",
  "yt-dlp",
  "yt-dlp-wrap",
  "play-dl",
  "distube",
  "youtubei.js",
  "yt-search",
  "spotify-dl",
  "spotifydl-core",
  "deezer-dl",
  "tidal-dl",
  "apple-music-dl",
  "lavalink-youtube",
  "youtube-source",
];

const BANNED_PATTERNS = [
  { id: "ytdl-core", re: /\b(?:@distube\/)?ytdl-core\b/i },
  { id: "youtube-dl / yt-dlp", re: /\b(?:youtube-dl|yt-dlp)\b/i },
  { id: "play-dl / distube", re: /\b(?:play-dl|distube)\b/i },
  { id: "lavalink-youtube", re: /\blavalink[-_]?youtube\b/i },
  { id: "googlevideo stream", re: /googlevideo\.com\/videoplayback/i },
  { id: "youtube get_video_info", re: /youtube\.com\/get_video_info/i },
  { id: "spotify internal audio", re: /audio-fa\.scdn\.co|spclient\.wg\.spotify\.com/i },
];

const IGNORE_DIRS = new Set(["node_modules", "dist", "target", ".git", "public"]);
const SCAN_EXTS = new Set([".ts", ".js", ".mjs", ".cjs", ".svelte", ".json"]);
const violations = [];

function checkPackageJson(pkgPath) {
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(pkgPath, "utf8"));
  } catch {
    return;
  }
  for (const sec of ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"]) {
    const deps = parsed[sec];
    if (!deps || typeof deps !== "object") continue;
    for (const name of Object.keys(deps)) {
      if (BANNED_PACKAGES.includes(name.toLowerCase())) {
        violations.push(`${path.relative(REPO_ROOT, pkgPath)}: dependência proibida "${name}" em ${sec}.`);
      }
    }
  }
}

function walk(dir) {
  for (const entry of readdirSync(dir)) {
    if (IGNORE_DIRS.has(entry)) continue;
    const full = path.join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      walk(full);
      continue;
    }
    if (entry === "package.json") {
      checkPackageJson(full);
      continue;
    }
    if (path.resolve(full) === fileURLToPath(import.meta.url)) continue;
    if (!SCAN_EXTS.has(path.extname(entry))) continue;

    const text = readFileSync(full, "utf8");
    for (const pat of BANNED_PATTERNS) {
      if (pat.re.test(text)) {
        violations.push(`${path.relative(REPO_ROOT, full)}: padrão proibido (${pat.id}) detectado.`);
      }
    }
    if (entry.endsWith(".svelte")) {
      const iframeTags = text.match(/<iframe[\s\S]*?>/gi) ?? [];
      for (const tag of iframeTags) {
        if (/embedUrl|spotify|apple\.com|youtube\.com\/embed|deezer|soundcloud|mixcloud|vimeo|bandcamp/i.test(tag)) {
          if (!/allow\s*=\s*["'][^"']*encrypted-media/i.test(tag)) {
            violations.push(`${path.relative(REPO_ROOT, full)}: iframe de player sem "encrypted-media" em allow.`);
          }
        }
      }
    }
  }
}

checkPackageJson(path.join(DESKTOP_ROOT, "package.json"));
walk(path.join(DESKTOP_ROOT, "src"));

if (violations.length > 0) {
  console.error(`✖ check-banned-deps falhou com ${violations.length} violação(ões):`);
  for (const v of violations) console.error(`  - ${v}`);
  process.exit(1);
}

console.log("✔ check-banned-deps: 0 dependências/chamadas proibidas e iframes em conformidade.");
