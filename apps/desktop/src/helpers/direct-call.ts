import type { User } from "@/protocol/ludra/v1/models_pb";
import { chat } from "@/stores/chat.svelte";
import { groupCall } from "@/stores/group-call.svelte";

export async function startDirectCall(peer: User, camera = false) {
  await chat.start(peer.username).catch(() => undefined);
  const conversation = chat.conversations.find((found) => found.peer?.id === peer.id);
  if (conversation && chat.user) {
    await groupCall.join(conversation.id, chat.user.id, camera);
  }
}
