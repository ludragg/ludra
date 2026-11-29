import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const EXCLUDED_EXES = new Set([
  "explorer.exe",
  "taskmgr.exe",
  "perfmon.exe",
  "mmc.exe",
  "regedit.exe",
  "control.exe",
  "systemsettings.exe",
  "applicationframehost.exe",
  "shellexperiencehost.exe",
  "startmenuexperiencehost.exe",
  "searchhost.exe",
  "searchapp.exe",
  "textinputhost.exe",
  "lockapp.exe",
  "snippingtool.exe",
  "screenclippinghost.exe",
  "calculatorapp.exe",
  "photos.exe",
  "microsoft.photos.exe",
  "mspaint.exe",
  "paint.exe",
  "notepad.exe",
  "wordpad.exe",
  "write.exe",
  "msiexec.exe",
  "rundll32.exe",
  "dllhost.exe",
  "svchost.exe",
  "csrss.exe",
  "dwm.exe",
  "sihost.exe",
  "ctfmon.exe",
  "smartscreen.exe",
  "consent.exe",
  "werfault.exe",
  "wermgr.exe",
  "openwith.exe",
  "pickerhost.exe",
  "winrar.exe",
  "7zfm.exe",
  "7zg.exe",
  "everything.exe",
  "qbittorrent.exe",
  "utorrent.exe",
  "bittorrent.exe",

  "chrome.exe",
  "msedge.exe",
  "firefox.exe",
  "opera.exe",
  "opera_gx.exe",
  "brave.exe",
  "vivaldi.exe",
  "arc.exe",
  "waterfox.exe",
  "librewolf.exe",
  "tor.exe",
  "iexplore.exe",
  "msedgewebview2.exe",
  "cefsharp.browsersubprocess.exe",
  "qtwebengineprocess.exe",

  "code.exe",
  "code - insiders.exe",
  "cursor.exe",
  "windsurf.exe",
  "antigravity.exe",
  "devenv.exe",
  "rider64.exe",
  "idea64.exe",
  "webstorm64.exe",
  "pycharm64.exe",
  "clion64.exe",
  "goland64.exe",
  "datagrip64.exe",
  "studio64.exe",
  "sublime_text.exe",
  "notepad++.exe",
  "zed.exe",
  "windowsterminal.exe",
  "wt.exe",
  "powershell.exe",
  "pwsh.exe",
  "cmd.exe",
  "conhost.exe",
  "bash.exe",
  "mintty.exe",
  "git-bash.exe",
  "alacritty.exe",
  "wezterm-gui.exe",
  "hyper.exe",
  "node.exe",
  "python.exe",
  "pythonw.exe",
  "docker desktop.exe",
  "postman.exe",
  "insomnia.exe",
  "dbeaver.exe",
  "pgadmin4.exe",
  "filezilla.exe",
  "winscp.exe",
  "putty.exe",
  "githubdesktop.exe",
  "fork.exe",
  "sourcetree.exe",

  "ludra.exe",
  "discord.exe",
  "discordptb.exe",
  "discordcanary.exe",
  "telegram.exe",
  "whatsapp.exe",
  "slack.exe",
  "teams.exe",
  "ms-teams.exe",
  "skype.exe",
  "zoom.exe",
  "guilded.exe",
  "ts3client_win64.exe",
  "teamspeak.exe",
  "spotify.exe",
  "itunes.exe",
  "applemusic.exe",
  "deezer.exe",
  "tidal.exe",
  "vlc.exe",
  "mpv.exe",
  "mpc-hc64.exe",
  "mpc-be64.exe",
  "potplayermini64.exe",
  "wmplayer.exe",
  "obs64.exe",
  "obs32.exe",
  "streamlabs obs.exe",
  "streamlabs desktop.exe",
  "medal.exe",
  "medalencoder.exe",
  "outplayed.exe",
  "overwolf.exe",
  "overwolfbrowser.exe",
  "voicemeeter.exe",
  "voicemeeterpro.exe",
  "voicemeeter8.exe",
  "voicemeeter8x64.exe",
  "audacity.exe",
  "fl64.exe",
  "ableton live.exe",
  "winword.exe",
  "excel.exe",
  "powerpnt.exe",
  "onenote.exe",
  "outlook.exe",
  "olk.exe",
  "acrobat.exe",
  "acrord32.exe",
  "foxitpdfreader.exe",
  "photoshop.exe",
  "illustrator.exe",
  "premiere pro.exe",
  "adobe premiere pro.exe",
  "afterfx.exe",
  "lightroom.exe",
  "davinci resolve.exe",
  "resolve.exe",
  "capcut.exe",
  "vegas200.exe",
  "blender.exe",
  "gimp-2.10.exe",
  "gimp-3.0.exe",
  "krita.exe",
  "aseprite.exe",
  "figma.exe",
  "notion.exe",
  "obsidian.exe",
  "anydesk.exe",
  "teamviewer.exe",
  "parsec.exe",
  "moonlight.exe",
  "sunshine.exe",

  "steam.exe",
  "steamwebhelper.exe",
  "steamservice.exe",
  "gameoverlayui.exe",
  "epicgameslauncher.exe",
  "epicwebhelper.exe",
  "eosoverlayrenderer-win64-shipping.exe",
  "eosoverlayrenderer-win32-shipping.exe",
  "eadesktop.exe",
  "eabackgroundservice.exe",
  "ealocalhostsvc.exe",
  "ealauncher.exe",
  "ealaunchhelper.exe",
  "easteamproxy.exe",
  "origin.exe",
  "originwebhelperservice.exe",
  "link2ea.exe",
  "upc.exe",
  "ubisoftconnect.exe",
  "ubisoftgamelauncher.exe",
  "uplaywebcore.exe",
  "battle.net.exe",
  "agent.exe",
  "blizzarderror.exe",
  "riotclientservices.exe",
  "riotclientux.exe",
  "riotclientuxrender.exe",
  "riotclientcrashhandler.exe",
  "vgc.exe",
  "vgtray.exe",
  "goggalaxy.exe",
  "goggalaxyclient.exe",
  "galaxyclient.exe",
  "galaxyclient helper.exe",
  "xboxpcapp.exe",
  "xboxapp.exe",
  "gamingservices.exe",
  "gamingservicesnet.exe",
  "gamebar.exe",
  "gamebarftserver.exe",
  "rockstarservice.exe",
  "socialclubhelper.exe",
  "launcherpatcher.exe",
  "playnite.desktopapp.exe",
  "playnite.fullscreenapp.exe",
  "curseforge.exe",
  "modrinth app.exe",
  "prismlauncher.exe",
  "atlauncher.exe",
  "multimc.exe",
  "wargaminggamecenter.exe",
  "hyp.exe",
  "hoyoplay.exe",
  "wallpaper32.exe",
  "wallpaper64.exe",
  "ui32.exe",
  "rtss.exe",
  "msiafterburner.exe",
  "nvidia overlay.exe",
  "nvidia share.exe",
  "nvidia app.exe",
  "nvcontainer.exe",
  "geforce experience.exe",
  "radeonsoftware.exe",
  "amdrsserv.exe",
  "lghub.exe",
  "lghub_agent.exe",
  "icue.exe",
  "razercentral.exe",
  "armourycrate.exe",
  "gcc.exe",
  "nzxt cam.exe",
  "steelseriesgg.exe",
  "steelseriessonarsvc.exe",
  "losslessscaling.exe",
  "hwinfo64.exe",
  "cpuz.exe",
  "gpuz.exe",
  "fancontrol.exe",
  "ds4windows.exe",
  "re4w.exe",
  "exitlag.exe",
  "noping.exe",
  "gearupbooster.exe",
  "cloudflare warp.exe",
  "hamachi-2-ui.exe",
  "radminvpn.exe",

  "unity.exe",
  "unityhub.exe",
  "unrealeditor.exe",
  "ue4editor.exe",
  "ue5editor.exe",
]);

