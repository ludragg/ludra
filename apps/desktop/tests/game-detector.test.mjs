import assert from "node:assert/strict";
import {
  cleanGameDisplayName,
  detectGameByPathOrEngine,
  isExcludedNonGameProcess,
} from "../scripts/local-game-scanner.mjs";

const nonGames = [
  ["chrome.exe", "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "YouTube - Google Chrome"],
  ["Code.exe", "C:\\Users\\user\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe", "ludra - Visual Studio Code"],
  ["Discord.exe", "C:\\Users\\user\\AppData\\Local\\Discord\\app-1.0\\Discord.exe", "Discord"],
  ["Spotify.exe", "C:\\Users\\user\\AppData\\Roaming\\Spotify\\Spotify.exe", "Spotify"],
  ["steam.exe", "C:\\Program Files (x86)\\Steam\\steam.exe", "Steam"],
  ["steamwebhelper.exe", "C:\\Program Files (x86)\\Steam\\bin\\cef\\steamwebhelper.exe", "Steam"],
  [
    "EpicGamesLauncher.exe",
    "C:\\Program Files (x86)\\Epic Games\\Launcher\\Portal\\Binaries\\Win64\\EpicGamesLauncher.exe",
    "Epic Games Launcher",
  ],
  ["EADesktop.exe", "C:\\Program Files\\Electronic Arts\\EA Desktop\\EA Desktop\\EADesktop.exe", "EA"],
  ["RiotClientUx.exe", "C:\\Riot Games\\Riot Client\\UX\\RiotClientUx.exe", "Riot Client"],
  ["UnityCrashHandler64.exe", "D:\\SteamLibrary\\steamapps\\common\\MyGame\\UnityCrashHandler64.exe", ""],
  ["EasyAntiCheat_EOS.exe", "D:\\SteamLibrary\\steamapps\\common\\MyGame\\EasyAntiCheat\\EasyAntiCheat_EOS.exe", ""],
  ["obs64.exe", "C:\\Program Files\\obs-studio\\bin\\64bit\\obs64.exe", "OBS 30.2"],
  ["explorer.exe", "C:\\Windows\\explorer.exe", "Downloads"],
];

for (const [exe, p, title] of nonGames) {
  assert.equal(isExcludedNonGameProcess(exe, p, title), true, `${exe} deveria ser excluído como não-jogo`);
  assert.equal(
    detectGameByPathOrEngine(exe, p, true, true, () => []),
    false,
    `${exe} NUNCA pode ser detectado como jogo mesmo em tela cheia`,
  );
}

assert.equal(
  detectGameByPathOrEngine(
    "ForzaHorizon5.exe",
    "D:\\SteamLibrary\\steamapps\\common\\ForzaHorizon5\\ForzaHorizon5.exe",
    true,
    false,
    () => [],
  ),
  true,
  "Jogo Steam fora do catálogo de 42 deve ser detectado",
);

assert.equal(
  detectGameByPathOrEngine(
    "Schedule I.exe",
    "C:\\Program Files (x86)\\Steam\\steamapps\\common\\Schedule I\\Schedule I.exe",
    false,
    false,
    () => [],
  ),
  true,
  "Jogo Steam minimizado / em tela de carregamento deve continuar detectado",
);

assert.equal(
  detectGameByPathOrEngine("REPO.exe", "D:\\Jogos\\REPO\\REPO.exe", true, false, () => [
    "unityplayer.dll",
    "repo_data",
  ]),
  true,
  "Jogo Unity em pasta personalizada deve ser detectado por UnityPlayer.dll",
);

assert.equal(
  detectGameByPathOrEngine(
    "MyIndie-Win64-Shipping.exe",
    "E:\\CustomDir\\MyIndie\\Binaries\\Win64\\MyIndie-Win64-Shipping.exe",
    true,
    false,
    () => [],
  ),
  true,
  "Jogo Unreal Engine (-Win64-Shipping.exe) deve ser detectado em qualquer pasta",
);

assert.equal(
  detectGameByPathOrEngine("Balatro.exe", "D:\\Downloads\\Balatro\\Balatro.exe", true, false, () => [
    "love.dll",
    "sdl2.dll",
  ]),
  true,
  "Jogo indie LÖVE/Steam em pasta livre deve ser detectado",
);

assert.equal(
  detectGameByPathOrEngine("RetroGame.exe", "D:\\Retro\\RetroGame.exe", true, true, () => []),
  true,
  "Jogo standalone em tela cheia fora de pastas de sistema deve ser detectado",
);

assert.equal(
  cleanGameDisplayName({
    steamName: "Forza Horizon 5",
    windowTitle: "Forza Horizon 5",
    exeName: "ForzaHorizon5.exe",
  }),
  "Forza Horizon 5",
);

assert.equal(
  cleanGameDisplayName({
    productName: "Unreal Engine",
    windowTitle: "Silent Hill 2 - DirectX 12 (64-bit)",
    exeName: "SHProto-Win64-Shipping.exe",
  }),
  "Silent Hill 2",
);

assert.equal(
  cleanGameDisplayName({
    productName: "BootstrapPackagedGame",
    windowTitle: "",
    exePath: "D:\\Epic Games\\AlanWake2\\AlanWake2\\Binaries\\Win64\\AlanWake2-Win64-Shipping.exe",
    exeName: "AlanWake2-Win64-Shipping.exe",
  }),
  "Alan Wake 2",
);

console.log("Todos os testes do detector universal de jogos passaram com sucesso!");
