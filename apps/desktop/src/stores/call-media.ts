import type { Client } from "@/services/client";
import { groupCall } from "@/stores/group-call.svelte";
import { music } from "@/stores/music.svelte";
import { video } from "@/stores/video.svelte";

const rooms = [music, video];

function joined(conversationId: string) {
  for (const room of rooms) {
    room.joinedCall(conversationId);
  }
}

function resumed(conversationId: string) {
  for (const room of rooms) {
    room.resumedCall(conversationId);
  }
}

function left() {
  for (const room of rooms) {
    room.leaveCall();
  }
}

export function attachCallMedia(client: Client) {
  for (const room of rooms) {
    room.attach(client);
  }
  music.onPopupOpen = () => video.closePopup();
  video.onPopupOpen = () => music.closePopup();
  groupCall.onJoin = joined;
  groupCall.onLeave = left;
  groupCall.onResume = resumed;
}

export function suspendCallMedia() {
  for (const room of rooms) {
    room.suspend();
  }
}

export function detachCallMedia() {
  for (const room of rooms) {
    room.detach();
  }
}