const EXCLUDED_EXE_PATTERNS = [
  /crash(?:handler|reporter|pad|sender|dump)/i,
  /unitycrashhandler/i,
  /easyanticheat/i,
  /battleye|beservice/i,
  /eaanticheat/i,
  /vcredist|dxsetup|ue4?prereq|dotnetfx|directx/i,
  /unins\d*|uninstall|installer|updater|patcher|bootstrapper/i,
  /webhelper|browsersubprocess|cefprocess|qtwebengine/i,
  /overlay(?:renderer|ui|helper)/i,
  /^(?:nvidia|amd|radeon|razer|synapse|armourycrate|corsair|logi)/i,
];

const EXCLUDED_PATH_FRAGMENTS = [
  "\\windows\\",
  "\\windows\\system32\\",
  "\\windows\\syswow64\\",
  "\\program files\\common files\\",
  "\\program files (x86)\\common files\\",
  "\\riot games\\riot client\\",
  "\\epic games\\launcher\\",
  "\\electronic arts\\ea desktop\\",
  "\\rockstar games\\launcher\\",
  "\\rockstar games\\social club\\",
  "\\ubisoft\\ubisoft game launcher\\cache\\",
  "\\ubisoft\\ubisoft game launcher\\data\\",
  "\\appdata\\local\\discord\\",
  "\\appdata\\local\\google\\",
  "\\appdata\\local\\microsoft\\",
  "\\appdata\\local\\programs\\microsoft vs code\\",
  "\\appdata\\local\\programs\\cursor\\",
  "\\appdata\\local\\programs\\antigravity\\",
  "\\appdata\\local\\programs\\opera",
  "\\appdata\\roaming\\spotify\\",
  "\\appdata\\roaming\\discord\\",
  "\\program files\\windowsapps\\microsoft.",
  "\\program files\\windowsapps\\windows.",
];

const GAME_LIBRARY_PATH_FRAGMENTS = [
  "\\steamapps\\common\\",
  "\\epic games\\",
  "\\riot games\\",
  "\\ea games\\",
  "\\origin games\\",
  "\\electronic arts\\",
  "\\ubisoft\\ubisoft game launcher\\games\\",
  "\\gog galaxy\\games\\",
  "\\gog games\\",
  "\\xboxgames\\",
  "\\modifiablewindowsapps\\",
  "\\rockstar games\\",
  "\\hoyoplay\\games\\",
  "\\mihoyo\\",
  "\\kuro games\\",
  "\\games\\",
  "\\jogos\\",
  "\\pc games\\",
  "\\fivem\\",
  "\\redm\\",
  "\\roblox\\",
  "\\minecraft\\",
  "\\curseforge\\instances\\",
  "\\prismlauncher\\instances\\",
];

const GAME_ENGINE_SENTINEL_FILES = new Set([
  "unityplayer.dll",
  "gameassembly.dll",
  "steam_api64.dll",
  "steam_api.dll",
  "steamclient64.dll",
  "eossdk-win64-shipping.dll",
  "eossdk-win32-shipping.dll",
  "galaxy64.dll",
  "galaxy.dll",
  "nvngx_dlss.dll",
  "sl.interposer.dll",
  "amd_fidelityfx_dx12.dll",
  "libxess.dll",
  "bink2w64.dll",
  "binkw64.dll",
  "binkw32.dll",
  "fmodstudio.dll",
  "fmod.dll",
  "fmodex64.dll",
  "aksoundengine.dll",
  "crysystem.dll",
  "tier0.dll",
  "physx3_x64.dll",
  "physxcommon_64.dll",
  "xinput1_3.dll",
  "openal32.dll",
  "love.dll",
  "gameoverlayrenderer64.dll",
]);

const GENERIC_PRODUCT_NAMES = new Set([
  "",
  "game",
  "client",
  "launcher",
  "application",
  "shipping",
  "unreal engine",
  "unrealgame",
  "bootstrappackagedgame",
  "unity",
  "unityplayer",
  "godot engine",
  "electron",
  "chromium",
  "nwjs",
  "java(tm) platform se binary",
  "openjdk platform binary",
  "microsoft windows operating system",
  "windows",
]);

const GENERIC_WIN_EXES = new Set([
  "javaw.exe",
  "java.exe",
  "unityplayer.exe",
  "hl2.exe",
  "hd-player.exe",
  "ldvboxheadless.exe",
  "androidemulatoren.exe",
]);

