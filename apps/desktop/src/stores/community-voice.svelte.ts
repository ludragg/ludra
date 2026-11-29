import { voiceProvider, type VoiceState, type VoiceStatePatch } from "@/services/voice-providers";
import { communityStore } from "@/stores/community.svelte";

const HEARTBEAT_MS = 15_000;
const SPEAKING_POLL_MS = 100;
const SPEAKING_HOLD_MS = 300;

type BotMoveListener = (payload: {
  communityId: string;
  actorId: string;
  botInstanceId: string;
  toChannelId: string;
}) => void;

type BotDisconnectListener = (payload: { communityId: string; actorId: string; botInstanceId: string }) => void;

type VoiceStatesListener = (communityId: string, states: VoiceState[]) => void;

class CommunityVoiceStore {
  current = $state<VoiceState | null>(null);
  statesByCommunity = $state<Record<string, VoiceState[]>>({});
  localVolumes = $state<Record<string, number>>({});
  localMutedUsers = $state<Record<string, boolean>>({});
  micThreshold = $state<number>(0.035);
  micError = $state<string>("");
  liveAnnouncement = $state<string>("");

  #preDeafenMuted = false;
  #subscriptions = new Map<string, () => void>();
  #prevParticipantsByChannel = new Map<string, Set<string>>();
  #botMoveListeners = new Set<BotMoveListener>();
  #botDisconnectListeners = new Set<BotDisconnectListener>();
  #statesListeners = new Set<VoiceStatesListener>();
  #botConnectTimers = new Map<string, number>();
  #heartbeatTimer: number | undefined;
  #micStream: MediaStream | null = null;
  #audioCtx: AudioContext | null = null;
  #analyser: AnalyserNode | null = null;
  #speakingTimer: number | undefined;
  #lastAboveThresholdAt = 0;
  #unloadBound = false;

  constructor() {
    if (typeof window !== "undefined") {
      this.#bindBeforeUnload();
    }
    communityStore.onVoiceForceDisconnect(({ communityId, channelId, userId, reason }) => {
      if (!this.current) return;
      if (this.current.communityId !== communityId) return;
      if (channelId && this.current.channelId !== channelId) return;
      if (userId && this.current.userId !== userId) return;
      void this.leave(reason);
    });
  }

  #bindBeforeUnload() {
    if (this.#unloadBound) return;
    this.#unloadBound = true;
    window.addEventListener("beforeunload", () => {
      if (this.current) {
        void voiceProvider.leave(this.current.communityId, this.current.userId);
        this.#stopMic();
      }
    });
  }

  ensureSubscribed(communityId: string, defaultVoiceChannelId?: string) {
    if (defaultVoiceChannelId) {
      voiceProvider.seedMockChannel(communityId, defaultVoiceChannelId);
    }
    if (this.#subscriptions.has(communityId)) return;

    const unsub = voiceProvider.subscribe(communityId, (states) => {
      this.#announceChanges(communityId, states);
      this.statesByCommunity = { ...this.statesByCommunity, [communityId]: states };
      for (const cb of this.#statesListeners) {
        cb(communityId, states);
      }
      if (this.current && this.current.communityId === communityId) {
        const mine = states.find((s) => s.userId === this.current?.userId) ?? null;
        if (!mine) {
          this.#cleanupLocalSession();
          this.current = null;
        } else {
          this.current = mine;
        }
      }
    });
    this.#subscriptions.set(communityId, unsub);
  }

  #announceChanges(communityId: string, states: VoiceState[]) {
    const byChannel = new Map<string, Set<string>>();
    for (const s of states) {
      let set = byChannel.get(s.channelId);
      if (!set) {
        set = new Set();
        byChannel.set(s.channelId, set);
      }
      set.add(s.userId);
    }

    for (const [channelId, nextSet] of byChannel.entries()) {
      const key = `${communityId}:${channelId}`;
      const prev = this.#prevParticipantsByChannel.get(key);
      if (prev) {
        for (const uid of nextSet) {
          if (!prev.has(uid)) {
            this.liveAnnouncement = `Um participante entrou no canal de voz.`;
          }
        }
        for (const uid of prev) {
          if (!nextSet.has(uid)) {
            this.liveAnnouncement = `Um participante saiu do canal de voz.`;
          }
        }
      }
      this.#prevParticipantsByChannel.set(key, nextSet);
    }
  }

  getCommunityStates(communityId: string): VoiceState[] {
    return this.statesByCommunity[communityId] ?? voiceProvider.getStates(communityId);
  }

