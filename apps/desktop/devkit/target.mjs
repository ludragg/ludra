import { readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { log } from "./hub.mjs";
import { tauriDir } from "./paths.mjs";

const limit = 10 * 1024 ** 3;
const targetDir = join(tauriDir, "target");
const rebuildable = [
  join(targetDir, "debug", "incremental"),
  join(targetDir, "debug", "deps"),
  join(targetDir, "debug", "build"),
  join(targetDir, "debug", ".fingerprint"),
  join(targetDir, "release"),
  join(targetDir, "obs-plugin"),
  join(targetDir, "obs-lint"),
  join(tauriDir, "obs-plugin", "target"),
];

async function sizeOf(dir) {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true }).catch(() => []);
  let total = 0;
  for (const entry of entries) {
    if (entry.isFile()) {
      total += (await stat(join(entry.parentPath, entry.name)).catch(() => null))?.size ?? 0;
    }
  }
  return total;
}

export async function trimBuildCache() {
  const size = (await sizeOf(targetDir)) + (await sizeOf(join(tauriDir, "obs-plugin", "target")));
  if (size <= limit) {
    return;
  }
  log("app", `Build cache reached ${Math.round(size / 1024 ** 3)} GB, clearing it. This build takes longer.`);
  for (const dir of rebuildable) {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