export function isExcludedNonGameProcess(exeName, exePath = "", windowTitle = "") {
  const lowerExe = (exeName || "").trim().toLowerCase();
  if (!lowerExe) return true;
  if (EXCLUDED_EXES.has(lowerExe)) return true;
  if (EXCLUDED_EXE_PATTERNS.some((re) => re.test(lowerExe))) return true;

  const lowerPath = (exePath || "").trim().toLowerCase().replace(/\//g, "\\");
  if (lowerPath && EXCLUDED_PATH_FRAGMENTS.some((frag) => lowerPath.includes(frag))) {
    return true;
  }

  if (lowerExe === "launcher.exe" || lowerExe === "gamelauncher.exe") {
    return true;
  }

  const lowerTitle = (windowTitle || "").toLowerCase();
  if (lowerTitle.includes("godot engine - project manager") || lowerTitle.includes("unreal editor")) {
    return true;
  }

  return false;
}

function defaultReadDirLower(dirPath) {
  try {
    return readdirSync(dirPath).map((entry) => entry.toLowerCase());
  } catch {
    return [];
  }
}

export function detectGameByPathOrEngine(
  exeName,
  exePath,
  hasVisibleWindow,
  isFullscreen = false,
  readDirLower = defaultReadDirLower,
) {
  if (isExcludedNonGameProcess(exeName, exePath)) return false;

  const lowerExe = (exeName || "").trim().toLowerCase();
  const lowerPath = (exePath || "").trim().toLowerCase().replace(/\//g, "\\");

  if (/-(?:win64|win32|wingdk)-shipping\.exe$/i.test(lowerExe)) {
    return true;
  }

  if (lowerPath) {
    if (GAME_LIBRARY_PATH_FRAGMENTS.some((frag) => lowerPath.includes(frag))) {
      return true;
    }

    if (lowerPath.includes("\\binaries\\win64\\") || lowerPath.includes("\\binaries\\win32\\")) {
      return true;
    }

    if (hasVisibleWindow || isFullscreen) {
      let dir = path.win32.dirname(exePath);
      for (let depth = 0; depth < 3 && dir && dir.length > 3; depth++) {
        const files = readDirLower(dir);
        for (const file of files) {
          if (GAME_ENGINE_SENTINEL_FILES.has(file)) return true;
          if (depth === 0 && (file.endsWith("_data") || file.endsWith(".pck") || file === "renpy")) {
            return true;
          }
        }
        const parent = path.win32.dirname(dir);
        if (parent === dir) break;
        dir = parent;
      }
    }
  }

  if (isFullscreen && lowerPath) {
    const inSystemLikeDir =
      lowerPath.includes("\\appdata\\local\\programs\\") ||
      lowerPath.includes("\\program files\\microsoft") ||
      lowerPath.includes("\\program files (x86)\\microsoft");
    if (!inSystemLikeDir) {
      return true;
    }
  }

  return false;
}

function humanizeToken(raw) {
  let s = (raw || "")
    .trim()
    .replace(/\.exe$/i, "")
    .replace(/-(?:win64|win32|wingdk)-shipping$/i, "")
    .replace(/(?:_win64|_win32|_x64|_x86|_dx12|_dx11|_vulkan|_shipping|_retail|64)$/i, "")
    .replace(/[_]+/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/([a-z])(\d)/g, "$1 $2")
    .replace(/\s+/g, " ")
    .trim();
  if (!s) return "";

  if (s === s.toLowerCase()) {
    s = s.replace(/\b[a-z]/g, (ch) => ch.toUpperCase());
  }
  return s;
}

function cleanWindowTitle(raw) {
  return (raw || "")
    .replace(/[™®©]/g, "")
    .replace(/\s*[-–—|]\s*(?:DirectX\s*\d+|DX\s*\d+|Vulkan|OpenGL|64-?bit|32-?bit|x64|Shipping).*$/i, "")
    .replace(/\s*\((?:64-?bit|32-?bit|DX\s*\d+|DirectX\s*\d+|Vulkan|OpenGL|x64)[^)]*\)\s*$/i, "")
    .replace(/\s*\[(?:DX\s*\d+|DirectX\s*\d+|Vulkan|OpenGL|64-?bit)[^\]]*\]\s*$/i, "")
    .replace(/\s+v?\d+\.\d+(?:\.\d+){0,3}(?:\s*\([^)]+\))?\s*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

function extractFolderGameName(exePath) {
  if (!exePath) return "";
  const norm = exePath.replace(/\//g, "\\");
  const steamMatch = /\\steamapps\\common\\([^\\]+)(?:\\|$)/i.exec(norm);
  if (steamMatch?.[1]) return steamMatch[1].trim();

  const epicMatch = /\\epic games\\([^\\]+)(?:\\|$)/i.exec(norm);
  if (epicMatch?.[1] && epicMatch[1].toLowerCase() !== "launcher") return epicMatch[1].trim();

  const xboxMatch = /\\xboxgames\\([^\\]+)(?:\\|$)/i.exec(norm);
  if (xboxMatch?.[1]) return xboxMatch[1].trim();

  const unrealMatch = /\\([^\\]+)\\binaries\\win(?:64|32)\\/i.exec(norm);
  if (unrealMatch?.[1] && !["engine", "game", "client", "app"].includes(unrealMatch[1].toLowerCase())) {
    return unrealMatch[1].trim();
  }

  return "";
}

export function cleanGameDisplayName({
  steamName = "",
  epicName = "",
  xboxName = "",
  productName = "",
  fileDescription = "",
  windowTitle = "",
  exePath = "",
  exeName = "",
}) {
  const pick = (candidate) => {
    const cleaned = (candidate || "").replace(/[™®©]/g, "").replace(/\s+/g, " ").trim();
    if (!cleaned || cleaned.length < 2) return "";
    if (GENERIC_PRODUCT_NAMES.has(cleaned.toLowerCase())) return "";
    return cleaned;
  };

  const fromManifest = pick(steamName) || pick(epicName) || pick(xboxName);
  if (fromManifest) return fromManifest;

  const fromTitle = pick(cleanWindowTitle(windowTitle));
  if (fromTitle && fromTitle.length <= 64) return fromTitle;

  const fromPe = pick(productName) || pick(fileDescription);
  if (fromPe && fromPe.length <= 64) return fromPe;

  const fromFolder = pick(extractFolderGameName(exePath));
  if (fromFolder) return humanizeToken(fromFolder);

  return humanizeToken(exeName) || "Jogo";
}

const steamManifestCache = new Map();
let epicManifestCache = { at: 0, entries: [] };

function readSteamAppManifests(steamappsDir) {
  const now = Date.now();
  const cached = steamManifestCache.get(steamappsDir);
  if (cached && now - cached.at < 30_000) return cached.entries;

  const entries = [];
  try {
    for (const file of readdirSync(steamappsDir)) {
      if (!/^appmanifest_\d+\.acf$/i.test(file)) continue;
      try {
        const content = readFileSync(path.join(steamappsDir, file), "utf8");
        const appId = /"appid"\s+"(\d+)"/i.exec(content)?.[1] ?? "";
        const name = /"name"\s+"([^"]+)"/i.exec(content)?.[1] ?? "";
        const installdir = /"installdir"\s+"([^"]+)"/i.exec(content)?.[1] ?? "";
        if (appId && installdir) {
          entries.push({ appId, name, installdir: installdir.toLowerCase() });
        }
      } catch {}
    }
  } catch {}
  steamManifestCache.set(steamappsDir, { at: now, entries });
  return entries;
}

