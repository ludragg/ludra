import { Presence } from "@/protocol/ludra/v1/models_pb";

type Carrier = { away?: unknown; presence?: Presence };

export function restoreAway(value: unknown): void {
  if (typeof value !== "object" || value === null || ArrayBuffer.isView(value)) {
    return;
  }
  const carrier = value as Carrier;
  if (carrier.away === true) {
    carrier.presence = Presence.AWAY;
  }
  Object.values(value).forEach(restoreAway);
}
