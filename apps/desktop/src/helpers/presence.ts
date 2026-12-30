import { t, type Key } from "@/i18n";
import { Presence } from "@/protocol/ludra/v1/models_pb";

const keys: Record<Presence, Key> = {
  [Presence.UNSPECIFIED]: "presence.offline",
  [Presence.ONLINE]: "presence.online",
  [Presence.OFFLINE]: "presence.offline",
  [Presence.INVISIBLE]: "presence.invisible",
  [Presence.BUSY]: "presence.busy",
  [Presence.AWAY]: "presence.away",
};

const around: ReadonlySet<Presence> = new Set([Presence.ONLINE, Presence.AWAY, Presence.BUSY]);

export function isAround(presence: Presence | null | undefined): boolean {
  return presence != null && around.has(presence);
}

export function presenceLabel(presence: Presence): string {
  return t(keys[presence] ?? "presence.offline");
}