function findSteamLibraryCacheRoots(steamappsDir) {
  const candidates = new Set();
  if (steamappsDir) {
    candidates.add(path.join(path.dirname(steamappsDir), "appcache", "librarycache"));
  }
  const pf86 = process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";
  const pf = process.env.ProgramFiles || "C:\\Program Files";
  candidates.add(path.join(pf86, "Steam", "appcache", "librarycache"));
  candidates.add(path.join(pf, "Steam", "appcache", "librarycache"));
  candidates.add("D:\\Steam\\appcache\\librarycache");
  candidates.add("E:\\Steam\\appcache\\librarycache");
  return Array.from(candidates).filter((dir) => existsSync(dir));
}

function findSteamCachedArtwork(appId, steamappsDir) {
  const roots = findSteamLibraryCacheRoots(steamappsDir);
  for (const root of roots) {
    const subDir = path.join(root, appId);
    if (existsSync(subDir)) {
      const preferredInSub = [
        "library_600x900.jpg",
        "library_600x900_2x.jpg",
        "library_capsule.jpg",
        "library_capsule_2x.jpg",
        "header.jpg",
        "header_2x.jpg",
        "library_600x900.png",
        "header.png",
      ];
      for (const fname of preferredInSub) {
        const full = path.join(subDir, fname);
        if (existsSync(full)) return { filePath: full, isCoverArt: true };
      }

      try {
        const items = readdirSync(subDir);
        for (const item of items) {
          const full = path.join(subDir, item);
          const lower = item.toLowerCase();
          if (/^[0-9a-f]{32,40}\.(?:jpg|jpeg|png)$/i.test(lower)) {
            return { filePath: full, isCoverArt: false };
          }
          if (statSync(full).isDirectory()) {
            for (const fname of ["library_600x900.jpg", "library_capsule.jpg", "header.jpg"]) {
              const nested = path.join(full, fname);
              if (existsSync(nested)) return { filePath: nested, isCoverArt: true };
            }
          }
        }
      } catch {}
    }

    const preferredFlat = [
      { file: `${appId}_library_600x900.jpg`, isCoverArt: true },
      { file: `${appId}_library_capsule.jpg`, isCoverArt: true },
      { file: `${appId}_header.jpg`, isCoverArt: true },
      { file: `${appId}_icon.jpg`, isCoverArt: false },
      { file: `${appId}_icon.png`, isCoverArt: false },
    ];
    for (const item of preferredFlat) {
      const full = path.join(root, item.file);
      if (existsSync(full)) return { filePath: full, isCoverArt: item.isCoverArt };
    }
  }
  return null;
}

