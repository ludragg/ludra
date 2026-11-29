import { groupCall } from "@/stores/group-call.svelte";

export interface GroupBotVoiceState {
  instanceId: string;
  instanceIndex: number;
  botName: string;
  groupId: string;
  joinedAt: number;
  connecting: boolean;
  playing: boolean;
  paused: boolean;
}

type GroupBotListener = () => void;
type GroupCallLeaveListener = (groupId: string, userId: string) => void;

class GroupCallMusicService {
  #botsByGroup = new Map<string, GroupBotVoiceState>();
  #listeners = new Set<GroupBotListener>();
  #leaveListeners = new Set<GroupCallLeaveListener>();

  constructor() {
    if (typeof window !== "undefined") {
      window.addEventListener("ludra:group-call-left", (ev) => {
        const detail = (ev as CustomEvent<{ groupId?: string; userId?: string }>).detail;
        if (detail?.groupId && detail?.userId) {
          for (const cb of this.#leaveListeners) cb(detail.groupId, detail.userId);
        }
      });
    }
  }

  #emit() {
    for (const cb of this.#listeners) cb();
  }

  subscribe(listener: GroupBotListener): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  onUserLeftGroupCall(listener: GroupCallLeaveListener): () => void {
    this.#leaveListeners.add(listener);
    return () => this.#leaveListeners.delete(listener);
  }

  isUserInGroupCall(groupId: string): boolean {
    return groupCall.current?.conversationId === groupId;
  }

  getGroupParticipantCount(groupId: string): { humans: number; bots: number } {
    const humans =
      groupCall.current?.conversationId === groupId ? Math.max(1, groupCall.current.participantIds.length) : 0;
    const bots = this.#botsByGroup.has(groupId) ? 1 : 0;
    return { humans, bots };
  }

  getBotInGroup(groupId: string): GroupBotVoiceState | null {
    return this.#botsByGroup.get(groupId) ?? null;
  }

  async startOrJoinGroupCall(groupId: string, selfId: string): Promise<boolean> {
    if (this.isUserInGroupCall(groupId)) return true;
    try {
      await groupCall.join(groupId, selfId);
      return groupCall.current?.conversationId === groupId;
    } catch {
      return false;
    }
  }

  joinBot(groupId: string, instanceId: string, instanceIndex: number, botName: string) {
    this.#botsByGroup.set(groupId, {
      instanceId,
      instanceIndex,
      botName,
      groupId,
      joinedAt: Date.now(),
      connecting: false,
      playing: true,
      paused: false,
    });
    this.#emit();
  }

  updateBotState(groupId: string, patch: { playing?: boolean; paused?: boolean }) {
    const cur = this.#botsByGroup.get(groupId);
    if (!cur) return;
    if (patch.playing !== undefined) cur.playing = patch.playing;
    if (patch.paused !== undefined) cur.paused = patch.paused;
    this.#emit();
  }

  leaveBot(groupId: string) {
    if (this.#botsByGroup.delete(groupId)) {
      this.#emit();
    }
  }
}

export const groupCallService = new GroupCallMusicService();
