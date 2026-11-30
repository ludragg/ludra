import type { User } from "@/protocol/ludra/v1/models_pb";
import { calls } from "@/stores/call.svelte";
import { groupCall } from "@/stores/group-call.svelte";

export async function startDirectCall(peer: User, camera = false) {
  if (calls.coolingDown(peer)) {
    return;
  }
  await groupCall.leave();
  await calls.start(peer, camera);
}