export function findSteamMetadataForExe(exePath) {
  if (!exePath) return null;
  const norm = exePath.replace(/\//g, "\\");
  const match = /^(.*\\steamapps)\\common\\([^\\]+)(?:\\|$)/i.exec(norm);
  if (!match) return null;
  const steamappsDir = match[1];
  const gameFolder = match[2].toLowerCase();
  const manifests = readSteamAppManifests(steamappsDir);
  const found = manifests.find((m) => m.installdir === gameFolder);
  if (!found) {
    return { appId: "", name: match[2], artwork: null };
  }
  const artwork = findSteamCachedArtwork(found.appId, steamappsDir);
  return { appId: found.appId, name: found.name, artwork };
}

export function findEpicNameForExe(exePath) {
  if (!exePath) return "";
  const lowerExePath = exePath.replace(/\//g, "\\").toLowerCase();
  const now = Date.now();
  if (now - epicManifestCache.at > 30_000) {
    const entries = [];
    const manifestDir = path.join(
      process.env.ProgramData || "C:\\ProgramData",
      "Epic",
      "EpicGamesLauncher",
      "Data",
      "Manifests",
    );
    if (existsSync(manifestDir)) {
      try {
        for (const f of readdirSync(manifestDir)) {
          if (!f.endsWith(".item")) continue;
          try {
            const parsed = JSON.parse(readFileSync(path.join(manifestDir, f), "utf8"));
            if (parsed?.InstallLocation && parsed?.DisplayName) {
              entries.push({
                installLocation: String(parsed.InstallLocation).replace(/\//g, "\\").toLowerCase().replace(/\\+$/, ""),
                displayName: String(parsed.DisplayName),
              });
            }
          } catch {}
        }
      } catch {}
    }
    epicManifestCache = { at: now, entries };
  }

  for (const item of epicManifestCache.entries) {
    if (lowerExePath.startsWith(`${item.installLocation}\\`)) {
      return item.displayName;
    }
  }
  return "";
}

export function findXboxMetadataForExe(exePath) {
  if (!exePath) return null;
  let dir = path.win32.dirname(exePath);
  for (let depth = 0; depth < 4 && dir && dir.length > 3; depth++) {
    const mgc = path.join(dir, "MicrosoftGame.config");
    if (existsSync(mgc)) {
      try {
        const xml = readFileSync(mgc, "utf8");
        const name = /DefaultDisplayName="([^"]+)"/i.exec(xml)?.[1] ?? "";
        const logoRel =
          /Square480x480Logo="([^"]+)"/i.exec(xml)?.[1] ??
          /Square150x150Logo="([^"]+)"/i.exec(xml)?.[1] ??
          /StoreLogo="([^"]+)"/i.exec(xml)?.[1] ??
          "";
        const logoPath = logoRel ? path.join(dir, logoRel) : "";
        return {
          name: name.startsWith("ms-resource:") ? "" : name,
          logoPath: logoPath && existsSync(logoPath) ? logoPath : "",
        };
      } catch {}
    }

    const appx = path.join(dir, "AppxManifest.xml");
    if (existsSync(appx)) {
      try {
        const xml = readFileSync(appx, "utf8");
        const name = /<DisplayName>([^<]+)<\/DisplayName>/i.exec(xml)?.[1] ?? "";
        const logoRel = /Square150x150Logo="([^"]+)"/i.exec(xml)?.[1] ?? /<Logo>([^<]+)<\/Logo>/i.exec(xml)?.[1] ?? "";
        let logoPath = "";
        if (logoRel) {
          const direct = path.join(dir, logoRel);
          if (existsSync(direct)) {
            logoPath = direct;
          } else {
            const ext = path.extname(logoRel);
            const base = logoRel.slice(0, -ext.length);
            for (const suffix of [".scale-200", ".scale-150", ".scale-100"]) {
              const scaled = path.join(dir, `${base}${suffix}${ext}`);
              if (existsSync(scaled)) {
                logoPath = scaled;
                break;
              }
            }
          }
        }
        return {
          name: name.startsWith("ms-resource:") ? "" : name,
          logoPath,
        };
      } catch {}
    }

    const parent = path.win32.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