  getChannelParticipants(communityId: string, channelId: string): VoiceState[] {
    return this.getCommunityStates(communityId)
      .filter((s) => s.channelId === channelId)
      .sort((a, b) => a.joinedAt - b.joinedAt);
  }

  getChannelCounts(communityId: string, channelId: string): { humans: number; bots: number; total: number } {
    const all = this.getChannelParticipants(communityId, channelId);
    let bots = 0;
    for (const s of all) {
      if (s.isBot) bots += 1;
    }
    return { humans: all.length - bots, bots, total: all.length };
  }

  isOtherHumanSpeaking(communityId: string, channelId: string, excludeUserId: string | null): boolean {
    return this.getChannelParticipants(communityId, channelId).some(
      (s) => !s.isBot && s.userId !== excludeUserId && s.speaking && !s.muted && !s.deafened,
    );
  }

  onBotMoved(listener: BotMoveListener): () => void {
    this.#botMoveListeners.add(listener);
    return () => this.#botMoveListeners.delete(listener);
  }

  onBotDisconnected(listener: BotDisconnectListener): () => void {
    this.#botDisconnectListeners.add(listener);
    return () => this.#botDisconnectListeners.delete(listener);
  }

  onStatesChanged(listener: VoiceStatesListener): () => void {
    this.#statesListeners.add(listener);
    return () => this.#statesListeners.delete(listener);
  }

  async joinBot(
    communityId: string,
    channelId: string,
    botInstanceId: string,
    meta: { instanceIndex: number; botName: string; playing?: boolean; paused?: boolean },
  ): Promise<VoiceState> {
    this.ensureSubscribed(communityId, channelId);
    const prevTimer = this.#botConnectTimers.get(botInstanceId);
    if (prevTimer !== undefined && typeof window !== "undefined") {
      window.clearTimeout(prevTimer);
    }

    const playing = Boolean(meta.playing);
    const paused = Boolean(meta.paused);
    const joined = await voiceProvider.join(communityId, channelId, botInstanceId, {
      isBot: true,
      instanceId: botInstanceId,
      instanceIndex: meta.instanceIndex,
      botName: meta.botName,
      connecting: false,
      playing,
      paused,
      speaking: Boolean(playing && !paused),
      muted: false,
      selfMuted: false,
      deafened: false,
    });
    return joined;
  }

  async updateBotState(communityId: string, botInstanceId: string, patch: VoiceStatePatch): Promise<void> {
    const cur = this.getCommunityStates(communityId).find((s) => s.userId === botInstanceId);
    if (!cur) return;
    const nextPlaying = patch.playing !== undefined ? patch.playing : cur.playing;
    const nextPaused = patch.paused !== undefined ? patch.paused : cur.paused;
    const nextConnecting = patch.connecting !== undefined ? patch.connecting : cur.connecting;
    await voiceProvider.updateState(communityId, botInstanceId, {
      ...patch,
      speaking: Boolean(nextPlaying && !nextPaused && !nextConnecting),
    });
  }

  async moveBot(communityId: string, botInstanceId: string, toChannelId: string): Promise<void> {
    await voiceProvider.moveUser(communityId, botInstanceId, toChannelId);
  }

  async leaveBot(communityId: string, botInstanceId: string): Promise<void> {
    const prevTimer = this.#botConnectTimers.get(botInstanceId);
    if (prevTimer !== undefined && typeof window !== "undefined") {
      window.clearTimeout(prevTimer);
      this.#botConnectTimers.delete(botInstanceId);
    }
    await voiceProvider.leave(communityId, botInstanceId);
  }

  getUserVoiceChannel(communityId: string, userId: string): VoiceState | null {
    return this.getCommunityStates(communityId).find((s) => s.userId === userId) ?? null;
  }

