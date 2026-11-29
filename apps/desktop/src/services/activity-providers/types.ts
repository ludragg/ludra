import catalogData from "@/data/games-catalog.json";

export type ActivityType = "playing" | "listening" | "watching";
export type ActivitySource = "desktop" | "steam" | "mock";

export interface CatalogGame {
  id: string;
  name: string;
  accent: string;
  monogram: string;
  executables: {
    win32: string[];
    darwin: string[];
    linux: string[];
  };
  pathHints?: string[];
  iconUrl: string;
  coverUrl?: string;
  iconSource?: string;
  iconLicenseNote?: string;
}

export interface RegisteredGame {
  gameId: string;
  name: string;
  iconUrl: string;
  executable?: string;
  custom: boolean;
  sharing: boolean;
  ignored: boolean;
  lastPlayedAt: number;
  totalPlaytimeMs: number;
}

export interface UserActivity {
  gameId?: string;
  type: ActivityType;
  name: string;
  iconUrl?: string;
  coverUrl?: string;
  startedAt: number;
  source: ActivitySource;
}

export interface ActivityPrivacy {
  showActivity: boolean;
  showElapsed: boolean;
}

export interface ActivityProvider {
  readonly id: ActivitySource;
  readonly label: string;
  start(): void;
  stop(): void;
  getCurrentActivity(): Promise<UserActivity | null>;
}

export const GAME_CATALOG_VERSION: string = catalogData.version;
export const GAME_CATALOG: CatalogGame[] = catalogData.games as CatalogGame[];

const GAME_BY_ID = new Map<string, CatalogGame>(GAME_CATALOG.map((g) => [g.id.toLowerCase(), g]));

function normalizeGameQuery(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[™®©]/g, "")
    .replace(/\.exe$/i, "")
    .replace(/[_:/\\-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const GAME_ALIASES: Record<string, string> = {
  "battlefield 6": "bf6",
  "battlefield 2042": "bf6",
  bf2042: "bf6",
  "counter strike 2": "cs2",
  "counter strike global offensive": "cs2",
  "cs 2": "cs2",
  csgo: "cs2",
  "cs go": "cs2",
  val: "valorant",
  "valorant win64 shipping": "valorant",
  league: "lol",
  "league of legends": "lol",
  "league of legends tm client": "lol",
  leagueclient: "lol",
  "minecraft java edition": "minecraft",
  "minecraft launcher": "minecraft",
  "grand theft auto v": "gtav",
  "grand theft auto 5": "gtav",
  "gta 5": "gtav",
  "gta v": "gtav",
  gta5: "gtav",
  "garena free fire": "freefire",
  "free fire max": "freefire",
  "dota 2": "dota2",
  rl: "rocketleague",
  apex: "apex",
  overwatch: "overwatch2",
  ow2: "overwatch2",
  "call of duty warzone": "cod",
  warzone: "cod",
  "call of duty modern warfare": "cod",
  "call of duty black ops 6": "cod",
  "baldurs gate 3": "bg3",
  "baldur's gate 3": "bg3",
  "rainbow six": "r6",
  "rainbow six siege": "r6",
  "tom clancy's rainbow six siege": "r6",
  "tom clancys rainbow six siege": "r6",
  "dead by daylight": "dbd",
  cyberpunk: "cyberpunk",
  "playerunknown's battlegrounds": "pubg",
  "pubg battlegrounds": "pubg",
  stardew: "stardew",
  "hollow knight": "hollowknight",
  "helldivers 2": "helldivers2",
  "ea fc 25": "eafc25",
  "ea sports fc 25": "eafc25",
  fc25: "eafc25",
  "fc 25": "eafc25",
  "red dead 2": "rdr2",
  "red dead redemption 2": "rdr2",
  "witcher 3": "witcher3",
  "the witcher 3 wild hunt": "witcher3",
  genshin: "genshin",
  "team fortress 2": "tf2",
  "left 4 dead 2": "l4d2",
  phasmo: "phasmophobia",
  tarkov: "tarkov",
  eft: "tarkov",
  "world of warcraft": "wow",
  "path of exile 2": "poe2",
  "poe 2": "poe2",
  "diablo 4": "diablo4",
  "diablo iv": "diablo4",
  "sea of thieves": "sot",
};

const GAME_BY_EXE = new Map<string, CatalogGame>();
const GAME_BY_NORM_NAME = new Map<string, CatalogGame>();

for (const g of GAME_CATALOG) {
  GAME_BY_NORM_NAME.set(normalizeGameQuery(g.name), g);
  const allExes = [...(g.executables?.win32 ?? []), ...(g.executables?.darwin ?? []), ...(g.executables?.linux ?? [])];
  for (const exe of allExes) {
    const clean = exe.trim().toLowerCase();
    if (clean) {
      GAME_BY_EXE.set(clean, g);
      GAME_BY_EXE.set(clean.replace(/\.exe$/i, ""), g);
    }
  }
}

export function getGame(idOrName: string): CatalogGame | undefined {
  const raw = idOrName.trim();
  if (!raw) return undefined;

  const lower = raw.toLowerCase();
  const direct = GAME_BY_ID.get(lower);
  if (direct) return direct;

  const baseName = lower.split(/[\\/]/).pop() ?? lower;
  const byExe = GAME_BY_EXE.get(baseName) ?? GAME_BY_EXE.get(baseName.replace(/\.exe$/i, ""));
  if (byExe) return byExe;

  const norm = normalizeGameQuery(baseName);
  if (!norm) return undefined;

  const byNorm = GAME_BY_NORM_NAME.get(norm);
  if (byNorm) return byNorm;

  const aliasedId = GAME_ALIASES[norm];
  if (aliasedId) {
    return GAME_BY_ID.get(aliasedId);
  }

  return GAME_CATALOG.find((g) => g.pathHints?.some((hint) => norm.includes(normalizeGameQuery(hint))));
}

export function findCatalogGame(gameIdOrName: string): CatalogGame | undefined {
  return getGame(gameIdOrName);
}

export function mergeDetectedActivities(
  desktopActivity: UserActivity | null,
  steamActivity: UserActivity | null,
): UserActivity | null {
  if (desktopActivity) {
    return desktopActivity;
  }
  return steamActivity;
}

export function resolveVisibleActivity(
  status: string,
  activity: UserActivity | null | undefined,
  privacy?: ActivityPrivacy,
  gameSharing = true,
  gameIgnored = false,
): UserActivity | null {
  if (!activity || !activity.name) return null;
  if (status === "invisible") return null;
  if (privacy && !privacy.showActivity) return null;
  if (!gameSharing || gameIgnored) return null;
  return activity;
}

export function makeGameCoverSvg(bg1: string, bg2: string, accent: string, tag: string): string {
  return `data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 112 112">
      <defs>
        <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="${bg1}"/>
          <stop offset="100%" stop-color="${bg2}"/>
        </linearGradient>
      </defs>
      <rect width="112" height="112" rx="20" fill="url(#g)"/>
      <circle cx="92" cy="22" r="28" fill="${accent}" fill-opacity="0.25"/>
      <text x="56" y="66" text-anchor="middle" fill="#ffffff" font-family="system-ui,sans-serif" font-size="30" font-weight="800" letter-spacing="1">${tag}</text>
    </svg>`,
  )}`;
}