const WIN_WORKER_SCRIPT = `
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$code = @"
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

public static class LudraWinScanner {
  public class WindowMeta {
    public string Title;
    public bool Fullscreen;
  }

  delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

  [DllImport("user32.dll")]
  static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

  [DllImport("user32.dll")]
  static extern bool IsWindowVisible(IntPtr hWnd);

  [DllImport("user32.dll")]
  static extern bool IsIconic(IntPtr hWnd);

  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

  [DllImport("user32.dll")]
  static extern int GetWindowTextLength(IntPtr hWnd);

  [DllImport("user32.dll")]
  static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

  [StructLayout(LayoutKind.Sequential)]
  struct RECT { public int Left, Top, Right, Bottom; }

  [DllImport("user32.dll")]
  static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

  [DllImport("user32.dll")]
  static extern IntPtr MonitorFromWindow(IntPtr hwnd, uint dwFlags);

  [StructLayout(LayoutKind.Sequential)]
  struct MONITORINFO {
    public int cbSize;
    public RECT rcMonitor;
    public RECT rcWork;
    public uint dwFlags;
  }

  [DllImport("user32.dll")]
  static extern bool GetMonitorInfo(IntPtr hMonitor, ref MONITORINFO lpmi);

  [DllImport("kernel32.dll", SetLastError = true)]
  static extern IntPtr OpenProcess(uint access, bool inherit, int pid);

  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern bool QueryFullProcessImageName(IntPtr hProcess, int flags, StringBuilder text, ref int size);

  [DllImport("kernel32.dll", SetLastError = true)]
  static extern bool CloseHandle(IntPtr hObject);

  [ComImport, Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IShellItemImageFactory {
    void GetImage([In, MarshalAs(UnmanagedType.Struct)] SIZE size, [In] int flags, [Out] out IntPtr phbm);
  }

  [StructLayout(LayoutKind.Sequential)]
  struct SIZE { public int cx; public int cy; }

  [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
  static extern void SHCreateItemFromParsingName(
    [MarshalAs(UnmanagedType.LPWStr)] string pszPath,
    IntPtr pbc,
    [MarshalAs(UnmanagedType.LPStruct)] Guid riid,
    [MarshalAs(UnmanagedType.Interface)] out IShellItemImageFactory ppv
  );

  [DllImport("gdi32.dll")]
  static extern bool DeleteObject(IntPtr hObject);

  [DllImport("gdi32.dll")]
  static extern int GetObject(IntPtr hgdiobj, int cbBuffer, out DIBSECTION lpvObject);

  [StructLayout(LayoutKind.Sequential)]
  struct BITMAP {
    public int bmType, bmWidth, bmHeight, bmWidthBytes;
    public ushort bmPlanes, bmBitsPixel;
    public IntPtr bmBits;
  }

  [StructLayout(LayoutKind.Sequential)]
  struct BITMAPINFOHEADER {
    public uint biSize;
    public int biWidth, biHeight;
    public ushort biPlanes, biBitCount;
    public uint biCompression, biSizeImage;
    public int biXPelsPerMeter, biYPelsPerMeter;
    public uint biClrUsed, biClrImportant;
  }

  [StructLayout(LayoutKind.Sequential)]
  struct DIBSECTION {
    public BITMAP dsBm;
    public BITMAPINFOHEADER dsBmih;
    public uint dsBitfield0, dsBitfield1, dsBitfield2;
    public IntPtr dshSection;
    public uint dsOffset;
  }

  public static Dictionary<uint, WindowMeta> CollectVisibleWindows() {
    var map = new Dictionary<uint, WindowMeta>();
    EnumWindows((hWnd, lParam) => {
      if (!IsWindowVisible(hWnd)) return true;
      bool iconic = IsIconic(hWnd);
      int w = 0, h = 0;
      if (!iconic) {
        RECT rc;
        if (!GetWindowRect(hWnd, out rc)) return true;
        w = rc.Right - rc.Left;
        h = rc.Bottom - rc.Top;
        if (w < 200 || h < 150) return true;
      }

      int len = GetWindowTextLength(hWnd);
      string title = "";
      if (len > 0) {
        var sb = new StringBuilder(len + 2);
        GetWindowText(hWnd, sb, sb.Capacity);
        title = sb.ToString().Trim();
      }
      if (string.IsNullOrEmpty(title)) return true;

      uint pid;
      GetWindowThreadProcessId(hWnd, out pid);
      if (pid == 0) return true;

      bool fullscreen = false;
      if (!iconic) {
        IntPtr hMon = MonitorFromWindow(hWnd, 2);
        if (hMon != IntPtr.Zero) {
          var mi = new MONITORINFO { cbSize = Marshal.SizeOf(typeof(MONITORINFO)) };
          if (GetMonitorInfo(hMon, ref mi)) {
            int mw = mi.rcMonitor.Right - mi.rcMonitor.Left;
            int mh = mi.rcMonitor.Bottom - mi.rcMonitor.Top;
            if (mw > 0 && mh > 0 && w >= (int)(mw * 0.95) && h >= (int)(mh * 0.95)) {
              fullscreen = true;
            }
          }
        }
      }

      WindowMeta existing;
      if (!map.TryGetValue(pid, out existing) || (fullscreen && !existing.Fullscreen)) {
        map[pid] = new WindowMeta { Title = title, Fullscreen = fullscreen };
      }
      return true;
    }, IntPtr.Zero);
    return map;
  }

  public static string TryGetProcessPath(int pid) {
    IntPtr h = OpenProcess(0x1000, false, pid);
    if (h == IntPtr.Zero) return "";
    try {
      int size = 1024;
      var sb = new StringBuilder(size);
      if (QueryFullProcessImageName(h, 0, sb, ref size)) {
        return sb.ToString();
      }
      return "";
    } finally {
      CloseHandle(h);
    }
  }

  public static string ExtractPngBase64(string exePath, int size) {
    if (string.IsNullOrEmpty(exePath) || !File.Exists(exePath)) return "";
    IntPtr hBmp = IntPtr.Zero;
    try {
      var iid = new Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b");
      IShellItemImageFactory factory;
      SHCreateItemFromParsingName(exePath, IntPtr.Zero, iid, out factory);
      var sz = new SIZE { cx = size, cy = size };
      // SIIGBF_ICONONLY (0x4) | SIIGBF_BIGGERSIZEOK (0x1)
      factory.GetImage(sz, 0x05, out hBmp);
      if (hBmp == IntPtr.Zero) return "";

      DIBSECTION ds;
      if (GetObject(hBmp, Marshal.SizeOf(typeof(DIBSECTION)), out ds) != 0 &&
          ds.dsBm.bmBitsPixel == 32 &&
          ds.dsBm.bmBits != IntPtr.Zero &&
          ds.dsBm.bmWidth > 0 &&
          Math.Abs(ds.dsBmih.biHeight) > 0) {
        int w = ds.dsBm.bmWidth;
        int h = Math.Abs(ds.dsBmih.biHeight);
        int srcStride = ds.dsBm.bmWidthBytes;
        bool topDown = ds.dsBmih.biHeight < 0;

        using (var bmp = new Bitmap(w, h, PixelFormat.Format32bppArgb)) {
          var rect = new Rectangle(0, 0, w, h);
          var data = bmp.LockBits(rect, ImageLockMode.WriteOnly, PixelFormat.Format32bppArgb);
          try {
            byte[] row = new byte[w * 4];
            for (int y = 0; y < h; y++) {
              int srcY = topDown ? y : (h - 1 - y);
              IntPtr srcPtr = IntPtr.Add(ds.dsBm.bmBits, srcY * srcStride);
              IntPtr dstPtr = IntPtr.Add(data.Scan0, y * data.Stride);
              Marshal.Copy(srcPtr, row, 0, row.Length);
              Marshal.Copy(row, 0, dstPtr, row.Length);
            }
          } finally {
            bmp.UnlockBits(data);
          }
          using (var ms = new MemoryStream()) {
            bmp.Save(ms, ImageFormat.Png);
            return Convert.ToBase64String(ms.ToArray());
          }
        }
      }

      using (var bmp = Image.FromHbitmap(hBmp))
      using (var ms = new MemoryStream()) {
        bmp.Save(ms, ImageFormat.Png);
        return Convert.ToBase64String(ms.ToArray());
      }
    } catch {
      try {
        using (var ico = Icon.ExtractAssociatedIcon(exePath)) {
          if (ico == null) return "";
          using (var bmp = ico.ToBitmap())
          using (var ms = new MemoryStream()) {
            bmp.Save(ms, ImageFormat.Png);
            return Convert.ToBase64String(ms.ToArray());
          }
        }
      } catch {
        return "";
      }
    } finally {
      if (hBmp != IntPtr.Zero) DeleteObject(hBmp);
    }
  }
}
"@
Add-Type -TypeDefinition $code -ReferencedAssemblies System.Drawing
$peCache = @{}
Write-Output "__READY__"
[Console]::Out.Flush()

while ($null -ne ($line = [Console]::In.ReadLine())) {
  if ($line -eq "SCAN") {
    $winMap = [LudraWinScanner]::CollectVisibleWindows()
    $out = New-Object System.Collections.Generic.List[object]
    $seenNoWin = New-Object System.Collections.Generic.HashSet[string]
    foreach ($p in [System.Diagnostics.Process]::GetProcesses()) {
      try {
        $pidU = [uint32]$p.Id
        $exe = ($p.ProcessName + ".exe").ToLowerInvariant()
        $hasWin = $winMap.ContainsKey($pidU)
        $exePath = ""
        if (-not $hasWin) {
          if (-not $seenNoWin.Add($exe)) { continue }
          $exePath = [LudraWinScanner]::TryGetProcessPath($p.Id)
          $out.Add([PSCustomObject]@{ n = $exe; t = ""; p = $exePath; d = ""; r = ""; w = $false; f = $false })
          continue
        }
        $wm = $winMap[$pidU]
        $exePath = [LudraWinScanner]::TryGetProcessPath($p.Id)
        $desc = ""
        $prod = ""
        if ($exePath) {
          if ($peCache.ContainsKey($exePath)) {
            $cachedPe = $peCache[$exePath]
            $desc = $cachedPe.d
            $prod = $cachedPe.r
          } else {
            try {
              $vi = [System.Diagnostics.FileVersionInfo]::GetVersionInfo($exePath)
              if ($vi.FileDescription) { $desc = $vi.FileDescription.Trim() }
              if ($vi.ProductName) { $prod = $vi.ProductName.Trim() }
            } catch {}
            $peCache[$exePath] = @{ d = $desc; r = $prod }
          }
        }
        $out.Add([PSCustomObject]@{
          n = $exe
          t = $wm.Title
          p = $exePath
          d = $desc
          r = $prod
          w = $true
          f = $wm.Fullscreen
        })
      } catch {}
    }
    $json = ConvertTo-Json -InputObject $out -Compress
    Write-Output ("__SCAN__" + $json)
    [Console]::Out.Flush()
  } elseif ($line.StartsWith("ICON:")) {
    $targetPath = $line.Substring(5)
    $b64 = [LudraWinScanner]::ExtractPngBase64($targetPath, 128)
    Write-Output ("__ICON__" + $b64)
    [Console]::Out.Flush()
  }
}
`;

