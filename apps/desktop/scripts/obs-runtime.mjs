import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const version = "32.0.4";
const checksum = "fd367a7f156319426f1a600720c1288ad0011da168dff41e0f94dbb18cc1dc0f";
const url = `https://github.com/obsproject/obs-studio/releases/download/${version}/OBS-Studio-${version}-Windows-x64.zip`;
const plugins = ["win-capture", "obs-ffmpeg", "obs-x264", "obs-outputs", "obs-transitions", "rtmp-services"];
const parts = [
  "bin/64bit",
  "data/libobs",
  "data/obs-studio",
  ...plugins.flatMap((name) => [`data/obs-plugins/${name}`, `obs-plugins/64bit/${name}.dll`]),
];
const runtime = ["msvcp140.dll", "msvcp140_1.dll", "msvcp140_2.dll", "vcruntime140.dll", "vcruntime140_1.dll"];
const output = fileURLToPath(new URL("../src-tauri/obs-runtime", import.meta.url));
const plugin = fileURLToPath(new URL("../src-tauri/obs-plugin", import.meta.url));

async function download(folder) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`OBS download failed: ${response.status}`);
  }
  const archive = Buffer.from(await response.arrayBuffer());
  if (createHash("sha256").update(archive).digest("hex") !== checksum) {
    throw new Error("OBS download does not match its checksum");
  }
  const file = join(folder, "obs.zip");
  writeFileSync(file, archive);
  execFileSync(join(process.env.SystemRoot, "System32", "tar.exe"), ["-xf", file, "-C", folder]);
  return folder;
}

const unused = new Set(["datachannel.dll", "libobs-opengl.dll", "obs-nvenc-test.exe", "obs-qsv-test.exe"]);

function wanted(path) {
  const parts = path.replaceAll("\\", "/").split("/");
  const name = parts.at(-1);
  if (name.endsWith(".pdb") || unused.has(name) || parts.includes("luma_wipes")) {
    return false;
  }
  return !(parts.at(-2) === "locale" && name.endsWith(".ini") && name !== "en-US.ini");
}

function replace(source, target) {
  try {
    copyFileSync(source, target);
  } catch {
    renameSync(target, join(plugin, "target", `${Date.now()}.old`));
    copyFileSync(source, target);
  }
}

function addOwnFiles() {
  if (!existsSync(join(output, "bin", "64bit", "obs64.exe"))) {
    throw new Error("OBS is not there yet: run this script without --plugin first");
  }
  execFileSync("cargo", ["build", "--release", "--locked"], { cwd: plugin, stdio: "inherit" });
  replace(
    join(plugin, "target", "release", "ludra_capture.dll"),
    join(output, "obs-plugins", "64bit", "ludra-capture.dll"),
  );
  for (const name of runtime) {
    replace(join(process.env.SystemRoot, "System32", name), join(output, "bin", "64bit", name));
  }
}

async function addObs() {
  const installed = process.argv.indexOf("--from");
  const temporary = mkdtempSync(join(tmpdir(), "ludra-obs-"));
  try {
    const source = installed > 0 ? process.argv[installed + 1] : await download(temporary);
    rmSync(output, { recursive: true, force: true });
    mkdirSync(output, { recursive: true });
    for (const part of parts) {
      cpSync(join(source, part), join(output, part), { recursive: true, filter: wanted });
    }
    writeFileSync(join(output, "portable_mode.txt"), "");
    writeFileSync(
      join(output, "SOURCE.txt"),
      [
        `OBS Studio ${version}, GPL-2.0-or-later, unmodified official binaries: ${url}`,
        `Source code: https://github.com/obsproject/obs-studio/tree/${version}`,
        "License: data/obs-studio/license/gplv2.txt",
        "",
        "obs-plugins/64bit/ludra-capture.dll is part of Ludra, AGPL-3.0-only:",
        "https://github.com/ludragg/ludra/tree/main/apps/desktop/src-tauri/obs-plugin",
        "",
        "The msvcp140 and vcruntime140 files in bin/64bit are the Microsoft Visual C++ runtime.",
        "",
      ].join("\n"),
    );
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

if (!process.argv.includes("--plugin")) {
  await addObs();
}
addOwnFiles();