  async join(communityId: string, channelId: string, userId: string) {
    if (this.current && this.current.communityId === communityId && this.current.channelId === channelId) {
      return;
    }

    const channel = communityStore.channels.find((ch) => ch.id === channelId && ch.communityId === communityId);
    if (!channel || channel.type !== "voice") return;

    if (!communityStore.canReal(communityId, userId, "connectVoice", channelId)) {
      communityStore.notify("error", "Sem permissão para conectar neste canal de voz.");
      return;
    }

    const existingInChannel = this.getChannelParticipants(communityId, channelId);
    const canBypassLimit = communityStore.canReal(communityId, userId, "manageChannels", channelId);
    if (
      channel.userLimit &&
      channel.userLimit > 0 &&
      existingInChannel.length >= channel.userLimit &&
      !canBypassLimit
    ) {
      communityStore.notify("error", `Canal "${channel.name}" está cheio (${channel.userLimit}/${channel.userLimit}).`);
      return;
    }

    if (this.current) {
      await voiceProvider.leave(this.current.communityId, this.current.userId);
      this.#cleanupLocalSession();
    }

    this.ensureSubscribed(communityId, channelId);

    const joined = await voiceProvider.join(communityId, channelId, userId, {
      muted: false,
      selfMuted: false,
      deafened: false,
      listenOnly: false,
    });
    this.current = joined;
    this.#startHeartbeat(communityId, userId);

    void this.#startMic().then((micOk) => {
      if (!micOk && this.current?.communityId === communityId && this.current?.channelId === channelId) {
        void voiceProvider.updateState(communityId, userId, {
          muted: true,
          selfMuted: true,
          listenOnly: true,
        });
        communityStore.notify("info", "Microfone indisponível — você entrou como somente ouvinte.");
      }
    });
  }

  async retryMic() {
    if (!this.current) return;
    const ok = await this.#startMic();
    if (ok) {
      this.micError = "";
      await voiceProvider.updateState(this.current.communityId, this.current.userId, {
        listenOnly: false,
        muted: false,
        selfMuted: false,
      });
      communityStore.notify("success", "Microfone conectado!");
    } else {
      communityStore.notify("error", "Não foi possível acessar o microfone.");
    }
  }

  async leave(reasonToast?: string) {
    const active = this.current;
    if (!active) return;
    this.#cleanupLocalSession();
    this.current = null;
    await voiceProvider.leave(active.communityId, active.userId);
    if (reasonToast) {
      communityStore.notify("info", reasonToast);
    }
  }

  async toggleMute() {
    if (!this.current) return;
    if (this.current.listenOnly) {
      communityStore.notify("info", "Você está como somente ouvinte. Tente ativar o microfone na barra de voz.");
      return;
    }
    const nextMuted = !this.current.muted;
    const patch = nextMuted
      ? { muted: true, selfMuted: true, speaking: false }
      : { muted: false, selfMuted: false, deafened: false };
    await voiceProvider.updateState(this.current.communityId, this.current.userId, patch);
  }

  async toggleDeafen() {
    if (!this.current) return;
    const nextDeafened = !this.current.deafened;
    if (nextDeafened) {
      this.#preDeafenMuted = this.current.muted;
      await voiceProvider.updateState(this.current.communityId, this.current.userId, {
        deafened: true,
        muted: true,
        selfMuted: true,
        speaking: false,
      });
    } else {
      const restoreMuted = this.current.listenOnly ? true : this.#preDeafenMuted;
      await voiceProvider.updateState(this.current.communityId, this.current.userId, {
        deafened: false,
        muted: restoreMuted,
        selfMuted: restoreMuted,
      });
    }
  }

  setLocalVolume(userId: string, volume: number) {
    this.localVolumes = { ...this.localVolumes, [userId]: Math.max(0, Math.min(200, Math.round(volume))) };
  }

  toggleLocalMuteUser(userId: string) {
    this.localMutedUsers = { ...this.localMutedUsers, [userId]: !this.localMutedUsers[userId] };
  }

  async moveParticipant(communityId: string, actorId: string, targetUserId: string, toChannelId: string) {
    const targetState = this.getCommunityStates(communityId).find((s) => s.userId === targetUserId);
    const isBot = Boolean(targetState?.isBot);
    if (
      !communityStore.canReal(communityId, actorId, "moveMembers") ||
      (!isBot && !communityStore.canActOnMember(communityId, actorId, targetUserId))
    ) {
      communityStore.notify("error", "Sem permissão ou hierarquia para mover participantes.");
      return;
    }
    await voiceProvider.moveUser(communityId, targetUserId, toChannelId);
    if (isBot) {
      for (const cb of this.#botMoveListeners) {
        cb({ communityId, actorId, botInstanceId: targetUserId, toChannelId });
      }
      communityStore.notify("info", `${targetState?.botName || "Ludra Música"} movido para outro canal.`);
    } else {
      communityStore.notify("info", "Participante movido para outro canal.");
    }
  }

  async disconnectParticipant(communityId: string, actorId: string, targetUserId: string) {
    const targetState = this.getCommunityStates(communityId).find((s) => s.userId === targetUserId);
    const isBot = Boolean(targetState?.isBot);
    if (
      !communityStore.canReal(communityId, actorId, "moveMembers") ||
      (!isBot && !communityStore.canActOnMember(communityId, actorId, targetUserId))
    ) {
      communityStore.notify("error", "Sem permissão ou hierarquia para desconectar participantes.");
      return;
    }
    await voiceProvider.disconnectUser(communityId, targetUserId);
    if (isBot) {
      for (const cb of this.#botDisconnectListeners) {
        cb({ communityId, actorId, botInstanceId: targetUserId });
      }
      communityStore.notify("info", `${targetState?.botName || "Ludra Música"} desconectado da call.`);
    } else {
      communityStore.notify("info", "Participante desconectado da call.");
    }
  }

  async #startMic(): Promise<boolean> {
    this.#stopMic();
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      this.micError = "Microfone não suportado neste ambiente.";
      return false;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const AudioCtx =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser);

      this.#micStream = stream;
      this.#audioCtx = ctx;
      this.#analyser = analyser;
      this.micError = "";

      const data = new Uint8Array(analyser.fftSize);
      this.#speakingTimer = window.setInterval(() => {
        if (!this.current || !this.#analyser) return;
        if (this.current.muted || this.current.deafened || this.current.listenOnly) {
          if (this.current.speaking) {
            void voiceProvider.updateState(this.current.communityId, this.current.userId, { speaking: false });
          }
          return;
        }
        this.#analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) {
          const norm = (data[i] - 128) / 128;
          sum += norm * norm;
        }
        const rms = Math.sqrt(sum / data.length);
        const now = Date.now();
        if (rms >= this.micThreshold) {
          this.#lastAboveThresholdAt = now;
        }
        const isSpeaking = now - this.#lastAboveThresholdAt <= SPEAKING_HOLD_MS;
        if (isSpeaking !== this.current.speaking) {
          void voiceProvider.updateState(this.current.communityId, this.current.userId, { speaking: isSpeaking });
        }
      }, SPEAKING_POLL_MS);

      return true;
    } catch {
      this.micError = "Permissão de microfone negada ou dispositivo indisponível.";
      this.#stopMic();
      return false;
    }
  }

  #stopMic() {
    window.clearInterval(this.#speakingTimer);
    this.#speakingTimer = undefined;
    if (this.#micStream) {
      for (const track of this.#micStream.getTracks()) {
        track.stop();
      }
      this.#micStream = null;
    }
    if (this.#audioCtx) {
      void this.#audioCtx.close().catch(() => undefined);
      this.#audioCtx = null;
    }
    this.#analyser = null;
  }

  #startHeartbeat(communityId: string, userId: string) {
    window.clearInterval(this.#heartbeatTimer);
    this.#heartbeatTimer = window.setInterval(() => {
      voiceProvider.heartbeat(communityId, userId);
    }, HEARTBEAT_MS);
  }

  #cleanupLocalSession() {
    window.clearInterval(this.#heartbeatTimer);
    this.#heartbeatTimer = undefined;
    this.#stopMic();
  }

  startShortcuts(): () => void {
    if (typeof window === "undefined") return () => undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (!this.current) return;
      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "m") {
        e.preventDefault();
        void this.toggleMute();
      } else if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "d") {
        e.preventDefault();
        void this.toggleDeafen();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }
}