function parseCsvLine(line) {
  const fields = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      fields.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  fields.push(cur);
  return fields;
}

function execFileAsync(file, args, timeout) {
  return new Promise((resolve) => {
    execFile(file, args, { windowsHide: true, maxBuffer: 4 * 1024 * 1024, timeout }, (err, stdout) => {
      if (err || !stdout) return resolve("");
      resolve(stdout);
    });
  });
}

async function fallbackTasklistScan() {
  if (process.platform === "win32") {
    const fastOut = await execFileAsync("tasklist", ["/FO", "CSV", "/NH"], 3000);
    if (!fastOut) return [];
    const names = [];
    const genericPresent = new Set();
    for (const rawLine of fastOut.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;
      const name = parseCsvLine(line)[0]?.trim().toLowerCase() ?? "";
      if (!name) continue;
      names.push(name);
      if (GENERIC_WIN_EXES.has(name)) genericPresent.add(name);
    }

    const titledByExe = new Map();
    if (genericPresent.size > 0) {
      await Promise.all(
        Array.from(genericPresent).map(async (exe) => {
          const vOut = await execFileAsync("tasklist", ["/FO", "CSV", "/NH", "/V", "/FI", `IMAGENAME eq ${exe}`], 3000);
          if (!vOut) return;
          const entries = [];
          for (const rawLine of vOut.split(/\r?\n/)) {
            const line = rawLine.trim();
            if (!line || !line.startsWith('"')) continue;
            const fields = parseCsvLine(line);
            const name = fields[0]?.trim().toLowerCase() ?? "";
            if (!name) continue;
            const title = fields.length >= 9 ? (fields[fields.length - 1]?.trim() ?? "") : "";
            entries.push({ name, title });
          }
          if (entries.length > 0) titledByExe.set(exe, entries);
        }),
      );
    }

    const list = [];
    const emitted = new Set();
    for (const name of names) {
      if (titledByExe.has(name)) {
        if (!emitted.has(name)) {
          emitted.add(name);
          list.push(...(titledByExe.get(name) ?? []));
        }
      } else {
        list.push({ name, title: "" });
      }
    }
    return list;
  }

  const psOut = await execFileAsync("ps", ["-eo", "comm=,args="], 3000);
  if (!psOut) return [];
  return psOut
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      const idx = trimmed.search(/\s/);
      const name = (idx >= 0 ? trimmed.slice(0, idx) : trimmed).toLowerCase();
      const title = idx >= 0 ? trimmed.slice(idx + 1).trim() : "";
      return { name, title };
    })
    .filter((p) => Boolean(p.name));
}

