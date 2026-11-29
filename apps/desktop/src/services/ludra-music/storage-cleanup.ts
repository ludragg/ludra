const MIGRATION_KEY = "ludra:music:migration:remove-spotify-connect:v1";

const EXPLICIT_LEGACY_KEYS = [
  "ludra:spotify:token",
  "ludra:spotify:tokens",
  "ludra:spotify:auth",
  "ludra:spotify:pkce",
  "ludra:spotify:verifier",
  "ludra:spotify:state",
  "ludra:spotify:prefs",
  "ludra:music:spotify-connect",
  "ludra:music:spotify-auth",
  "spotify_access_token",
  "spotify_refresh_token",
  "spotify_code_verifier",
  "spotify_oauth_state",
  "spotify_pkce_verifier",
];

const LEGACY_KEY_RE =
  /^(ludra:spotify|ludra:music:spotify|spotify_(token|access|refresh|oauth|pkce|code_verifier|state))/i;

function cleanStorage(storage: Storage | undefined | null): string[] {
  if (!storage) return [];
  const removed: string[] = [];
  try {
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (k) keys.push(k);
    }
    for (const key of keys) {
      if (key === MIGRATION_KEY) continue;
      if (EXPLICIT_LEGACY_KEYS.includes(key) || LEGACY_KEY_RE.test(key)) {
        try {
          storage.removeItem(key);
          removed.push(key);
        } catch {}
      }
    }
    for (const key of EXPLICIT_LEGACY_KEYS) {
      try {
        if (storage.getItem(key) !== null) {
          storage.removeItem(key);
          if (!removed.includes(key)) removed.push(key);
        }
      } catch {}
    }
  } catch {}
  return removed;
}

export function runSpotifyConnectStorageCleanup(
  local: Storage | undefined | null = typeof window !== "undefined" ? window.localStorage : null,
  session: Storage | undefined | null = typeof window !== "undefined" ? window.sessionStorage : null,
): { ran: boolean; removedKeys: string[] } {
  try {
    if (local?.getItem(MIGRATION_KEY) === "done") {
      return { ran: false, removedKeys: [] };
    }
  } catch {}

  const removedKeys = [...cleanStorage(local), ...cleanStorage(session)];

  try {
    local?.setItem(MIGRATION_KEY, "done");
  } catch {}

  return { ran: true, removedKeys };
}
