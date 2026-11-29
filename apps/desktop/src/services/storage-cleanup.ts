export interface StorageLike {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const MIGRATION_FLAG = "ludra:migration:storage-cleanup:v1";
const COMMUNITIES_KEY = "ludra:communities";
const ROLES_PREFIX = "ludra:roles:";
const MEMBERS_PREFIX = "ludra:members:";

const REMOVED_KEY_PATTERNS = [/^ludra:bot/i, /^ludra:music:/i, /^ludra:installations/i, /^ludra:pending-bot/i];
const REMOVED_PERMS = new Set(["manageBots", "useCommands", "useMusicControls"]);
const REMOVED_AUDIT_PREFIX = "bot_";

function isRemovedRole(role: Record<string, unknown>): boolean {
  const id = typeof role.id === "string" ? role.id : "";
  const name = typeof role.name === "string" ? role.name.trim().toLowerCase() : "";
  return Boolean(role.isManaged) || id.startsWith("role_bot") || id.startsWith("role_dj") || name === "dj";
}

function stripRemovedPerms(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  return list.filter((p): p is string => typeof p === "string" && !REMOVED_PERMS.has(p));
}

function isRemovedSystemMessage(msg: Record<string, unknown>): boolean {
  const authorId = typeof msg.authorId === "string" ? msg.authorId : "";
  const content = typeof msg.content === "string" ? msg.content : "";
  if (authorId.startsWith("bot-")) return true;
  if (authorId === "sistema" && /foi (?:adicionado|removido) por /i.test(content)) return true;
  return false;
}

export function runLegacyStorageCleanup(
  local?: StorageLike | null,
  session?: StorageLike | null,
): { ran: boolean; removedKeys: string[] } {
  const ls = local ?? (typeof window !== "undefined" ? window.localStorage : null);
  const ss = session ?? (typeof window !== "undefined" ? window.sessionStorage : null);
  if (!ls) return { ran: false, removedKeys: [] };

  try {
    if (ls.getItem(MIGRATION_FLAG) === "done") {
      return { ran: false, removedKeys: [] };
    }
  } catch {
    return { ran: false, removedKeys: [] };
  }

  const removedKeys: string[] = [];

  for (const store of [ls, ss]) {
    if (!store) continue;
    try {
      const keys: string[] = [];
      for (let i = 0; i < store.length; i++) {
        const k = store.key(i);
        if (k) keys.push(k);
      }
      for (const k of keys) {
        if (REMOVED_KEY_PATTERNS.some((re) => re.test(k))) {
          store.removeItem(k);
          removedKeys.push(k);
        }
      }
    } catch {}
  }

  const removedRoleIds = new Set<string>();

  try {
    const raw = ls.getItem(COMMUNITIES_KEY);
    if (raw) {
      const snap = JSON.parse(raw) as Record<string, unknown>;
      if (snap && typeof snap === "object") {
        if (Array.isArray(snap.roles)) {
          const cleanRoles: Record<string, unknown>[] = [];
          for (const item of snap.roles) {
            if (!item || typeof item !== "object") continue;
            const role = item as Record<string, unknown>;
            if (isRemovedRole(role)) {
              if (typeof role.id === "string") removedRoleIds.add(role.id);
              continue;
            }
            cleanRoles.push({ ...role, permissions: stripRemovedPerms(role.permissions) });
          }
          snap.roles = cleanRoles;
        }

        if (Array.isArray(snap.members)) {
          snap.members = snap.members
            .filter((item) => {
              if (!item || typeof item !== "object") return false;
              const uid = (item as Record<string, unknown>).userId;
              return typeof uid === "string" && !uid.startsWith("bot-");
            })
            .map((item) => {
              const m = item as Record<string, unknown>;
              const rIds = Array.isArray(m.roleIds)
                ? m.roleIds.filter((id): id is string => typeof id === "string" && !removedRoleIds.has(id))
                : [];
              return { ...m, roleIds: rIds };
            });
        }

        if (Array.isArray(snap.overrides)) {
          snap.overrides = snap.overrides
            .filter((item) => {
              if (!item || typeof item !== "object") return false;
              const ov = item as Record<string, unknown>;
              return !(typeof ov.targetId === "string" && removedRoleIds.has(ov.targetId));
            })
            .map((item) => {
              const ov = item as Record<string, unknown>;
              return {
                ...ov,
                allow: stripRemovedPerms(ov.allow),
                deny: stripRemovedPerms(ov.deny),
              };
            });
        }

        if (Array.isArray(snap.messages)) {
          snap.messages = snap.messages.filter(
            (item) => item && typeof item === "object" && !isRemovedSystemMessage(item as Record<string, unknown>),
          );
        }

        if (Array.isArray(snap.auditLogs)) {
          snap.auditLogs = snap.auditLogs.filter((item) => {
            if (!item || typeof item !== "object") return false;
            const act = (item as Record<string, unknown>).action;
            return typeof act !== "string" || !act.startsWith(REMOVED_AUDIT_PREFIX);
          });
        }

        ls.setItem(COMMUNITIES_KEY, JSON.stringify(snap));
      }
    }
  } catch {}

  try {
    const allKeys: string[] = [];
    for (let i = 0; i < ls.length; i++) {
      const k = ls.key(i);
      if (k) allKeys.push(k);
    }

    for (const k of allKeys) {
      if (k.startsWith(ROLES_PREFIX)) {
        try {
          const parsed = JSON.parse(ls.getItem(k) ?? "");
          if (Array.isArray(parsed)) {
            const clean = parsed
              .filter((r) => {
                if (!r || typeof r !== "object") return false;
                if (isRemovedRole(r as Record<string, unknown>)) {
                  const id = (r as Record<string, unknown>).id;
                  if (typeof id === "string") removedRoleIds.add(id);
                  return false;
                }
                return true;
              })
              .map((r) => ({
                ...(r as Record<string, unknown>),
                permissions: stripRemovedPerms((r as Record<string, unknown>).permissions),
              }));
            ls.setItem(k, JSON.stringify(clean));
          }
        } catch {}
      }
    }

    for (const k of allKeys) {
      if (k.startsWith(MEMBERS_PREFIX)) {
        try {
          const parsed = JSON.parse(ls.getItem(k) ?? "");
          if (Array.isArray(parsed)) {
            const clean = parsed
              .filter((m) => {
                if (!m || typeof m !== "object") return false;
                const uid = (m as Record<string, unknown>).userId;
                return typeof uid === "string" && !uid.startsWith("bot-");
              })
              .map((m) => {
                const rec = m as Record<string, unknown>;
                const rIds = Array.isArray(rec.roleIds)
                  ? rec.roleIds.filter((id): id is string => typeof id === "string" && !removedRoleIds.has(id))
                  : [];
                return { ...rec, roleIds: rIds };
              });
            ls.setItem(k, JSON.stringify(clean));
          }
        } catch {}
      }
    }
  } catch {}

  try {
    ls.setItem(MIGRATION_FLAG, "done");
  } catch {}

  return { ran: true, removedKeys };
}