export function createLocalGameScanner() {
  const iconStore = new Map();
  const iconKeyByExe = new Map();
  const seenFullscreenPaths = new Set();

  let worker = null;
  let workerReady = false;
  let readyPromise = null;
  let stdoutBuf = "";
  let queue = Promise.resolve();
  let pendingResolver = null;

  function registerIconBuffer(cacheId, buffer, mime, isCoverArt) {
    const key = createHash("sha1").update(cacheId).digest("hex").slice(0, 16);
    iconStore.set(key, { buffer, mime });
    const url = `/__ludra/game-icon?key=${key}${isCoverArt ? "&cover=1" : ""}`;
    return { url, isCoverArt };
  }

  function ensureWorker() {
    if (process.platform !== "win32") return Promise.resolve(false);
    if (worker && workerReady && !worker.killed) return Promise.resolve(true);
    if (readyPromise) return readyPromise;

    readyPromise = new Promise((resolve) => {
      let settled = false;
      const done = (ok) => {
        if (settled) return;
        settled = true;
        readyPromise = null;
        resolve(ok);
      };

      try {
        const encoded = Buffer.from(WIN_WORKER_SCRIPT, "utf16le").toString("base64");
        const child = spawn(
          "powershell.exe",
          ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded],
          { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] },
        );
        worker = child;
        workerReady = false;
        stdoutBuf = "";

        const bootTimeout = setTimeout(() => {
          if (!workerReady) {
            try {
              child.kill();
            } catch {}
            worker = null;
            done(false);
          }
        }, 6000);

        child.stdout.on("data", (chunk) => {
          stdoutBuf += chunk.toString("utf8");
          let nl = stdoutBuf.indexOf("\n");
          while (nl >= 0) {
            const line = stdoutBuf.slice(0, nl).replace(/\r$/, "");
            stdoutBuf = stdoutBuf.slice(nl + 1);
            if (line === "__READY__") {
              clearTimeout(bootTimeout);
              workerReady = true;
              done(true);
            } else if (pendingResolver && (line.startsWith("__SCAN__") || line.startsWith("__ICON__"))) {
              const resolver = pendingResolver;
              pendingResolver = null;
              resolver(line);
            }
            nl = stdoutBuf.indexOf("\n");
          }
        });

        child.on("exit", () => {
          clearTimeout(bootTimeout);
          workerReady = false;
          worker = null;
          if (pendingResolver) {
            const resolver = pendingResolver;
            pendingResolver = null;
            resolver("");
          }
          done(false);
        });

        child.on("error", () => {
          clearTimeout(bootTimeout);
          workerReady = false;
          worker = null;
          done(false);
        });
      } catch {
        worker = null;
        done(false);
      }
    });

    return readyPromise;
  }

  function sendWorkerCommand(cmd, expectedPrefix, timeoutMs = 4000) {
    const run = async () => {
      const ok = await ensureWorker();
      if (!ok || !worker?.stdin?.writable) return "";
      return await new Promise((resolve) => {
        const timer = setTimeout(() => {
          if (pendingResolver) {
            pendingResolver = null;
            resolve("");
          }
        }, timeoutMs);
        pendingResolver = (line) => {
          clearTimeout(timer);
          resolve(line.startsWith(expectedPrefix) ? line.slice(expectedPrefix.length) : "");
        };
        try {
          worker.stdin.write(`${cmd}\n`);
        } catch {
          clearTimeout(timer);
          pendingResolver = null;
          resolve("");
        }
      });
    };

    const next = queue.then(run, run);
    queue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  async function resolveIconForGame(exePath, steamMeta, xboxMeta) {
    const cacheKey = (exePath || "").toLowerCase();
    if (cacheKey && iconKeyByExe.has(cacheKey)) {
      return iconKeyByExe.get(cacheKey);
    }

    if (xboxMeta?.logoPath && existsSync(xboxMeta.logoPath)) {
      try {
        const buf = readFileSync(xboxMeta.logoPath);
        if (buf.length > 0) {
          const mime = xboxMeta.logoPath.toLowerCase().endsWith(".jpg") ? "image/jpeg" : "image/png";
          const res = registerIconBuffer(`xbox:${xboxMeta.logoPath}`, buf, mime, false);
          if (cacheKey) iconKeyByExe.set(cacheKey, res);
          return res;
        }
      } catch {}
    }

    if (steamMeta?.artwork?.filePath && existsSync(steamMeta.artwork.filePath)) {
      try {
        const buf = readFileSync(steamMeta.artwork.filePath);
        if (buf.length > 0) {
          const lower = steamMeta.artwork.filePath.toLowerCase();
          const mime = lower.endsWith(".png") ? "image/png" : "image/jpeg";
          const res = registerIconBuffer(
            `steam:${steamMeta.artwork.filePath}`,
            buf,
            mime,
            steamMeta.artwork.isCoverArt,
          );
          if (cacheKey) iconKeyByExe.set(cacheKey, res);
          return res;
        }
      } catch {}
    }

    if (exePath && existsSync(exePath)) {
      const b64 = await sendWorkerCommand(`ICON:${exePath}`, "__ICON__", 3500);
      if (b64) {
        try {
          const buf = Buffer.from(b64, "base64");
          if (buf.length > 64) {
            const res = registerIconBuffer(`exe:${cacheKey}`, buf, "image/png", false);
            iconKeyByExe.set(cacheKey, res);
            return res;
          }
        } catch {}
      }
    }

    const empty = { url: "", isCoverArt: false };
    if (cacheKey) iconKeyByExe.set(cacheKey, empty);
    return empty;
  }

  async function scan() {
    if (process.platform !== "win32") {
      return fallbackTasklistScan();
    }

    const rawJson = await sendWorkerCommand("SCAN", "__SCAN__", 4500);
    if (!rawJson) {
      return fallbackTasklistScan();
    }

    let rawList;
    try {
      const parsed = JSON.parse(rawJson);
      rawList = Array.isArray(parsed) ? parsed : parsed ? [parsed] : [];
    } catch {
      return fallbackTasklistScan();
    }

    const activePaths = new Set();
    for (const item of rawList) {
      const p = String(item?.p || "").toLowerCase();
      if (p) activePaths.add(p);
    }
    for (const prevPath of Array.from(seenFullscreenPaths)) {
      if (!activePaths.has(prevPath)) seenFullscreenPaths.delete(prevPath);
    }

    const results = [];
    for (const item of rawList) {
      const name = String(item?.n || "").toLowerCase();
      if (!name) continue;
      const title = String(item?.t || "");
      const exePath = String(item?.p || "");
      const lowerExePath = exePath.toLowerCase();
      const fileDescription = String(item?.d || "");
      const productName = String(item?.r || "");
      const hasWindow = Boolean(item?.w);
      const isFullscreen = Boolean(item?.f) || (Boolean(lowerExePath) && seenFullscreenPaths.has(lowerExePath));
      if (Boolean(item?.f) && lowerExePath && !isExcludedNonGameProcess(name, exePath, title)) {
        seenFullscreenPaths.add(lowerExePath);
      }

      const gameHint = detectGameByPathOrEngine(name, exePath, hasWindow, isFullscreen);
      if (!gameHint) {
        results.push({ name, title });
        continue;
      }

      const steamMeta = findSteamMetadataForExe(exePath);
      const epicName = steamMeta ? "" : findEpicNameForExe(exePath);
      const xboxMeta = !steamMeta && !epicName ? findXboxMetadataForExe(exePath) : null;
      const detectedName = cleanGameDisplayName({
        steamName: steamMeta?.name || "",
        epicName,
        xboxName: xboxMeta?.name || "",
        productName,
        fileDescription,
        windowTitle: title,
        exePath,
        exeName: name,
      });

      const icon = await resolveIconForGame(exePath, steamMeta, xboxMeta);

      results.push({
        name,
        title,
        path: exePath,
        productName,
        fileDescription,
        gameHint: true,
        detectedName,
        iconUrl: icon.url || undefined,
        isCoverArt: icon.isCoverArt || undefined,
      });
    }

    return results;
  }

  function getIconByKey(key) {
    return iconStore.get(key) ?? null;
  }

  function dispose() {
    try {
      worker?.kill();
    } catch {}
    worker = null;
    workerReady = false;
  }

  return { scan, getIconByKey, dispose };
}
