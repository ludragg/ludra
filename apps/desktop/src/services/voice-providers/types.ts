export interface VoiceState {
  userId: string;
  communityId: string;
  channelId: string;
  joinedAt: number;
  lastHeartbeat: number;
  muted: boolean;
  deafened: boolean;
  speaking: boolean;
  selfMuted: boolean;
  serverMuted: boolean;
  listenOnly?: boolean;
  hasCamera?: boolean;
  streaming?: boolean;
  isBot?: boolean;
  instanceId?: string;
  instanceIndex?: number;
  botName?: string;
  connecting?: boolean;
  playing?: boolean;
  paused?: boolean;
}

export type VoiceStatePatch = Partial<
  Pick<
    VoiceState,
    | "muted"
    | "deafened"
    | "speaking"
    | "selfMuted"
    | "serverMuted"
    | "listenOnly"
    | "hasCamera"
    | "streaming"
    | "isBot"
    | "instanceId"
    | "instanceIndex"
    | "botName"
    | "connecting"
    | "playing"
    | "paused"
  >
>;

export interface VoiceProvider {
  readonly mode: "mock" | "livekit";
  getStates(communityId: string): VoiceState[];
  join(communityId: string, channelId: string, userId: string, initial?: VoiceStatePatch): Promise<VoiceState>;
  leave(communityId: string, userId: string): Promise<void>;
  updateState(communityId: string, userId: string, patch: VoiceStatePatch): Promise<void>;
  heartbeat(communityId: string, userId: string): void;
  moveUser(communityId: string, targetUserId: string, toChannelId: string): Promise<void>;
  disconnectUser(communityId: string, targetUserId: string): Promise<void>;
  subscribe(communityId: string, listener: (states: VoiceState[]) => void): () => void;
  seedMockChannel(communityId: string, channelId: string): void;
}

export class LiveKitVoiceProvider implements VoiceProvider {
  readonly mode = "livekit" as const;

  getStates(_communityId: string): VoiceState[] {
    return [];
  }

  async join(communityId: string, channelId: string, userId: string, initial?: VoiceStatePatch): Promise<VoiceState> {
    const now = Date.now();
    return {
      userId,
      communityId,
      channelId,
      joinedAt: now,
      lastHeartbeat: now,
      muted: Boolean(initial?.muted),
      deafened: Boolean(initial?.deafened),
      speaking: false,
      selfMuted: Boolean(initial?.selfMuted),
      serverMuted: false,
      listenOnly: Boolean(initial?.listenOnly),
    };
  }

  async leave(_communityId: string, _userId: string): Promise<void> {}

  async updateState(_communityId: string, _userId: string, _patch: VoiceStatePatch): Promise<void> {}

  heartbeat(_communityId: string, _userId: string): void {}

  async moveUser(_communityId: string, _targetUserId: string, _toChannelId: string): Promise<void> {}

  async disconnectUser(_communityId: string, _targetUserId: string): Promise<void> {}

  subscribe(_communityId: string, _listener: (states: VoiceState[]) => void): () => void {
    return () => undefined;
  }

  seedMockChannel(_communityId: string, _channelId: string): void {}
}