export const communityVoiceStore = new CommunityVoiceStore();

export function useVoiceChannel(getCommunityId: () => string | null, getChannelId: () => string | null) {
  return {
    get participants(): VoiceState[] {
      const cid = getCommunityId();
      const chId = getChannelId();
      return cid && chId ? communityVoiceStore.getChannelParticipants(cid, chId) : [];
    },
    get current(): VoiceState | null {
      return communityVoiceStore.current;
    },
    join(userId: string) {
      const cid = getCommunityId();
      const chId = getChannelId();
      if (cid && chId) return communityVoiceStore.join(cid, chId, userId);
      return Promise.resolve();
    },
    leave() {
      return communityVoiceStore.leave();
    },
    toggleMute() {
      return communityVoiceStore.toggleMute();
    },
    toggleDeafen() {
      return communityVoiceStore.toggleDeafen();
    },
  };
}

export function useVoiceStates(getCommunityId: () => string | null) {
  return {
    get byChannel(): Record<string, VoiceState[]> {
      const cid = getCommunityId();
      if (!cid) return {};
      const map: Record<string, VoiceState[]> = {};
      for (const s of communityVoiceStore.getCommunityStates(cid)) {
        if (!map[s.channelId]) map[s.channelId] = [];
        map[s.channelId].push(s);
      }
      return map;
    },
  };
}
