import type { PermissionKey } from "@/constants/permissions";
import { createId } from "@/services/community-repo";
import {
  ALL_MUSIC_PROVIDERS,
  buildRadioMeta,
  CALL_ALLOWED_RADIOS,
  CC0_TWENTY_TRACKS,
  DRIFT_THRESHOLD_MS,
  groupCallService,
  MAX_COLLECTIONS_PER_USER,
  MAX_MUSIC_BOTS_PER_COMMUNITY,
  MAX_TRACKS_PER_COLLECTION,
  MUSIC_COMMAND_CATALOG,
  MUSIC_INSTALL_PERMISSIONS,
  parseMusicCommandInput,
  parseTimeToMs,
  prefetchMusicLink,
  routeMusicSource,
  routeMusicSourceFast,
  runSpotifyConnectStorageCleanup,
  searchTestCatalog,
  SEEK_COOLDOWN_MS,
  validateMusicLinkFast,
  voiceBotWorker,
  type GuessGameState,
  type MusicBotInstall,
  type MusicChatReply,
  type MusicCollection,
  type MusicCommunitySettings,
  type MusicInstance,
  type MusicListenState,
  type MusicProviderId,
  type MusicRepeatMode,
  type MusicSession,
  type MusicStats,
  type ResolvedMusicMeta,
  type TrackRef,
} from "@/services/ludra-music";
import { canGrantPermission, getHighestRolePosition } from "@/services/permission-service";
import { communityStore } from "@/stores/community.svelte";
import { communityVoiceStore } from "@/stores/community-voice.svelte";

const STORAGE_INSTALLS = "ludra:music:installs:v1";
const STORAGE_GROUP_INSTALLS = "ludra:music:group-installs:v1";
const STORAGE_SESSIONS = "ludra:music:sessions:v1";
const STORAGE_COLLECTIONS = "ludra:music:collections:v1";
const STORAGE_FAVORITES = "ludra:music:favorites:v1";
const STORAGE_STATS = "ludra:music:stats:v1";
const STORAGE_PREF_USER = "ludra:music:user-pref:v1";
const STORAGE_RANKING = "ludra:music:game-ranking:v1";
const STORAGE_AUDIO_PREFS = "ludra:music:audio-prefs:v1";
const STORAGE_CONSENT = "ludra:music:consent:v1";
const STORAGE_LEADER = "ludra:music:leader:v1";
const SYNC_CHANNEL = "ludra:music:sync:v1";

const BOT_CHANNEL_PERM_LABELS: Record<"viewChannels" | "connectVoice" | "speak", string> = {
  viewChannels: "Ver canais",
  connectVoice: "Conectar na voz",
  speak: "Falar",
};

function formatDurationShort(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

function defaultSettings(): MusicCommunitySettings {
  return {
    prefix: "m!",
    djRoleId: null,
    allowedChannelIds: "all",
    maxQueueSize: 150,
    maxPerUser: 20,
    maxRepeatsPerUser: 2,
    skipVotePercent: 50,
    emptyTimeoutMinutes: 3,
    allowMultipleSessionsPerUser: false,
    cleanCommandMessages: false,
    statsVisibility: "everyone",
    statsRoleIds: [],
    preferredInstanceIds: [],
    showPreviewWarnings: true,
    enabledProviders: {
      youtube: true,
      spotify: true,
      "apple-music": true,
      soundcloud: true,
      deezer: true,
      mixcloud: true,
      bandcamp: true,
      test: true,
    },
    commandRules: {},
  };
}

function emptyStats(): MusicStats {
  return {
    tracksPlayed: 0,
    totalListenMs: 0,
    topTracks: {},
    topRequesters: {},
    byHour: Array.from({ length: 24 }, () => 0),
    byWeekday: Array.from({ length: 7 }, () => 0),
  };
}

function normalizeAnswer(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function editDistance(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = a[i - 1] === b[j - 1] ? dp[i - 1][j - 1] : 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
    }
  }
  return dp[a.length][b.length];
}

export function getSessionExpectedMs(session: MusicSession, nowMs = Date.now()): number {
  const track = session.queue[session.currentIndex];
  if (!track) return 0;
  if (session.pausedAtMs !== null) return Math.max(0, Math.min(track.durationMs || 300_000, session.pausedAtMs));
  return Math.max(0, nowMs - session.startedAtServerMs);
}

export function shouldSeekDrift(
  expectedMs: number,
  actualMs: number,
  lastSeekMs: number,
  nowMs = Date.now(),
  thresholdMs = DRIFT_THRESHOLD_MS,
): boolean {
  if (nowMs - lastSeekMs < SEEK_COOLDOWN_MS) return false;
  return Math.abs(expectedMs - actualMs) > thresholdMs;
}

function readJson<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

export interface GroupMusicInstall {
  groupId: string;
  groupName: string;
  installedBy: string;
  installedAt: number;
  approvedPermissions: PermissionKey[];
  prefix: string;
  emptyTimeoutMinutes: number;
}

class LudraMusicStore {
  installs = $state<Record<string, MusicBotInstall>>({});
  groupInstalls = $state<Record<string, GroupMusicInstall>>({});
  sessions = $state<Record<string, MusicSession>>({});
  replies = $state<MusicChatReply[]>([]);
  collections = $state<MusicCollection[]>([]);
  favoritesByUser = $state<Record<string, MusicCollection["tracks"]>>({});
  statsByCommunity = $state<Record<string, MusicStats>>({});
  userPreferredByUser = $state<Record<string, number[]>>({});
  guessGames = $state<Record<string, GuessGameState>>({});
  gameRankingByCommunity = $state<Record<string, Record<string, { name: string; weekly: number; total: number }>>>({});

  listeningUnlocked = $state(false);
  localStopped = $state(false);
  localVolume = $state(45);
  duckingEnabled = $state(true);
  autoplayBlocked = $state(false);
  outOfSync = $state(false);
  previewOnlyWarning = $state(false);
  queueDrawerOpen = $state(false);
  musicPopoverOpen = $state(false);
  musicPopoverTriggerEl: HTMLElement | null = null;
  currentListenState = $state<MusicListenState>("AGUARDANDO CLIQUE");
  currentWidgetError = $state<string | null>(null);

  consentedServices = $state<Record<string, boolean>>({});
  pendingConsentService = $state<{ id: MusicProviderId; label: string } | null>(null);
  leaderTabId = $state<string | null>(null);
  controllingOtherTab = $state(false);
  localPositionAdvancing = $state(false);
  soundTestOpen = $state(false);
  dmNotice = $state("");

  authorizeOpen = $state(false);
  authorizeTargetType = $state<"community" | "group">("community");
  authorizePreselectedCommunityId = $state<string | null>(null);
  authorizePreselectedGroupId = $state<string | null>(null);
  productPageOpen = $state(false);
  productPageTab = $state<"overview" | "commands" | "faq" | "status" | "panel">("overview");
  productPagePanelScope = $state<"community" | "group">("community");
  productPagePanelGroupId = $state<string | null>(null);
  groupMusicCornerByGroup = $state<Record<string, boolean>>({});

  private bc: BroadcastChannel | null = null;
  private idleTimers = new Map<string, number>();
  private trackEndTimers = new Map<string, number>();
  private persistTimer: number | null = null;
  private tabId = createId("tab");

  constructor() {
    this.installs = readJson(STORAGE_INSTALLS, {});
    const rawGroupInstalls = readJson<Record<string, Partial<GroupMusicInstall>>>(STORAGE_GROUP_INSTALLS, {});
    const normalizedGroupInstalls: Record<string, GroupMusicInstall> = {};
    for (const [id, entry] of Object.entries(rawGroupInstalls)) {
      if (!entry || !entry.groupId) continue;
      normalizedGroupInstalls[id] = {
        groupId: entry.groupId,
        groupName: entry.groupName || "Grupo",
        installedBy: entry.installedBy || "local-preview",
        installedAt: entry.installedAt || Date.now(),
        approvedPermissions:
          Array.isArray(entry.approvedPermissions) && entry.approvedPermissions.length > 0
            ? entry.approvedPermissions
            : [...MUSIC_INSTALL_PERMISSIONS],
        prefix: entry.prefix?.trim() || "m!",
        emptyTimeoutMinutes:
          typeof entry.emptyTimeoutMinutes === "number" && entry.emptyTimeoutMinutes >= 1
            ? entry.emptyTimeoutMinutes
            : 3,
      };
    }
    this.groupInstalls = normalizedGroupInstalls;
    const rawSessions = readJson<Record<string, MusicSession>>(STORAGE_SESSIONS, {});
    const validSessions: Record<string, MusicSession> = {};
    for (const [id, ses] of Object.entries(rawSessions)) {
      if (ses && Array.isArray(ses.queue) && ses.queue.length > 0) {
        validSessions[id] = ses;
      }
    }
    this.sessions = validSessions;
    if (Object.keys(validSessions).length !== Object.keys(rawSessions).length) {
      writeJson(STORAGE_SESSIONS, validSessions);
    }
    this.collections = readJson(STORAGE_COLLECTIONS, []);
    this.favoritesByUser = readJson(STORAGE_FAVORITES, {});
    this.statsByCommunity = readJson(STORAGE_STATS, {});
    this.userPreferredByUser = readJson(STORAGE_PREF_USER, {});
    this.gameRankingByCommunity = readJson(STORAGE_RANKING, {});
    this.consentedServices = readJson(STORAGE_CONSENT, {});
    this.leaderTabId = readJson<string | null>(STORAGE_LEADER, null);
    this.controllingOtherTab = Boolean(this.leaderTabId && this.leaderTabId !== this.tabId);
    const audioPrefs = readJson<{ volume?: number; ducking?: boolean }>(STORAGE_AUDIO_PREFS, {});
    if (typeof audioPrefs.volume === "number") {
      this.localVolume = Math.max(0, Math.min(100, Math.round(audioPrefs.volume)));
    }
    if (typeof audioPrefs.ducking === "boolean") {
      this.duckingEnabled = audioPrefs.ducking;
    }

    if (typeof window !== "undefined") {
      window.addEventListener("beforeunload", () => {
        this.releaseTabLeadership();
      });
      if ("BroadcastChannel" in window) {
        this.bc = new BroadcastChannel(SYNC_CHANNEL);
        this.bc.onmessage = (
          ev: MessageEvent<{
            type: string;
            sessions?: Record<string, MusicSession>;
            leaderTabId?: string | null;
          }>,
        ) => {
          if ((ev.data?.type === "musicSessionUpdated" || ev.data?.type === "sessions") && ev.data.sessions) {
            this.sessions = ev.data.sessions;
          } else if (ev.data?.type === "leaderChanged") {
            this.leaderTabId = ev.data.leaderTabId ?? null;
            this.controllingOtherTab = Boolean(this.leaderTabId && this.leaderTabId !== this.tabId);
          }
        };
      }

      window.addEventListener("beforeunload", () => {
        this.flushSessionsNow();
        this.releaseTabLeadership();
      });

      runSpotifyConnectStorageCleanup();
    }

    communityVoiceStore.onBotMoved(({ communityId, botInstanceId, toChannelId }) => {
      const ses = Object.values(this.sessions).find(
        (s) => s.communityId === communityId && s.botInstanceId === botInstanceId,
      );
      if (!ses) return;
      const chName = communityStore.channels.find((c) => c.id === toChannelId)?.name ?? "canal de voz";
      const inst = this.getInstall(communityId)?.instances.find((i) => i.id === botInstanceId);
      this.saveSession({ ...ses, voiceChannelId: toChannelId });
      this.postReply({
        communityId,
        channelId: ses.textChannelId,
        instanceName: inst?.name ?? "Ludra Música",
        instanceIndex: inst?.index ?? 0,
        body: `Movido para ${chName}. A reprodução continua de onde estava.`,
      });
    });

    communityVoiceStore.onBotDisconnected(({ communityId, actorId, botInstanceId }) => {
      const ses = Object.values(this.sessions).find(
        (s) => s.communityId === communityId && s.botInstanceId === botInstanceId,
      );
      if (!ses) return;
      this.endSession(ses.id, {
        reason: "desconectado pela moderação",
        actorId,
        recordAudit: true,
        skipVoiceLeave: true,
      });
    });

    communityVoiceStore.onStatesChanged((communityId, states) => {
      const now = Date.now();
      for (const ses of this.getSessionsForCommunity(communityId)) {
        if (now - ses.updatedAt < 1500) continue;
        const channelHumans = states.filter((st) => !st.isBot && st.channelId === ses.voiceChannelId);
        const ownerStillInChannel = channelHumans.some((st) => st.userId === ses.ownerId);
        if (channelHumans.length === 0 || !ownerStillInChannel) {
          if (ses.queue.length === 0 || ses.status === "idle") {
            if (!this.idleTimers.has(ses.id)) {
              this.scheduleIdleLeave(ses);
            }
          } else {
            this.scheduleTrackEndTimer(ses);
          }
        }
      }
    });

    groupCallService.onUserLeftGroupCall((groupId) => {
      const ses = this.getGroupSession(groupId);
      if (!ses) return;
      if (ses.queue.length === 0 || ses.status === "idle") {
        if (!this.idleTimers.has(ses.id)) {
          this.scheduleIdleLeave(ses);
        }
      } else {
        this.scheduleTrackEndTimer(ses);
      }
    });
  }

  private flushSessionsNow() {
    if (this.persistTimer !== null && typeof window !== "undefined") {
      window.clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    try {
      const serialized = JSON.stringify(this.sessions);
      if (typeof window !== "undefined") {
        window.localStorage.setItem(STORAGE_SESSIONS, serialized);
      }
      if (this.bc) {
        const plain = JSON.parse(serialized) as Record<string, MusicSession>;
        this.bc.postMessage({ type: "musicSessionUpdated", sessions: plain, senderTabId: this.tabId });
      }
    } catch {}
  }

  private persistSessions() {
    if (typeof window === "undefined") return;
    if (this.persistTimer !== null) return;

    this.persistTimer = window.setTimeout(() => {
      this.persistTimer = null;
      this.flushSessionsNow();
    }, 60);
  }

  claimTabLeadership() {
    this.leaderTabId = this.tabId;
    this.controllingOtherTab = false;
    writeJson(STORAGE_LEADER, this.tabId);
    this.bc?.postMessage({ type: "leaderChanged", leaderTabId: this.tabId });
  }

  releaseTabLeadership() {
    if (this.leaderTabId === this.tabId) {
      this.leaderTabId = null;
      this.controllingOtherTab = false;
      writeJson(STORAGE_LEADER, null);
      this.bc?.postMessage({ type: "leaderChanged", leaderTabId: null });
    }
  }

  navigateToSessionCall(session: MusicSession) {
    if (session.callRef?.type === "group") {
      communityStore.discoverOpen = false;
      communityStore.activeCommunityId = null;
      return;
    }
    communityStore.discoverOpen = false;
    communityStore.selectCommunity(session.communityId);
    communityStore.selectChannel(session.voiceChannelId);
  }

  setLocalVolume(vol: number) {
    this.localVolume = Math.max(0, Math.min(100, Math.round(vol)));
    writeJson(STORAGE_AUDIO_PREFS, {
      volume: this.localVolume,
      ducking: this.duckingEnabled,
    });
    const cur = this.getCurrentVoiceSession();
    if (cur && cur.mode === "room") voiceBotWorker.setVolume(cur.botInstanceId, this.localVolume);
  }

  setDuckingEnabled(enabled: boolean) {
    this.duckingEnabled = enabled;
    writeJson(STORAGE_AUDIO_PREFS, {
      volume: this.localVolume,
      ducking: this.duckingEnabled,
    });
  }

  hasConsentedService(providerId: string): boolean {
    if (providerId === "youtube") return true;
    return Boolean(this.consentedServices[providerId]);
  }

  requestServiceConsent(providerId: MusicProviderId, label: string) {
    if (!this.consentedServices[providerId]) {
      this.pendingConsentService = { id: providerId, label };
    }
  }

  confirmServiceConsent(providerId: MusicProviderId) {
    this.consentedServices = { ...this.consentedServices, [providerId]: true };
    writeJson(STORAGE_CONSENT, this.consentedServices);
    this.pendingConsentService = null;
    this.unlockListening();
  }

  declineServiceConsent() {
    this.pendingConsentService = null;
    this.localStopped = true;
  }

  unlockListening() {
    this.listeningUnlocked = true;
    this.localStopped = false;
    this.autoplayBlocked = false;
  }

  getCurrentVoiceSession(): MusicSession | null {
    const curVoice = communityVoiceStore.current;
    if (curVoice) {
      return this.getSessionForChannel(curVoice.communityId, curVoice.channelId);
    }
    for (const s of Object.values(this.sessions)) {
      if (s.callRef?.type === "group" && groupCallService.isUserInGroupCall(s.callRef.id)) {
        return s;
      }
    }
    return null;
  }

  getGroupSession(groupId: string): MusicSession | null {
    return Object.values(this.sessions).find((s) => s.callRef?.type === "group" && s.callRef.id === groupId) ?? null;
  }

  getInstall(communityId: string): MusicBotInstall | null {
    return this.installs[communityId] ?? null;
  }

  getPrefix(communityId: string): string {
    return this.installs[communityId]?.settings.prefix || "m!";
  }

  getSessionsForCommunity(communityId: string): MusicSession[] {
    return Object.values(this.sessions).filter((s) => s.communityId === communityId);
  }

  getSessionForChannel(communityId: string, voiceChannelId: string): MusicSession | null {
    return (
      Object.values(this.sessions).find((s) => s.communityId === communityId && s.voiceChannelId === voiceChannelId) ??
      null
    );
  }

  getActiveSessionForCommunity(communityId: string, userId?: string): MusicSession | null {
    if (userId) {
      const vs = communityVoiceStore.getUserVoiceChannel(communityId, userId);
      if (vs) {
        return this.getSessionForChannel(communityId, vs.channelId);
      }
      return null;
    }
    return this.getSessionsForCommunity(communityId)[0] ?? null;
  }

  checkBotChannelPermissions(communityId: string, voiceChannelId: string): { ok: true } | { ok: false; error: string } {
    const install = this.getInstall(communityId);
    const channel = communityStore.channels.find((c) => c.id === voiceChannelId && c.communityId === communityId);
    if (!install || !channel) return { ok: false, error: "Canal de voz não encontrado." };

    const commRoles = communityStore.roles.filter((r) => r.communityId === communityId);
    const botRoleId = install.instances[0]?.roleId;
    const botRole = botRoleId ? commRoles.find((r) => r.id === botRoleId) : undefined;
    const everyoneRole = commRoles.find((r) => r.isDefault);
    const overrides = communityStore.overrides.filter((o) => o.channelId === voiceChannelId);
    const botOverride = botRoleId
      ? overrides.find((o) => o.targetType === "role" && o.targetId === botRoleId)
      : undefined;
    const everyoneOverride = everyoneRole
      ? overrides.find((o) => o.targetType === "role" && o.targetId === everyoneRole.id)
      : undefined;

    const required: ("viewChannels" | "connectVoice" | "speak")[] = ["viewChannels", "connectVoice", "speak"];
    for (const perm of required) {
      let allowed = Boolean(everyoneRole?.permissions.includes(perm) || botRole?.permissions.includes(perm));
      if (everyoneOverride?.deny.includes(perm)) allowed = false;
      if (everyoneOverride?.allow.includes(perm)) allowed = true;
      if (botOverride?.deny.includes(perm)) allowed = false;
      if (botOverride?.allow.includes(perm)) allowed = true;
      if (!allowed) {
        return {
          ok: false,
          error: `Falta a permissão '${BOT_CHANNEL_PERM_LABELS[perm]}' em ${channel.name} para o Ludra Música.`,
        };
      }
    }
    return { ok: true };
  }

  private checkBotSlotLimit(
    communityId: string,
    voiceChannelId: string,
    controllerUserId: string,
  ): { ok: true } | { ok: false; error: string } {
    const channel = communityStore.channels.find((c) => c.id === voiceChannelId && c.communityId === communityId);
    if (!channel || !channel.userLimit || channel.userLimit <= 0) return { ok: true };
    const count = communityVoiceStore.getChannelParticipants(communityId, voiceChannelId).length;
    const canBypass = communityStore.canReal(communityId, controllerUserId, "manageChannels", voiceChannelId);
    if (count >= channel.userLimit && !canBypass) {
      return {
        ok: false,
        error: `O canal ${channel.name} atingiu o limite de vagas (${count}/${channel.userLimit}).`,
      };
    }
    return { ok: true };
  }

  private postNeedVoiceReply(communityId: string, textChannelId: string, userId: string, pendingCommand: string) {
    const accessibleVoice = communityStore.channels
      .filter(
        (c) =>
          c.communityId === communityId &&
          c.type === "voice" &&
          communityStore.can(communityId, userId, "viewChannels", { channelId: c.id }) &&
          communityStore.can(communityId, userId, "connectVoice", { channelId: c.id }),
      )
      .map((c) => {
        const counts = communityVoiceStore.getChannelCounts(communityId, c.id);
        const countLabel =
          counts.bots > 0
            ? `${counts.humans} ${counts.humans === 1 ? "pessoa" : "pessoas"} + ${counts.bots} bot`
            : `${counts.humans} ${counts.humans === 1 ? "pessoa" : "pessoas"}`;
        return { channelId: c.id, name: c.name, countLabel, pendingCommand };
      });

    this.postReply({
      communityId,
      channelId: textChannelId,
      instanceName: "Ludra Música",
      instanceIndex: 0,
      title: "Entre em um canal de voz primeiro",
      body:
        accessibleVoice.length > 0
          ? "Escolha um canal de voz abaixo para entrar e executar o comando automaticamente:"
          : "Nenhum canal de voz acessível foi encontrado nesta comunidade.",
      selectableVoiceChannels: accessibleVoice,
      ephemeral: true,
      targetUserId: userId,
    });
  }

  async joinChannelAndRunCommand(
    communityId: string,
    textChannelId: string,
    voiceChannelId: string,
    userId: string,
    pendingCommand: string,
  ) {
    await communityVoiceStore.join(communityId, voiceChannelId, userId);
    await this.executeCommand({ communityId, channelId: textChannelId, userId, rawText: pendingCommand });
  }

  private clearTrackEndTimer(sessionId: string) {
    const t = this.trackEndTimers.get(sessionId);
    if (t !== undefined && typeof window !== "undefined") {
      window.clearTimeout(t);
    }
    this.trackEndTimers.delete(sessionId);
  }

  private scheduleTrackEndTimer(session: MusicSession) {
    this.clearTrackEndTimer(session.id);
    if (typeof window === "undefined") return;
    const track = session.queue[session.currentIndex];
    if (
      !track ||
      !track.durationMs ||
      track.durationMs <= 0 ||
      session.pausedAtMs !== null ||
      session.status !== "tocando"
    ) {
      return;
    }
    const baseRemaining = track.durationMs - getSessionExpectedMs(session, Date.now());

    const graceMs = session.mode === "together" ? 1800 : 0;
    const remainingMs = Math.max(250, baseRemaining + graceMs);
    const expectedItemId = track.queueItemId;
    const expectedNonce = session.playbackNonce ?? 0;
    const t = window.setTimeout(() => {
      this.trackEndTimers.delete(session.id);
      const cur = this.sessions[session.id];
      if (!cur || cur.pausedAtMs !== null) return;
      if (cur.queue[cur.currentIndex]?.queueItemId !== expectedItemId) return;
      if ((cur.playbackNonce ?? 0) !== expectedNonce) return;
      this.skipSession(cur.id, { fromAutoEnd: true });
    }, remainingMs);
    this.trackEndTimers.set(session.id, t);
  }

  private clearIdleTimer(sessionId: string) {
    const t = this.idleTimers.get(sessionId);
    if (t !== undefined && typeof window !== "undefined") {
      window.clearTimeout(t);
    }
    this.idleTimers.delete(sessionId);
  }

  private scheduleIdleLeave(session: MusicSession) {
    this.clearIdleTimer(session.id);
    if (typeof window === "undefined") return;
    const mins =
      session.callRef?.type === "group"
        ? (this.groupInstalls[session.communityId]?.emptyTimeoutMinutes ?? 3)
        : (this.getInstall(session.communityId)?.settings.emptyTimeoutMinutes ?? 3);
    const waitMs = Math.max(15_000, mins * 60_000);
    const t = window.setTimeout(() => {
      this.idleTimers.delete(session.id);
      const cur = this.sessions[session.id];
      if (!cur) return;
      if (cur.queue.length === 0 || cur.status === "idle") {
        this.endSession(cur.id, { reason: "por inatividade" });
      }
    }, waitMs);
    this.idleTimers.set(session.id, t);
  }

  private syncBotVoiceState(session: MusicSession) {
    const hasTrack = Boolean(session.queue[session.currentIndex]);
    const playing = hasTrack && session.pausedAtMs === null && session.status === "tocando";
    const paused = hasTrack && session.pausedAtMs !== null;
    if (session.callRef?.type === "group") {
      groupCallService.updateBotState(session.callRef.id, { playing, paused });
    } else {
      void communityVoiceStore.updateBotState(session.communityId, session.botInstanceId, {
        playing,
        paused,
      });
    }
    if (paused) voiceBotWorker.pause(session.botInstanceId);
    else if (playing) voiceBotWorker.resume(session.botInstanceId);
  }

  getChannelReplies(channelId: string, viewerId: string): MusicChatReply[] {
    return this.replies.filter((r) => r.channelId === channelId && (!r.ephemeral || r.targetUserId === viewerId));
  }

  getStats(communityId: string): MusicStats {
    return this.statsByCommunity[communityId] ?? emptyStats();
  }

  canViewStats(communityId: string, userId: string): boolean {
    const inst = this.getInstall(communityId);
    if (!inst) return false;
    const vis = inst.settings.statsVisibility;
    if (vis === "everyone") return true;
    if (communityStore.canReal(communityId, userId, "manageMusic")) return true;
    if (vis === "nobody") return false;
    const member = communityStore.getMember(communityId, userId);
    return Boolean(member && inst.settings.statsRoleIds.some((r) => member.roleIds.includes(r)));
  }

  isDjOrAdmin(communityId: string, userId: string): boolean {
    const comm = communityStore.communities.find((c) => c.id === communityId);
    if (!comm) return false;
    if (comm.ownerId === userId) return true;
    if (communityStore.can(communityId, userId, "useMusicControls")) return true;
    const djRoleId = this.getInstall(communityId)?.djRoleId;
    if (djRoleId) {
      const member = communityStore.getMember(communityId, userId);
      if (member?.roleIds.includes(djRoleId)) return true;
    }
    return false;
  }

  openAuthorize(preselectedCommunityId?: string | null) {
    this.authorizeTargetType = "community";
    this.authorizePreselectedCommunityId = preselectedCommunityId ?? null;
    this.authorizePreselectedGroupId = null;
    this.authorizeOpen = true;
  }

  openAuthorizeForGroup(preselectedGroupId?: string | null) {
    this.authorizeTargetType = "group";
    this.authorizePreselectedCommunityId = null;
    this.authorizePreselectedGroupId = preselectedGroupId ?? null;
    this.authorizeOpen = true;
  }

  openProductPage(opts?: {
    tab?: "overview" | "commands" | "faq" | "status" | "panel";
    scope?: "community" | "group";
    groupId?: string | null;
  }) {
    this.productPageTab = opts?.tab ?? "overview";
    this.productPagePanelScope = opts?.scope ?? "community";
    this.productPagePanelGroupId = opts?.groupId ?? null;
    this.productPageOpen = true;
  }

  closeAuthorize() {
    this.authorizeOpen = false;
  }

  isGroupMusicCornerOpen(groupId: string): boolean {
    return Boolean(this.groupMusicCornerByGroup[groupId]);
  }

  openGroupMusicCorner(groupId: string) {
    this.groupMusicCornerByGroup = { ...this.groupMusicCornerByGroup, [groupId]: true };
  }

  closeGroupMusicCorner(groupId: string) {
    if (!this.groupMusicCornerByGroup[groupId]) return;
    this.groupMusicCornerByGroup = { ...this.groupMusicCornerByGroup, [groupId]: false };
  }

  toggleGroupMusicCorner(groupId: string) {
    const next = !this.groupMusicCornerByGroup[groupId];
    this.groupMusicCornerByGroup = { ...this.groupMusicCornerByGroup, [groupId]: next };
  }

  ensureCommunityInstalled(communityId: string, installerId?: string): MusicBotInstall | null {
    const existing = this.installs[communityId];
    if (existing) return existing;
    const comm = communityStore.communities.find((c) => c.id === communityId);
    if (!comm) return null;
    const actor = installerId || comm.ownerId || "local-preview";
    const commRoles = communityStore.roles.filter((r) => r.communityId === comm.id);
    const maxPos = Math.max(1, ...commRoles.map((r) => r.position));
    const botRoleId = createId("role_music");
    const existingDj = commRoles.find((r) => !r.isDefault && r.name.toLowerCase() === "dj");
    const djRoleId = existingDj?.id ?? createId("role_dj");
    const newRoles = [
      {
        id: botRoleId,
        communityId: comm.id,
        name: "Ludra Música",
        color: "#8b5cf6",
        position: maxPos,
        permissions: [...MUSIC_INSTALL_PERMISSIONS],
        displaySeparately: false,
        mentionable: true,
        isDefault: false,
        isManaged: true,
      },
    ];
    if (!existingDj) {
      newRoles.push({
        id: djRoleId,
        communityId: comm.id,
        name: "DJ",
        color: "#a78bfa",
        position: Math.max(1, maxPos - 1),
        permissions: ["useMusic", "useMusicControls"],
        displaySeparately: false,
        mentionable: true,
        isDefault: false,
        isManaged: false,
      });
    }
    communityStore.roles = [...communityStore.roles, ...newRoles];

    const instance0: MusicInstance = {
      id: createId("minst"),
      index: 0,
      name: "Ludra Música",
      emblemId: 0,
      roleId: botRoleId,
      approvedPermissions: [...MUSIC_INSTALL_PERMISSIONS],
    };
    const settings = defaultSettings();
    settings.djRoleId = djRoleId;
    settings.preferredInstanceIds = [instance0.id];

    const install: MusicBotInstall = {
      communityId: comm.id,
      instances: [instance0],
      prefix: settings.prefix,
      djRoleId: settings.djRoleId,
      settings,
      installedBy: actor,
      installedAt: Date.now(),
    };
    this.installs = { ...this.installs, [comm.id]: install };
    writeJson(STORAGE_INSTALLS, this.installs);
    return install;
  }

  ensureGroupInstalled(groupId: string, groupName: string, userId: string): GroupMusicInstall {
    const existing = this.groupInstalls[groupId];
    if (existing) {
      if (groupName && existing.groupName !== groupName) {
        const updated = { ...existing, groupName };
        this.groupInstalls = { ...this.groupInstalls, [groupId]: updated };
        writeJson(STORAGE_GROUP_INSTALLS, this.groupInstalls);
        return updated;
      }
      return existing;
    }
    const created: GroupMusicInstall = {
      groupId,
      groupName: groupName || "Grupo",
      installedBy: userId || "local-preview",
      installedAt: Date.now(),
      approvedPermissions: [...MUSIC_INSTALL_PERMISSIONS],
      prefix: "m!",
      emptyTimeoutMinutes: 3,
    };
    this.groupInstalls = { ...this.groupInstalls, [groupId]: created };
    writeJson(STORAGE_GROUP_INSTALLS, this.groupInstalls);
    return created;
  }

  private isSupportedDirectMusicInput(raw: string): boolean {
    const trimmed = raw.trim();
    if (!trimmed) return false;
    return /^(https?:\/\/|spotify:|radio:|test:|cc0:)/i.test(trimmed);
  }

  patchTrackMeta(provider: MusicProviderId, trackId: string, meta: Partial<ResolvedMusicMeta>) {
    let changed = false;
    const nextSessions: Record<string, MusicSession> = { ...this.sessions };
    for (const [sid, ses] of Object.entries(this.sessions)) {
      let sesChanged = false;
      const nextQueue = ses.queue.map((item) => {
        if (item.provider !== provider || item.id !== trackId) return item;
        const nextTitle = meta.title || item.title;
        const nextArtist = meta.artist || item.artist;
        const nextCover = meta.coverUrl || item.coverUrl;
        if (nextTitle === item.title && nextArtist === item.artist && nextCover === item.coverUrl) {
          return item;
        }
        sesChanged = true;
        return {
          ...item,
          title: nextTitle,
          artist: nextArtist,
          coverUrl: nextCover,
          durationMs: meta.durationMs || item.durationMs,
        };
      });
      if (sesChanged) {
        changed = true;
        nextSessions[sid] = { ...ses, queue: nextQueue };
      }
    }
    if (changed) {
      this.sessions = nextSessions;
      this.persistSessions();
    }
  }

  async playLinkInCommunity(input: {
    communityId: string;
    userId: string;
    rawLink: string;
    voiceChannelId?: string;
    playNext?: boolean;
    forceDuplicate?: boolean;
  }): Promise<{
    ok: boolean;
    needsVoice?: boolean;
    error?: string;
    title?: string;
    artist?: string;
    providerLabel?: string;
  }> {
    const raw = input.rawLink.trim();
    if (!this.isSupportedDirectMusicInput(raw)) {
      return {
        ok: false,
        error: "Cole o link completo da música (ex.: https://www.youtube.com/watch?v=...).",
      };
    }

    const install = this.ensureCommunityInstalled(input.communityId, input.userId);
    if (!install) {
      return { ok: false, error: "Comunidade não encontrada." };
    }

    const quick = validateMusicLinkFast(raw, install.settings.enabledProviders);
    if (!quick.ok) {
      return { ok: false, error: quick.error };
    }
    prefetchMusicLink(raw, install.settings.enabledProviders);

    let voiceState = communityVoiceStore.current;
    const needsJoin = !voiceState || voiceState.communityId !== input.communityId;
    if (needsJoin && !input.voiceChannelId) {
      return {
        ok: false,
        needsVoice: true,
        error: "Entre em um canal de voz da comunidade para ouvir a música.",
      };
    }

    const [, routed] = await Promise.all([
      needsJoin && input.voiceChannelId
        ? communityVoiceStore.join(input.communityId, input.voiceChannelId, input.userId)
        : Promise.resolve(),
      routeMusicSourceFast(raw, install.settings.enabledProviders, (fullMeta) => {
        this.patchTrackMeta(fullMeta.provider, fullMeta.id, fullMeta);
      }),
    ]);

    voiceState = communityVoiceStore.current;
    if (!voiceState || voiceState.communityId !== input.communityId) {
      return {
        ok: false,
        needsVoice: true,
        error: "Entre em um canal de voz da comunidade para ouvir a música.",
      };
    }

    if (!routed.ok) {
      return { ok: false, error: routed.error };
    }

    if (routed.mode === "together" && !this.hasConsentedService(routed.providerId)) {
      this.requestServiceConsent(routed.providerId, routed.providerLabel);
    }

    const firstText = communityStore.channels
      .filter((c) => c.communityId === input.communityId && c.type === "text")
      .sort((a, b) => a.position - b.position)[0];

    await this.enqueueResolvedCallTrack({
      communityId: input.communityId,
      textChannelId: firstText?.id ?? `music_corner_${input.communityId}`,
      voiceChannelId: voiceState.channelId,
      userId: input.userId,
      meta: routed.meta,
      mode: routed.mode,
      flags: input.playNext ? { inserir: true } : {},
      command: input.playNext ? "inserir" : "tocar",
      forceDuplicate: input.forceDuplicate ?? true,
    });

    return {
      ok: true,
      title: routed.meta.title,
      artist: routed.meta.artist,
      providerLabel: routed.meta.providerLabel,
    };
  }

  async playLinkInGroup(input: {
    groupId: string;
    groupName: string;
    userId: string;
    rawLink: string;
    autoJoinCall?: boolean;
    playNext?: boolean;
    forceDuplicate?: boolean;
  }): Promise<{
    ok: boolean;
    needsCall?: boolean;
    error?: string;
    title?: string;
    artist?: string;
    providerLabel?: string;
  }> {
    const raw = input.rawLink.trim();
    if (!this.isSupportedDirectMusicInput(raw)) {
      return {
        ok: false,
        error: "Cole o link completo da música (ex.: https://www.youtube.com/watch?v=...).",
      };
    }

    this.ensureGroupInstalled(input.groupId, input.groupName, input.userId);

    const quick = validateMusicLinkFast(raw);
    if (!quick.ok) {
      return { ok: false, error: quick.error };
    }
    prefetchMusicLink(raw);

    const needsJoin = !groupCallService.isUserInGroupCall(input.groupId);
    if (needsJoin && !input.autoJoinCall) {
      return {
        ok: false,
        needsCall: true,
        error: `Entre na chamada de "${input.groupName}" para ouvir a música.`,
      };
    }

    const [joinedOk, routed] = await Promise.all([
      needsJoin ? groupCallService.startOrJoinGroupCall(input.groupId, input.userId) : Promise.resolve(true),
      routeMusicSourceFast(raw, undefined, (fullMeta) => {
        this.patchTrackMeta(fullMeta.provider, fullMeta.id, fullMeta);
      }),
    ]);

    if (!joinedOk) {
      return { ok: false, error: "Não foi possível entrar na chamada do grupo." };
    }

    if (!routed.ok) {
      return { ok: false, error: routed.error };
    }

    if (routed.mode === "together" && !this.hasConsentedService(routed.providerId)) {
      this.requestServiceConsent(routed.providerId, routed.providerLabel);
    }

    await this.enqueueGroupCallTrack(input.groupId, input.groupName, input.userId, routed.meta, routed.mode, {
      flags: input.playNext ? { inserir: true } : {},
      command: input.playNext ? "inserir" : "tocar",
      forceDuplicate: input.forceDuplicate ?? true,
    });

    return {
      ok: true,
      title: routed.meta.title,
      artist: routed.meta.artist,
      providerLabel: routed.meta.providerLabel,
    };
  }

  install(input: { communityId: string; installerId: string; approvedPermissions: PermissionKey[] }): {
    ok: boolean;
    error?: string;
  } {
    const comm = communityStore.communities.find((c) => c.id === input.communityId);
    if (!comm) return { ok: false, error: "Comunidade não encontrada." };
    if (
      comm.ownerId !== input.installerId &&
      !communityStore.canReal(comm.id, input.installerId, "manageCommunity") &&
      !communityStore.canReal(comm.id, input.installerId, "manageMusic")
    ) {
      return { ok: false, error: "Apenas o Dono ou quem tem Gerenciar comunidade pode adicionar o Ludra Música." };
    }
    if (this.installs[comm.id]) {
      return { ok: false, error: "Ludra Música já está instalado nesta comunidade." };
    }

    const prevRoles = [...communityStore.roles];
    const prevMessages = [...communityStore.messages];
    const prevAudit = [...communityStore.auditLogs];

    try {
      const commRoles = communityStore.roles.filter((r) => r.communityId === comm.id);
      const commMembers = communityStore.members.filter((m) => m.communityId === comm.id);
      const permCtx = { community: comm, roles: commRoles, members: commMembers, overrides: communityStore.overrides };
      const granted = input.approvedPermissions.filter((p) => canGrantPermission(permCtx, input.installerId, p));

      const installer = commMembers.find((m) => m.userId === input.installerId);
      const installerPos = getHighestRolePosition(comm, installer, commRoles);
      const maxPos = Math.max(1, ...commRoles.map((r) => r.position));
      const botPos = Number.isFinite(installerPos) ? Math.max(1, installerPos - 1) : Math.max(1, maxPos);

      const botRoleId = createId("role_music");
      const djRoleId = createId("role_dj");

      const existingDj = commRoles.find((r) => !r.isDefault && r.name.toLowerCase() === "dj");
      const newRoles = [
        {
          id: botRoleId,
          communityId: comm.id,
          name: "Ludra Música",
          color: "#8b5cf6",
          position: botPos,
          permissions: granted,
          displaySeparately: false,
          mentionable: true,
          isDefault: false,
          isManaged: true,
        },
      ];
      if (!existingDj) {
        newRoles.push({
          id: djRoleId,
          communityId: comm.id,
          name: "DJ",
          color: "#a78bfa",
          position: Math.max(1, botPos - 1),
          permissions: ["useMusic", "useMusicControls"],
          displaySeparately: false,
          mentionable: true,
          isDefault: false,
          isManaged: false,
        });
      }
      communityStore.roles = [...communityStore.roles, ...newRoles];

      const instance0: MusicInstance = {
        id: createId("minst"),
        index: 0,
        name: "Ludra Música",
        emblemId: 0,
        roleId: botRoleId,
        approvedPermissions: granted,
      };
      const settings = defaultSettings();
      settings.djRoleId = existingDj?.id ?? djRoleId;
      settings.preferredInstanceIds = [instance0.id];

      const install: MusicBotInstall = {
        communityId: comm.id,
        instances: [instance0],
        prefix: settings.prefix,
        djRoleId: settings.djRoleId,
        settings,
        installedBy: input.installerId,
        installedAt: Date.now(),
      };
      this.installs = { ...this.installs, [comm.id]: install };
      writeJson(STORAGE_INSTALLS, this.installs);

      const installerName = input.installerId;
      const firstText = communityStore.channels
        .filter((c) => c.communityId === comm.id && c.type === "text")
        .sort((a, b) => a.position - b.position)[0];
      if (firstText) {
        communityStore.messages = [
          ...communityStore.messages,
          {
            id: createId("sysmsg"),
            channelId: firstText.id,
            authorId: "sistema",
            content: `Ludra Música foi adicionado por ${installerName}.`,
            createdAt: Date.now(),
            editedAt: null,
          },
        ];
      }

      communityStore.auditLogs = [
        {
          id: createId("audit"),
          communityId: comm.id,
          actorId: input.installerId,
          action: "music_installed",
          target: "Ludra Música",
          details: `Ludra Música adicionado por ${installerName} (${granted.length} permissões).`,
          createdAt: Date.now(),
        },
        ...communityStore.auditLogs,
      ];
      communityStore.notify("success", `Ludra Música foi adicionado a ${comm.name}.`);
      return { ok: true };
    } catch {
      communityStore.roles = prevRoles;
      communityStore.messages = prevMessages;
      communityStore.auditLogs = prevAudit;
      return { ok: false, error: "Erro ao instalar o Ludra Música. Nenhuma alteração foi mantida." };
    }
  }

  addInstance(communityId: string, actorId: string): { ok: boolean; error?: string } {
    if (!communityStore.canReal(communityId, actorId, "manageMusic")) {
      return { ok: false, error: "Você precisa da permissão Gerenciar Ludra Música." };
    }
    const inst = this.installs[communityId];
    if (!inst) return { ok: false, error: "Instale o Ludra Música primeiro." };
    if (inst.instances.length >= MAX_MUSIC_BOTS_PER_COMMUNITY) {
      return { ok: false, error: `Limite de ${MAX_MUSIC_BOTS_PER_COMMUNITY} instâncias por comunidade atingido.` };
    }

    const usedIndices = new Set(inst.instances.map((i) => i.index));
    let nextIdx = 1;
    while (usedIndices.has(nextIdx)) nextIdx += 1;
    const name = `Ludra Música (${nextIdx})`;
    const roleId = createId("role_music");

    communityStore.roles = [
      ...communityStore.roles,
      {
        id: roleId,
        communityId,
        name,
        color: "#8b5cf6",
        position: 1,
        permissions: [...MUSIC_INSTALL_PERMISSIONS],
        displaySeparately: false,
        mentionable: true,
        isDefault: false,
        isManaged: true,
      },
    ];

    const newInstance: MusicInstance = {
      id: createId("minst"),
      index: nextIdx,
      name,
      emblemId: nextIdx,
      roleId,
      approvedPermissions: [...MUSIC_INSTALL_PERMISSIONS],
    };

    const updated: MusicBotInstall = {
      ...inst,
      instances: [...inst.instances, newInstance],
      settings: {
        ...inst.settings,
        preferredInstanceIds: [...inst.settings.preferredInstanceIds, newInstance.id],
      },
    };
    this.installs = { ...this.installs, [communityId]: updated };
    writeJson(STORAGE_INSTALLS, this.installs);
    communityStore.notify("success", `${name} adicionada à comunidade.`);
    return { ok: true };
  }

  removeInstall(communityId: string, actorId: string): boolean {
    if (!communityStore.canReal(communityId, actorId, "manageMusic")) return false;
    const inst = this.installs[communityId];
    if (!inst) return false;

    for (const s of this.getSessionsForCommunity(communityId)) {
      this.endSession(s.id);
    }

    const managedRoleIds = new Set(inst.instances.map((i) => i.roleId));
    communityStore.roles = communityStore.roles.filter((r) => !managedRoleIds.has(r.id));

    const next = { ...this.installs };
    delete next[communityId];
    this.installs = next;
    writeJson(STORAGE_INSTALLS, this.installs);

    const actorName = actorId;
    communityStore.auditLogs = [
      {
        id: createId("audit"),
        communityId,
        actorId,
        action: "music_removed",
        target: "Ludra Música",
        details: `Ludra Música removido por ${actorName}.`,
        createdAt: Date.now(),
      },
      ...communityStore.auditLogs,
    ];
    communityStore.notify("info", "Ludra Música removido da comunidade.");
    return true;
  }

  updateSettings(communityId: string, actorId: string, patch: Partial<MusicCommunitySettings>) {
    if (!communityStore.canReal(communityId, actorId, "manageMusic")) return;
    const inst = this.installs[communityId];
    if (!inst) return;
    const nextSettings: MusicCommunitySettings = {
      ...inst.settings,
      ...patch,
      enabledProviders: patch.enabledProviders
        ? { ...inst.settings.enabledProviders, ...patch.enabledProviders }
        : inst.settings.enabledProviders,
    };
    this.installs = {
      ...this.installs,
      [communityId]: {
        ...inst,
        prefix: nextSettings.prefix,
        djRoleId: nextSettings.djRoleId,
        settings: nextSettings,
      },
    };
    writeJson(STORAGE_INSTALLS, this.installs);
  }

  private postReply(reply: Omit<MusicChatReply, "id" | "createdAt">) {
    this.replies = [...this.replies.slice(-120), { ...reply, id: createId("mrep"), createdAt: Date.now() }];
  }

  dismissReply(replyId: string) {
    this.replies = this.replies.filter((r) => r.id !== replyId);
  }

  private recordTrackStat(communityId: string, track: TrackRef) {
    const prev = this.getStats(communityId);
    const d = new Date();
    const byHour = [...prev.byHour];
    byHour[d.getHours()] = (byHour[d.getHours()] ?? 0) + 1;
    const byWeekday = [...prev.byWeekday];
    byWeekday[d.getDay()] = (byWeekday[d.getDay()] ?? 0) + 1;

    const tkKey = `${track.provider}:${track.id}`;
    const prevTk = prev.topTracks[tkKey];
    const prevReq = prev.topRequesters[track.requestedById];

    this.statsByCommunity = {
      ...this.statsByCommunity,
      [communityId]: {
        tracksPlayed: prev.tracksPlayed + 1,
        totalListenMs: prev.totalListenMs + (track.durationMs || 180_000),
        topTracks: {
          ...prev.topTracks,
          [tkKey]: {
            id: track.id,
            title: track.title,
            artist: track.artist,
            provider: track.providerLabel,
            coverUrl: track.coverUrl,
            count: (prevTk?.count ?? 0) + 1,
          },
        },
        topRequesters: {
          ...prev.topRequesters,
          [track.requestedById]: {
            name: track.requestedByName,
            count: (prevReq?.count ?? 0) + 1,
          },
        },
        byHour,
        byWeekday,
      },
    };
    writeJson(STORAGE_STATS, this.statsByCommunity);
  }

  private resolveOrAllocateSession(
    communityId: string,
    voiceChannelId: string,
    textChannelId: string,
    userId: string,
    targetInstanceIndex: number | null,
  ): { ok: true; session: MusicSession; instance: MusicInstance } | { ok: false; error: string } {
    const install = this.getInstall(communityId);
    if (!install) return { ok: false, error: "Ludra Música não está instalado nesta comunidade." };

    const existingInVoice = this.getSessionForChannel(communityId, voiceChannelId);
    if (existingInVoice) {
      const inst = install.instances.find((i) => i.id === existingInVoice.botInstanceId) ?? install.instances[0];
      return { ok: true, session: existingInVoice, instance: inst };
    }

    const activeSessions = this.getSessionsForCommunity(communityId);
    if (!install.settings.allowMultipleSessionsPerUser) {
      const owned = activeSessions.find((s) => s.ownerId === userId);
      if (owned) {
        const prevHumans = communityVoiceStore
          .getChannelParticipants(communityId, owned.voiceChannelId)
          .filter((p) => !p.isBot);
        const canAutoMove =
          owned.queue.length === 0 || owned.status === "idle" || !prevHumans.some((p) => p.userId === userId);
        if (canAutoMove) {
          const inst = install.instances.find((i) => i.id === owned.botInstanceId) ?? install.instances[0];
          void communityVoiceStore.moveBot(communityId, owned.botInstanceId, voiceChannelId);
          const moved: MusicSession = {
            ...owned,
            voiceChannelId,
            textChannelId,
            callRef: { type: "community", id: voiceChannelId },
            updatedAt: Date.now(),
          };
          this.sessions = { ...this.sessions, [moved.id]: moved };
          this.persistSessions();
          return { ok: true, session: moved, instance: inst };
        }
        const chName = communityStore.channels.find((c) => c.id === owned.voiceChannelId)?.name ?? "outro canal";
        return {
          ok: false,
          error: `Você já controla uma sessão ativa em #${chName}. Encerre-a com /sair ou ative "várias sessões por usuário" no painel.`,
        };
      }
    }

    const busyIds = new Set(activeSessions.map((s) => s.botInstanceId));
    let chosen: MusicInstance | undefined;

    if (targetInstanceIndex !== null) {
      chosen = install.instances.find((i) => i.index === targetInstanceIndex && !busyIds.has(i.id));
      if (!chosen) {
        return { ok: false, error: `A instância Ludra Música (${targetInstanceIndex}) está ocupada ou não existe.` };
      }
    } else {
      const userPref = this.userPreferredByUser[userId] ?? [];
      for (const idx of userPref) {
        const cand = install.instances.find((i) => i.index === idx && !busyIds.has(i.id));
        if (cand) {
          chosen = cand;
          break;
        }
      }
      if (!chosen) {
        for (const id of install.settings.preferredInstanceIds) {
          const cand = install.instances.find((i) => i.id === id && !busyIds.has(i.id));
          if (cand) {
            chosen = cand;
            break;
          }
        }
      }
      if (!chosen) {
        chosen = install.instances.find((i) => !busyIds.has(i.id));
      }
    }

    if (!chosen) {
      const summary = activeSessions
        .map((s) => {
          const instName = install.instances.find((i) => i.id === s.botInstanceId)?.name ?? "Instância";
          const chName = communityStore.channels.find((c) => c.id === s.voiceChannelId)?.name ?? "Voz";
          const ownerName = s.ownerId;
          return `${instName}: #${chName} (dono: ${ownerName})`;
        })
        .join(" · ");
      return { ok: false, error: `Todas as instâncias de música estão em uso — ${summary}` };
    }

    const session: MusicSession = {
      id: createId("mses"),
      communityId,
      botInstanceId: chosen.id,
      voiceChannelId,
      textChannelId,
      ownerId: userId,
      mode: "together",
      status: "tocando",
      queue: [],
      undoStack: [],
      currentIndex: 0,
      startedAtServerMs: Date.now(),
      pausedAtMs: null,
      repeat: "nada",
      shuffle: false,
      autoplay: false,
      leaveAfterCurrent: false,
      participants: [userId],
      skipVotes: [],
      updatedAt: Date.now(),
    };
    this.sessions = { ...this.sessions, [session.id]: session };
    this.persistSessions();
    return { ok: true, session, instance: chosen };
  }

  private saveSession(session: MusicSession) {
    const updated = { ...session, updatedAt: Date.now() };
    this.sessions = { ...this.sessions, [session.id]: updated };
    this.persistSessions();
    this.syncBotVoiceState(updated);
    if (updated.queue.length === 0) {
      this.clearTrackEndTimer(updated.id);
      this.scheduleIdleLeave(updated);
    } else {
      this.clearIdleTimer(updated.id);
      this.scheduleTrackEndTimer(updated);
    }
  }

  endSession(
    sessionId: string,
    opts?: { reason?: string; actorId?: string; recordAudit?: boolean; skipVoiceLeave?: boolean },
  ) {
    const s = this.sessions[sessionId];
    this.clearIdleTimer(sessionId);
    this.clearTrackEndTimer(sessionId);
    if (!s) return;

    const inst = this.getInstall(s.communityId)?.instances.find((i) => i.id === s.botInstanceId);
    const instName = inst?.name ?? "Ludra Música";
    const chName =
      s.callRef?.type === "group"
        ? `chamada de ${this.groupInstalls[s.communityId]?.groupName || "grupo"}`
        : (communityStore.channels.find((c) => c.id === s.voiceChannelId)?.name ?? "canal de voz");

    const next = { ...this.sessions };
    delete next[sessionId];
    this.sessions = next;
    this.previewOnlyWarning = false;
    this.outOfSync = false;
    this.persistSessions();

    voiceBotWorker.stopWorker(s.botInstanceId);
    if (!opts?.skipVoiceLeave) {
      if (s.callRef?.type === "group") {
        groupCallService.leaveBot(s.callRef.id);
      } else {
        void communityVoiceStore.leaveBot(s.communityId, s.botInstanceId);
      }
    }

    const suffix = opts?.reason ? (opts.reason.startsWith("por ") ? ` ${opts.reason}` : ` (${opts.reason})`) : "";
    this.postReply({
      communityId: s.communityId,
      channelId: s.textChannelId,
      instanceName: instName,
      instanceIndex: inst?.index ?? 0,
      body: `${instName} saiu de ${chName}${suffix}.`,
    });

    if (opts?.recordAudit) {
      communityStore.auditLogs = [
        {
          id: createId("aud"),
          communityId: s.communityId,
          actorId: opts.actorId ?? s.ownerId,
          action: "music_session_ended",
          target: instName,
          details: `${instName} saiu de ${chName}${suffix}`,
          createdAt: Date.now(),
        },
        ...communityStore.auditLogs,
      ];
    }
  }

  syncMeasuredTrackDuration(sessionId: string, queueItemId: string, measuredDurationMs: number) {
    if (!measuredDurationMs || measuredDurationMs <= 3000) return;
    const s = this.sessions[sessionId];
    if (!s) return;
    const cur = s.queue[s.currentIndex];
    if (!cur || cur.queueItemId !== queueItemId) return;
    if (Math.abs((cur.durationMs || 0) - measuredDurationMs) <= 2000) return;
    const nextQueue = s.queue.map((t, i) => (i === s.currentIndex ? { ...t, durationMs: measuredDurationMs } : t));
    this.saveSession({ ...s, queue: nextQueue });
  }

  togglePauseSession(sessionId: string, knownPositionMs?: number) {
    const s = this.sessions[sessionId];
    if (!s) return;
    const now = Date.now();
    if (s.pausedAtMs === null) {
      const track = s.queue[s.currentIndex];
      const fallbackMs = getSessionExpectedMs(s, now);
      const rawPos =
        typeof knownPositionMs === "number" && Number.isFinite(knownPositionMs) && knownPositionMs >= 0
          ? knownPositionMs
          : fallbackMs;
      const clampedPos = track?.durationMs ? Math.min(track.durationMs, rawPos) : rawPos;
      this.saveSession({ ...s, pausedAtMs: clampedPos, status: "pausado" });
    } else {
      this.saveSession({ ...s, startedAtServerMs: now - s.pausedAtMs, pausedAtMs: null, status: "tocando" });
    }
  }

  pauseSession(sessionId: string, knownPositionMs?: number): boolean {
    const s = this.sessions[sessionId];
    if (!s || s.pausedAtMs !== null) return false;
    const track = s.queue[s.currentIndex];
    const fallbackMs = getSessionExpectedMs(s, Date.now());
    const rawPos =
      typeof knownPositionMs === "number" && Number.isFinite(knownPositionMs) && knownPositionMs >= 0
        ? knownPositionMs
        : fallbackMs;
    const clampedPos = track?.durationMs ? Math.min(track.durationMs, rawPos) : rawPos;
    this.saveSession({ ...s, pausedAtMs: clampedPos, status: "pausado" });
    return true;
  }

  resumeSession(sessionId: string): boolean {
    const s = this.sessions[sessionId];
    if (!s || s.pausedAtMs === null) return false;
    const now = Date.now();
    this.claimTabLeadership();
    this.unlockListening();
    this.saveSession({ ...s, startedAtServerMs: now - s.pausedAtMs, pausedAtMs: null, status: "tocando" });
    return true;
  }

  private shuffleItemsDifferent<T extends { queueItemId: string }>(items: T[]): T[] {
    if (items.length <= 1) return [...items];
    const shuffled = [...items];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    const unchanged = shuffled.every((item, idx) => item.queueItemId === items[idx].queueItemId);
    if (unchanged) {
      [shuffled[0], shuffled[1]] = [shuffled[1], shuffled[0]];
    }
    return shuffled;
  }

  skipSession(sessionId: string, opts?: { fromAutoEnd?: boolean }) {
    const s = this.sessions[sessionId];
    if (!s || s.queue.length === 0) return;
    if (s.leaveAfterCurrent) {
      this.endSession(sessionId);
      return;
    }
    const now = Date.now();
    const fromAutoEnd = Boolean(opts?.fromAutoEnd);

    if (s.callRef?.type === "group") {
      if (groupCallService.getGroupParticipantCount(s.callRef.id).humans === 0) {
        this.saveSession({
          ...s,
          queue: [],
          currentIndex: 0,
          status: "idle",
          pausedAtMs: null,
          skipVotes: [],
        });
        return;
      }
    } else {
      const channelHumans = communityVoiceStore
        .getChannelParticipants(s.communityId, s.voiceChannelId)
        .filter((p) => !p.isBot);
      const ownerStillInChannel = channelHumans.some((p) => p.userId === s.ownerId);
      if (channelHumans.length === 0 || !ownerStillInChannel) {
        this.saveSession({
          ...s,
          queue: [],
          currentIndex: 0,
          status: "idle",
          pausedAtMs: null,
          skipVotes: [],
        });
        return;
      }
    }

    const nextNonce = (s.playbackNonce ?? 0) + 1;
    let nextQueue = s.queue;
    let nextIdx = s.currentIndex + 1;

    if (s.repeat === "faixa" && (fromAutoEnd || s.queue.length === 1)) {
      nextIdx = s.currentIndex;
    } else if (nextIdx >= s.queue.length) {
      if (s.repeat === "fila") {
        if (s.shuffle && s.queue.length > 1) {
          const currentId = s.queue[s.currentIndex]?.queueItemId;
          const reshuffled = this.shuffleItemsDifferent(s.queue);
          if (currentId && reshuffled[0]?.queueItemId === currentId) {
            [reshuffled[0], reshuffled[reshuffled.length - 1]] = [reshuffled[reshuffled.length - 1], reshuffled[0]];
          }
          nextQueue = reshuffled;
        }
        nextIdx = 0;
      } else if (s.autoplay) {
        const favs = this.favoritesByUser[s.ownerId] ?? [];
        if (favs.length > 0) {
          const pick = favs[Math.floor(Math.random() * favs.length)];
          const added: TrackRef = {
            ...pick,
            queueItemId: createId("qtr"),
            requestedById: s.ownerId,
            requestedByName: "Autoplay",
            addedAt: now,
          };
          this.saveSession({
            ...s,
            queue: [...s.queue, added],
            currentIndex: s.queue.length,
            startedAtServerMs: now,
            pausedAtMs: null,
            playbackNonce: nextNonce,
            skipVotes: [],
          });
          return;
        }
        this.endSession(sessionId);
        return;
      } else {
        this.saveSession({
          ...s,
          queue: [],
          currentIndex: 0,
          status: "idle",
          pausedAtMs: null,
          playbackNonce: nextNonce,
          skipVotes: [],
        });
        return;
      }
    }
    this.previewOnlyWarning = false;
    const nextTrack = nextQueue[nextIdx];
    this.saveSession({
      ...s,
      mode: nextTrack?.embedUrl ? "together" : "room",
      queue: nextQueue,
      currentIndex: nextIdx,
      startedAtServerMs: now,
      pausedAtMs: null,
      playbackNonce: nextNonce,
      skipVotes: [],
    });
    if (nextTrack && s.textChannelId) {
      const inst = this.getInstall(s.communityId)?.instances.find((i) => i.id === s.botInstanceId);
      const voiceChName = communityStore.channels.find((c) => c.id === s.voiceChannelId)?.name ?? "canal de voz";
      const modeBody =
        s.mode === "together"
          ? `Ouvindo junto no ${nextTrack.providerLabel}: cada pessoa ouve com a própria conta.`
          : `Tocando na call ${voiceChName} · ${nextTrack.providerLabel}.`;
      this.postReply({
        communityId: s.communityId,
        channelId: s.textChannelId,
        instanceName: inst?.name ?? "Ludra Música",
        instanceIndex: inst?.index ?? 0,
        title: `Tocando agora · ${nextTrack.title}`,
        body: `${nextTrack.artist} · ${modeBody}`,
        trackRef: {
          id: nextTrack.id,
          title: nextTrack.title,
          provider: nextTrack.provider,
          providerLabel: nextTrack.providerLabel,
          coverUrl: nextTrack.coverUrl,
          canonicalUrl: nextTrack.canonicalUrl,
        },
        footer: s.mode === "together" ? `OUVINDO JUNTO · ${nextTrack.providerLabel}` : nextTrack.licenseNote,
        nowPlayingSessionId: s.id,
      });
    }
  }

  previousSession(sessionId: string) {
    const s = this.sessions[sessionId];
    if (!s || s.queue.length === 0) return;
    const prevIdx =
      s.currentIndex > 0 ? s.currentIndex - 1 : s.repeat === "fila" && s.queue.length > 1 ? s.queue.length - 1 : 0;
    const prevTrack = s.queue[prevIdx];
    this.saveSession({
      ...s,
      mode: prevTrack?.embedUrl ? "together" : "room",
      currentIndex: prevIdx,
      startedAtServerMs: Date.now(),
      pausedAtMs: null,
      playbackNonce: (s.playbackNonce ?? 0) + 1,
      skipVotes: [],
    });
  }

  seekSession(sessionId: string, positionMs: number) {
    const s = this.sessions[sessionId];
    if (!s) return;
    const now = Date.now();
    const clamped = Math.max(0, positionMs);
    this.saveSession(
      s.pausedAtMs !== null ? { ...s, pausedAtMs: clamped } : { ...s, startedAtServerMs: now - clamped },
    );
  }

  removeQueueItem(sessionId: string, index: number) {
    const s = this.sessions[sessionId];
    if (!s || index < 0 || index >= s.queue.length) return;
    const undoStack = [...s.undoStack.slice(-5), [...s.queue]];
    const nextQueue = s.queue.filter((_, i) => i !== index);
    if (nextQueue.length === 0) {
      this.endSession(sessionId);
      return;
    }
    const nextIndex = index < s.currentIndex ? s.currentIndex - 1 : Math.min(s.currentIndex, nextQueue.length - 1);
    this.saveSession({ ...s, queue: nextQueue, currentIndex: nextIndex, undoStack });
  }

  moveQueueItem(sessionId: string, from: number, to: number) {
    const s = this.sessions[sessionId];
    if (!s || from < 0 || from >= s.queue.length || to < 0 || to >= s.queue.length) return;
    const undoStack = [...s.undoStack.slice(-5), [...s.queue]];
    const nextQueue = [...s.queue];
    const [item] = nextQueue.splice(from, 1);
    nextQueue.splice(to, 0, item);
    this.saveSession({ ...s, queue: nextQueue, undoStack });
  }

  jumpToQueueItem(sessionId: string, index: number) {
    const s = this.sessions[sessionId];
    if (!s || index < 0 || index >= s.queue.length) return;
    const targetTrack = s.queue[index];
    this.saveSession({
      ...s,
      mode: targetTrack?.embedUrl ? "together" : "room",
      currentIndex: index,
      startedAtServerMs: Date.now(),
      pausedAtMs: null,
      playbackNonce: (s.playbackNonce ?? 0) + 1,
      skipVotes: [],
    });
  }

  setRepeatSession(sessionId: string, repeat: MusicRepeatMode) {
    const s = this.sessions[sessionId];
    if (s) this.saveSession({ ...s, repeat });
  }

  toggleShuffleSession(sessionId: string) {
    const s = this.sessions[sessionId];
    if (!s) return;
    const current = s.queue[s.currentIndex] ?? null;

    if (!s.shuffle) {
      const preShuffleOrder = s.queue.map((item) => item.queueItemId);
      if (!current || s.queue.length <= 1) {
        this.saveSession({ ...s, shuffle: true, preShuffleOrder });
        return;
      }
      const others = s.queue.filter((_, idx) => idx !== s.currentIndex);
      const shuffledOthers = this.shuffleItemsDifferent(others);
      this.saveSession({
        ...s,
        shuffle: true,
        preShuffleOrder,
        queue: [current, ...shuffledOthers],
        currentIndex: 0,
      });
      return;
    }

    if (s.preShuffleOrder && s.preShuffleOrder.length > 0 && s.queue.length > 1) {
      const byId = new Map(s.queue.map((item) => [item.queueItemId, item]));
      const restored: TrackRef[] = [];
      const seen = new Set<string>();
      for (const id of s.preShuffleOrder) {
        const item = byId.get(id);
        if (item && !seen.has(id)) {
          restored.push(item);
          seen.add(id);
        }
      }
      for (const item of s.queue) {
        if (!seen.has(item.queueItemId)) {
          restored.push(item);
          seen.add(item.queueItemId);
        }
      }
      const restoredIdx = current
        ? Math.max(
            0,
            restored.findIndex((item) => item.queueItemId === current.queueItemId),
          )
        : 0;
      this.saveSession({
        ...s,
        shuffle: false,
        preShuffleOrder: undefined,
        queue: restored,
        currentIndex: restoredIdx,
      });
      return;
    }

    this.saveSession({ ...s, shuffle: false, preShuffleOrder: undefined });
  }

  shuffleQueue(sessionId: string) {
    const s = this.sessions[sessionId];
    if (!s) return;
    const current = s.queue[s.currentIndex] ?? null;
    if (!current || s.queue.length <= 1) {
      this.saveSession({ ...s, shuffle: true });
      return;
    }
    const others = s.queue.filter((_, idx) => idx !== s.currentIndex);
    const shuffledOthers = this.shuffleItemsDifferent(others);
    this.saveSession({
      ...s,
      shuffle: true,
      preShuffleOrder: s.preShuffleOrder ?? s.queue.map((item) => item.queueItemId),
      queue: [current, ...shuffledOthers],
      currentIndex: 0,
    });
  }

  clearUpcomingQueue(sessionId: string) {
    const s = this.sessions[sessionId];
    if (!s || s.queue.length <= 1) return;
    const current = s.queue[s.currentIndex];
    if (!current) return;
    this.saveSession({ ...s, queue: [current], currentIndex: 0 });
  }

  voteSkipSession(sessionId: string, userId: string): { skipped: boolean; votes: number; needed: number } {
    const s = this.sessions[sessionId];
    if (!s) return { skipped: false, votes: 0, needed: 1 };
    const pct = this.getInstall(s.communityId)?.settings.skipVotePercent ?? 50;
    const votes = s.skipVotes.includes(userId) ? s.skipVotes : [...s.skipVotes, userId];
    const needed = Math.max(1, Math.ceil((Math.max(1, s.participants.length) * pct) / 100));
    if (votes.length >= needed) {
      this.skipSession(sessionId);
      return { skipped: true, votes: votes.length, needed };
    }
    this.saveSession({ ...s, skipVotes: votes });
    return { skipped: false, votes: votes.length, needed };
  }

  checkGuessAnswer(communityId: string, channelId: string, userId: string, content: string): boolean {
    const game = this.guessGames[channelId];
    if (!game || !game.active || !game.currentTrack) return false;
    const target = normalizeAnswer(game.currentTrack.title);
    const guess = normalizeAnswer(content);
    if (!guess) return false;
    const dist = editDistance(guess, target);
    const maxTol = Math.max(1, Math.floor(target.length * 0.25));
    if (guess !== target && !target.includes(guess) && dist > maxTol) return false;

    const elapsedSec = Math.max(1, Math.floor((Date.now() - game.roundStartedAt) / 1000));
    const points = Math.max(10, 100 - elapsedSec * 3);
    const userName = userId;
    const prevScore = game.scores[userId]?.points ?? 0;

    const commRank = this.gameRankingByCommunity[communityId] ?? {};
    const prevRank = commRank[userId] ?? { name: userName, weekly: 0, total: 0 };
    this.gameRankingByCommunity = {
      ...this.gameRankingByCommunity,
      [communityId]: {
        ...commRank,
        [userId]: { name: userName, weekly: prevRank.weekly + points, total: prevRank.total + points },
      },
    };
    writeJson(STORAGE_RANKING, this.gameRankingByCommunity);

    const nextScores = { ...game.scores, [userId]: { name: userName, points: prevScore + points } };
    const isLast = game.round >= game.totalRounds;

    if (isLast) {
      const board = Object.values(nextScores)
        .sort((a, b) => b.points - a.points)
        .map((e, i) => `${i + 1}. ${e.name} — ${e.points} pts`)
        .join("\n");
      this.guessGames = { ...this.guessGames, [channelId]: { ...game, active: false, scores: nextScores } };
      this.postReply({
        communityId,
        channelId,
        instanceName: "Ludra Música",
        instanceIndex: 0,
        title: `Acertou! "${game.currentTrack.title}" (+${points} pts)`,
        body: `Fim de jogo! Placar final:\n${board}`,
      });
    } else {
      const nextTrack = this.pickRandomCc0Track(game.genreFilter, game.currentTrack.id);
      this.guessGames = {
        ...this.guessGames,
        [channelId]: {
          ...game,
          round: game.round + 1,
          currentTrack: nextTrack,
          roundStartedAt: Date.now(),
          scores: nextScores,
        },
      };
      this.postReply({
        communityId,
        channelId,
        instanceName: "Ludra Música",
        instanceIndex: 0,
        title: `${userName} acertou "${game.currentTrack.title}" (+${points} pts)!`,
        body: `Rodada ${game.round + 1}/${game.totalRounds} iniciada · Gênero: ${nextTrack.genre ?? "CC0"}. Digite o nome da faixa no chat!`,
      });
    }
    return true;
  }

  private pickRandomCc0Track(genre: string, excludeId?: string): TrackRef {
    const pool = CC0_TWENTY_TRACKS.filter(
      (t) => (!genre || (t.genre?.toLowerCase().includes(genre.toLowerCase()) ?? false)) && t.id !== excludeId,
    );
    const chosen = (pool.length > 0 ? pool : CC0_TWENTY_TRACKS)[
      Math.floor(Math.random() * (pool.length || CC0_TWENTY_TRACKS.length))
    ];
    return {
      ...chosen,
      queueItemId: createId("qtr"),
      requestedById: "game",
      requestedByName: "Adivinhe a música",
      addedAt: Date.now(),
    };
  }

  async executeCommand(input: {
    communityId: string;
    channelId: string;
    userId: string;
    rawText: string;
  }): Promise<{ handled: boolean; error?: string }> {
    const install = this.getInstall(input.communityId);
    if (!install) return { handled: false };

    const parsed = parseMusicCommandInput(input.rawText, install.settings.prefix);
    if (!parsed) return { handled: false };

    const def = MUSIC_COMMAND_CATALOG.find((c) => c.name === parsed.command);
    if (!def) return { handled: false };

    const isDj = this.isDjOrAdmin(input.communityId, input.userId);
    const canManage = communityStore.can(input.communityId, input.userId, "manageMusic");
    const canUse = communityStore.can(input.communityId, input.userId, "useMusic", { channelId: input.channelId });

    if (def.permission === "manageMusic" && !canManage) {
      this.postReply({
        communityId: input.communityId,
        channelId: input.channelId,
        instanceName: "Ludra Música",
        instanceIndex: 0,
        body: "Permissão necessária: Gerenciar Ludra Música (`manageMusic`).",
        ephemeral: true,
        targetUserId: input.userId,
      });
      return { handled: true };
    }
    if (def.permission === "useMusicControls" && !isDj) {
      this.postReply({
        communityId: input.communityId,
        channelId: input.channelId,
        instanceName: "Ludra Música",
        instanceIndex: 0,
        body: "Este comando exige o cargo DJ ou a permissão Controlar música (`useMusicControls`).",
        ephemeral: true,
        targetUserId: input.userId,
      });
      return { handled: true };
    }
    if (!canUse && !isDj) {
      this.postReply({
        communityId: input.communityId,
        channelId: input.channelId,
        instanceName: "Ludra Música",
        instanceIndex: 0,
        body: "Você não tem a permissão Usar comandos do Ludra Música (`useMusic`) neste canal.",
        ephemeral: true,
        targetUserId: input.userId,
      });
      return { handled: true };
    }

    const actorName = input.userId;
    const voiceState = communityVoiceStore.getUserVoiceChannel(input.communityId, input.userId);
    const activeSession = this.getActiveSessionForCommunity(input.communityId, input.userId);

    if (["tocar", "inserir", "tocarsair"].includes(parsed.command)) {
      if (!voiceState) {
        this.postNeedVoiceReply(input.communityId, input.channelId, input.userId, input.rawText);
        return { handled: true };
      }

      if (
        parsed.command === "tocar" &&
        !parsed.rawArgText &&
        !parsed.flags.selecionar &&
        activeSession?.pausedAtMs !== null &&
        activeSession
      ) {
        this.resumeSession(activeSession.id);
        this.postReply({
          communityId: input.communityId,
          channelId: input.channelId,
          instanceName: "Ludra Música",
          instanceIndex: 0,
          body: `Reprodução retomada por ${actorName}.`,
        });
        return { handled: true };
      }

      const permCheck = this.checkBotChannelPermissions(input.communityId, voiceState.channelId);
      if (!permCheck.ok) {
        this.postReply({
          communityId: input.communityId,
          channelId: input.channelId,
          instanceName: "Ludra Música",
          instanceIndex: 0,
          body: permCheck.error,
          ephemeral: true,
          targetUserId: input.userId,
        });
        return { handled: true };
      }

      if (parsed.flags.selecionar && !/^https?:\/\//i.test(parsed.rawArgText)) {
        const matches = searchTestCatalog(parsed.rawArgText);
        const expiresAt = Date.now() + 30_000;
        this.postReply({
          communityId: input.communityId,
          channelId: input.channelId,
          instanceName: "Ludra Música",
          instanceIndex: 0,
          title: `Resultados para "${parsed.rawArgText || "CC0"}" (expira em 30 s)`,
          body: "Escolha uma faixa abaixo para adicionar à fila:",
          selectableTracks: matches.map((m, idx) => ({
            index: idx + 1,
            label: `${idx + 1}. ${m.title} (${m.genre})`,
            rawQuery: m.id,
            expiresAt,
          })),
        });
        return { handled: true };
      }

      const routed = await routeMusicSource(parsed.rawArgText, install.settings.enabledProviders);
      if (!routed.ok) {
        this.postReply({
          communityId: input.communityId,
          channelId: input.channelId,
          instanceName: "Ludra Música",
          instanceIndex: 0,
          title:
            routed.kind === "rejected"
              ? "Apenas músicas são aceitas"
              : routed.kind === "error"
                ? `Erro ao carregar do ${routed.serviceLabel || "serviço"}`
                : `${routed.serviceLabel || "Serviço"} indisponível`,
          body: routed.error,
          contentRejected:
            routed.kind === "rejected"
              ? { kind: routed.rejectKind ?? "unsupported", serviceLabel: routed.serviceLabel ?? "link" }
              : undefined,
          serviceUnavailable:
            routed.kind === "unavailable" && routed.serviceLabel ? { serviceLabel: routed.serviceLabel } : undefined,
          loadError:
            routed.kind === "error"
              ? { serviceLabel: routed.serviceLabel || "serviço", retryCommand: input.rawText }
              : undefined,
        });
        return { handled: true };
      }

      if (routed.mode === "together" && !this.hasConsentedService(routed.providerId)) {
        this.requestServiceConsent(routed.providerId, routed.providerLabel);
      }

      await this.enqueueResolvedCallTrack({
        communityId: input.communityId,
        textChannelId: input.channelId,
        voiceChannelId: voiceState.channelId,
        userId: input.userId,
        meta: routed.meta,
        mode: routed.mode,
        flags: parsed.flags,
        command: parsed.command,
        targetInstanceIndex: parsed.targetInstanceIndex,
      });
      return { handled: true };
    }

    switch (parsed.command) {
      case "entrar": {
        if (!voiceState) {
          this.postNeedVoiceReply(input.communityId, input.channelId, input.userId, input.rawText);
          return { handled: true };
        }
        const permCheck = this.checkBotChannelPermissions(input.communityId, voiceState.channelId);
        if (!permCheck.ok) {
          this.postReply({
            communityId: input.communityId,
            channelId: input.channelId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: permCheck.error,
            ephemeral: true,
            targetUserId: input.userId,
          });
          return { handled: true };
        }

        if (parsed.rawArgText) {
          const routed = await routeMusicSource(parsed.rawArgText, install.settings.enabledProviders);
          if (!routed.ok) {
            this.postReply({
              communityId: input.communityId,
              channelId: input.channelId,
              instanceName: "Ludra Música",
              instanceIndex: 0,
              title:
                routed.kind === "rejected"
                  ? "Apenas músicas são aceitas"
                  : routed.kind === "error"
                    ? `Erro ao carregar do ${routed.serviceLabel || "serviço"}`
                    : `${routed.serviceLabel || "Serviço"} indisponível`,
              body: routed.error,
              contentRejected:
                routed.kind === "rejected"
                  ? { kind: routed.rejectKind ?? "unsupported", serviceLabel: routed.serviceLabel ?? "link" }
                  : undefined,
              serviceUnavailable:
                routed.kind === "unavailable" && routed.serviceLabel
                  ? { serviceLabel: routed.serviceLabel }
                  : undefined,
              loadError:
                routed.kind === "error"
                  ? { serviceLabel: routed.serviceLabel || "serviço", retryCommand: input.rawText }
                  : undefined,
            });
            return { handled: true };
          }
          if (routed.mode === "together" && !this.hasConsentedService(routed.providerId)) {
            this.requestServiceConsent(routed.providerId, routed.providerLabel);
          }
          await this.enqueueResolvedCallTrack({
            communityId: input.communityId,
            textChannelId: input.channelId,
            voiceChannelId: voiceState.channelId,
            userId: input.userId,
            meta: routed.meta,
            mode: routed.mode,
            flags: parsed.flags,
            command: "tocar",
            targetInstanceIndex: parsed.targetInstanceIndex,
          });
          return { handled: true };
        }

        const existingInVoice = this.getSessionForChannel(input.communityId, voiceState.channelId);
        if (existingInVoice && existingInVoice.queue.length > 0) {
          const inst = install.instances.find((i) => i.id === existingInVoice.botInstanceId) ?? install.instances[0];
          const voiceChName =
            communityStore.channels.find((c) => c.id === voiceState.channelId)?.name ?? "canal de voz";
          await communityVoiceStore.joinBot(input.communityId, voiceState.channelId, inst.id, {
            instanceIndex: inst.index,
            botName: inst.name,
            playing: true,
            paused: false,
          });
          this.claimTabLeadership();
          this.unlockListening();
          this.saveSession({
            ...existingInVoice,
            status: "tocando",
            pausedAtMs: null,
            startedAtServerMs:
              existingInVoice.pausedAtMs !== null
                ? Date.now() - existingInVoice.pausedAtMs
                : existingInVoice.startedAtServerMs,
          });
          this.postReply({
            communityId: input.communityId,
            channelId: input.channelId,
            instanceName: inst.name,
            instanceIndex: inst.index,
            body: `Entrei em ${voiceChName} tocando "${existingInVoice.queue[existingInVoice.currentIndex]?.title ?? "a fila"}".`,
          });
          return { handled: true };
        }

        const starterMeta = CC0_TWENTY_TRACKS[0];
        if (starterMeta) {
          await this.enqueueResolvedCallTrack({
            communityId: input.communityId,
            textChannelId: input.channelId,
            voiceChannelId: voiceState.channelId,
            userId: input.userId,
            meta: starterMeta,
            mode: "room",
            command: "tocar",
            targetInstanceIndex: parsed.targetInstanceIndex,
          });
          return { handled: true };
        }
        return { handled: true };
      }
      case "chamar": {
        if (!voiceState) {
          this.postNeedVoiceReply(input.communityId, input.channelId, input.userId, input.rawText);
          return { handled: true };
        }
        const commSessions = this.getSessionsForCommunity(input.communityId);
        const targetSession =
          commSessions.find((s) => s.ownerId === input.userId) ?? (isDj ? commSessions[0] : undefined);
        if (!targetSession) {
          this.postReply({
            communityId: input.communityId,
            channelId: input.channelId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: "Nenhuma sessão ativa sua para chamar. Use /entrar ou /tocar.",
            ephemeral: true,
            targetUserId: input.userId,
          });
          return { handled: true };
        }
        if (targetSession.ownerId !== input.userId && !isDj) {
          this.postReply({
            communityId: input.communityId,
            channelId: input.channelId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: "Apenas o dono da sessão ou quem tem Controlar música pode chamar o bot para outro canal.",
            ephemeral: true,
            targetUserId: input.userId,
          });
          return { handled: true };
        }
        const permCheck = this.checkBotChannelPermissions(input.communityId, voiceState.channelId);
        if (!permCheck.ok) {
          this.postReply({
            communityId: input.communityId,
            channelId: input.channelId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: permCheck.error,
            ephemeral: true,
            targetUserId: input.userId,
          });
          return { handled: true };
        }
        const slotCheck = this.checkBotSlotLimit(input.communityId, voiceState.channelId, input.userId);
        if (!slotCheck.ok) {
          this.postReply({
            communityId: input.communityId,
            channelId: input.channelId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: slotCheck.error,
            ephemeral: true,
            targetUserId: input.userId,
          });
          return { handled: true };
        }
        const inst = install.instances.find((i) => i.id === targetSession.botInstanceId);
        const voiceChName = communityStore.channels.find((c) => c.id === voiceState.channelId)?.name ?? "canal de voz";
        await communityVoiceStore.moveBot(input.communityId, targetSession.botInstanceId, voiceState.channelId);
        this.saveSession({
          ...targetSession,
          voiceChannelId: voiceState.channelId,
          textChannelId: input.channelId,
        });
        this.unlockListening();
        this.postReply({
          communityId: input.communityId,
          channelId: input.channelId,
          instanceName: inst?.name ?? "Ludra Música",
          instanceIndex: inst?.index ?? 0,
          body: `Entrei em ${voiceChName}. A reprodução continua da mesma posição.`,
        });
        return { handled: true };
      }
      case "pausar":
        if (!activeSession) {
          this.postReply({
            communityId: input.communityId,
            channelId: input.channelId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: "Nenhuma sessão ativa na sua call no momento.",
            ephemeral: true,
            targetUserId: input.userId,
          });
        } else if (!this.pauseSession(activeSession.id)) {
          this.postReply({
            communityId: input.communityId,
            channelId: input.channelId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: "A reprodução já está pausada. Use /continuar para retomar.",
            ephemeral: true,
            targetUserId: input.userId,
          });
        } else {
          this.postReply({
            communityId: input.communityId,
            channelId: input.channelId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: `Reprodução pausada por ${actorName}.`,
          });
        }
        return { handled: true };
      case "continuar":
        if (!activeSession) {
          this.postReply({
            communityId: input.communityId,
            channelId: input.channelId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: "Nenhuma sessão ativa na sua call no momento.",
            ephemeral: true,
            targetUserId: input.userId,
          });
        } else if (!this.resumeSession(activeSession.id)) {
          this.postReply({
            communityId: input.communityId,
            channelId: input.channelId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: "A reprodução já está tocando.",
            ephemeral: true,
            targetUserId: input.userId,
          });
        } else {
          this.postReply({
            communityId: input.communityId,
            channelId: input.channelId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: `Reprodução retomada por ${actorName}.`,
          });
        }
        return { handled: true };
      case "pular":
      case "votar-pular":
        if (!activeSession) {
          this.postReply({
            communityId: input.communityId,
            channelId: input.channelId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: "Nenhuma música tocando na sua call para pular.",
            ephemeral: true,
            targetUserId: input.userId,
          });
        } else if (isDj && parsed.command === "pular") {
          const skippedTitle = activeSession.queue[activeSession.currentIndex]?.title ?? "faixa atual";
          this.skipSession(activeSession.id);
          this.postReply({
            communityId: input.communityId,
            channelId: input.channelId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: `${actorName} pulou "${skippedTitle}".`,
          });
        } else {
          const v = this.voteSkipSession(activeSession.id, input.userId);
          this.postReply({
            communityId: input.communityId,
            channelId: input.channelId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: v.skipped ? "Maioria votou para pular!" : `Voto registrado (${v.votes}/${v.needed}).`,
          });
        }
        return { handled: true };
      case "voltar":
        if (!activeSession) {
          this.postReply({
            communityId: input.communityId,
            channelId: input.channelId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: "Nenhuma sessão ativa na sua call.",
            ephemeral: true,
            targetUserId: input.userId,
          });
        } else {
          this.previousSession(activeSession.id);
          this.postReply({
            communityId: input.communityId,
            channelId: input.channelId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: `${actorName} voltou para a faixa anterior.`,
          });
        }
        return { handled: true };
      case "parar":
        if (!activeSession) {
          this.postReply({
            communityId: input.communityId,
            channelId: input.channelId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: "Nenhuma sessão ativa para parar.",
            ephemeral: true,
            targetUserId: input.userId,
          });
        } else {
          this.saveSession({
            ...activeSession,
            queue: [],
            currentIndex: 0,
            status: "idle",
            pausedAtMs: null,
            skipVotes: [],
          });
          this.postReply({
            communityId: input.communityId,
            channelId: input.channelId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: `Fila parada por ${actorName}.`,
          });
        }
        return { handled: true };
      case "sair":
        if (activeSession) {
          this.endSession(activeSession.id);
        } else {
          this.postReply({
            communityId: input.communityId,
            channelId: input.channelId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: "O Ludra Música não está conectado na sua call.",
            ephemeral: true,
            targetUserId: input.userId,
          });
        }
        return { handled: true };
      case "reiniciar":
        if (activeSession) {
          this.seekSession(activeSession.id, 0);
          this.postReply({
            communityId: input.communityId,
            channelId: input.channelId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: "Faixa reiniciada do início.",
          });
        } else {
          this.postReply({
            communityId: input.communityId,
            channelId: input.channelId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: "Nenhuma sessão ativa na sua call.",
            ephemeral: true,
            targetUserId: input.userId,
          });
        }
        return { handled: true };
      case "ir": {
        const ms = parseTimeToMs(parsed.args[0] ?? "");
        if (activeSession && ms !== null) {
          this.seekSession(activeSession.id, ms);
          this.postReply({
            communityId: input.communityId,
            channelId: input.channelId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: `Posição ajustada para ${formatDurationShort(ms)}.`,
          });
        } else {
          this.postReply({
            communityId: input.communityId,
            channelId: input.channelId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: activeSession ? "Informe um tempo válido (ex.: /ir 1:30)." : "Nenhuma sessão ativa na sua call.",
            ephemeral: true,
            targetUserId: input.userId,
          });
        }
        return { handled: true };
      }
      case "avancar": {
        const sec = Number.parseInt(parsed.args[0] ?? "15", 10) || 15;
        if (activeSession) {
          this.seekSession(activeSession.id, getSessionExpectedMs(activeSession) + sec * 1000);
          this.postReply({
            communityId: input.communityId,
            channelId: input.channelId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: `Avançado ${sec} s.`,
            ephemeral: true,
            targetUserId: input.userId,
          });
        }
        return { handled: true };
      }
      case "retroceder": {
        const sec = Number.parseInt(parsed.args[0] ?? "15", 10) || 15;
        if (activeSession) {
          this.seekSession(activeSession.id, Math.max(0, getSessionExpectedMs(activeSession) - sec * 1000));
          this.postReply({
            communityId: input.communityId,
            channelId: input.channelId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: `Retrocedido ${sec} s.`,
            ephemeral: true,
            targetUserId: input.userId,
          });
        }
        return { handled: true };
      }
      case "agora": {
        const cur = activeSession?.queue[activeSession.currentIndex];
        this.postReply({
          communityId: input.communityId,
          channelId: input.channelId,
          instanceName: "Ludra Música",
          instanceIndex: 0,
          body: cur
            ? `Tocando agora: ${cur.title} — ${cur.artist} (${cur.providerLabel}).`
            : "Nenhuma sessão ativa no momento.",
        });
        return { handled: true };
      }
      case "fila":
        this.musicPopoverOpen = true;
        this.postReply({
          communityId: input.communityId,
          channelId: input.channelId,
          instanceName: "Ludra Música",
          instanceIndex: 0,
          body: activeSession
            ? `Fila aberta (${activeSession.queue.length} ${activeSession.queue.length === 1 ? "faixa" : "faixas"}).`
            : "Nenhuma música na fila no momento.",
          ephemeral: true,
          targetUserId: input.userId,
        });
        return { handled: true };
      case "remover": {
        const pos = Number.parseInt(parsed.args[0] ?? "0", 10) - 1;
        if (activeSession && pos >= 0 && pos < activeSession.queue.length) {
          const removedTitle = activeSession.queue[pos]?.title ?? `#${pos + 1}`;
          this.removeQueueItem(activeSession.id, pos);
          this.postReply({
            communityId: input.communityId,
            channelId: input.channelId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: `"${removedTitle}" removida da fila.`,
          });
        } else {
          this.postReply({
            communityId: input.communityId,
            channelId: input.channelId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: "Posição inválida na fila.",
            ephemeral: true,
            targetUserId: input.userId,
          });
        }
        return { handled: true };
      }
      case "mover": {
        const from = Number.parseInt(parsed.args[0] ?? "0", 10) - 1;
        const to = Number.parseInt(parsed.args[1] ?? "0", 10) - 1;
        if (activeSession) {
          this.moveQueueItem(activeSession.id, from, to);
          this.postReply({
            communityId: input.communityId,
            channelId: input.channelId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: `Faixa movida de #${from + 1} para #${to + 1}.`,
          });
        }
        return { handled: true };
      }
      case "limpar":
        if (activeSession && activeSession.queue.length > 1) {
          const cur = activeSession.queue[activeSession.currentIndex];
          this.saveSession({
            ...activeSession,
            undoStack: [...activeSession.undoStack.slice(-5), [...activeSession.queue]],
            queue: cur ? [cur] : [],
            currentIndex: 0,
          });
          this.postReply({
            communityId: input.communityId,
            channelId: input.channelId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: "Próximas faixas da fila foram limpas.",
          });
        } else {
          this.postReply({
            communityId: input.communityId,
            channelId: input.channelId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: "Não há faixas pendentes para limpar.",
            ephemeral: true,
            targetUserId: input.userId,
          });
        }
        return { handled: true };
      case "embaralhar":
        if (activeSession) {
          const nextShuffle = !activeSession.shuffle;
          this.toggleShuffleSession(activeSession.id);
          this.postReply({
            communityId: input.communityId,
            channelId: input.channelId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: nextShuffle ? "Modo embaralhar ativado." : "Modo embaralhar desativado.",
          });
        }
        return { handled: true };
      case "inverter":
        if (activeSession && activeSession.queue.length > 2) {
          const tail = activeSession.queue.slice(activeSession.currentIndex + 1).reverse();
          this.saveSession({
            ...activeSession,
            undoStack: [...activeSession.undoStack.slice(-5), [...activeSession.queue]],
            queue: [...activeSession.queue.slice(0, activeSession.currentIndex + 1), ...tail],
          });
          this.postReply({
            communityId: input.communityId,
            channelId: input.channelId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: "Ordem das próximas faixas invertida.",
          });
        }
        return { handled: true };
      case "repetir": {
        if (activeSession) {
          const arg = (parsed.args[0] ?? "").toLowerCase();
          const mode: MusicRepeatMode =
            arg === "faixa" || arg === "track"
              ? "faixa"
              : arg === "fila" || arg === "queue"
                ? "fila"
                : arg === "nada" || arg === "none" || arg === "off"
                  ? "nada"
                  : activeSession.repeat === "nada"
                    ? "faixa"
                    : activeSession.repeat === "faixa"
                      ? "fila"
                      : "nada";
          this.setRepeatSession(activeSession.id, mode);
          this.postReply({
            communityId: input.communityId,
            channelId: input.channelId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: `Repetição ajustada para: ${mode}.`,
          });
        }
        return { handled: true };
      }
      case "remover-duplicadas":
        if (activeSession) {
          const seen = new Set<string>();
          const deduped = activeSession.queue.filter((t) => {
            const k = `${t.provider}:${t.id}`;
            if (seen.has(k)) return false;
            seen.add(k);
            return true;
          });
          const removed = activeSession.queue.length - deduped.length;
          this.saveSession({ ...activeSession, queue: deduped });
          this.postReply({
            communityId: input.communityId,
            channelId: input.channelId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: removed > 0 ? `${removed} duplicada(s) removida(s) da fila.` : "Nenhuma faixa duplicada na fila.",
          });
        }
        return { handled: true };
      case "pular-para": {
        const pos = Number.parseInt(parsed.args[0] ?? "1", 10) - 1;
        if (activeSession) {
          this.jumpToQueueItem(activeSession.id, pos);
          this.postReply({
            communityId: input.communityId,
            channelId: input.channelId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: `Pulando para a posição #${pos + 1}.`,
          });
        }
        return { handled: true };
      }
      case "desfazer":
        if (activeSession && activeSession.undoStack.length > 0) {
          const prevQueue = activeSession.undoStack[activeSession.undoStack.length - 1];
          this.saveSession({
            ...activeSession,
            queue: prevQueue,
            undoStack: activeSession.undoStack.slice(0, -1),
            currentIndex: Math.min(activeSession.currentIndex, Math.max(0, prevQueue.length - 1)),
          });
          this.postReply({
            communityId: input.communityId,
            channelId: input.channelId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: "Última alteração na fila desfeita.",
          });
        } else {
          this.postReply({
            communityId: input.communityId,
            channelId: input.channelId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: "Nada para desfazer na fila.",
            ephemeral: true,
            targetUserId: input.userId,
          });
        }
        return { handled: true };
      case "autoplay": {
        const on = (parsed.args[0] ?? "ligar").toLowerCase() !== "desligar";
        if (activeSession) this.saveSession({ ...activeSession, autoplay: on });
        this.postReply({
          communityId: input.communityId,
          channelId: input.channelId,
          instanceName: "Ludra Música",
          instanceIndex: 0,
          body: on ? "Autoplay ligado (usará seus favoritos ao fim da fila)." : "Autoplay desligado.",
          ephemeral: true,
          targetUserId: input.userId,
        });
        return { handled: true };
      }
      case "favoritar": {
        const cur = activeSession?.queue[activeSession.currentIndex];
        if (!cur) return { handled: true };
        const prev = this.favoritesByUser[input.userId] ?? [];
        const { queueItemId: _q, requestedById: _r, requestedByName: _n, addedAt: _a, ...ref } = cur;
        if (!prev.some((t) => t.provider === ref.provider && t.id === ref.id)) {
          this.favoritesByUser = { ...this.favoritesByUser, [input.userId]: [ref, ...prev].slice(0, 200) };
          writeJson(STORAGE_FAVORITES, this.favoritesByUser);
        }
        this.postReply({
          communityId: input.communityId,
          channelId: input.channelId,
          instanceName: "Ludra Música",
          instanceIndex: 0,
          body: `"${cur.title}" salva nos seus favoritos.`,
          ephemeral: true,
          targetUserId: input.userId,
        });
        return { handled: true };
      }
      case "favoritos": {
        const list = this.favoritesByUser[input.userId] ?? [];
        this.postReply({
          communityId: input.communityId,
          channelId: input.channelId,
          instanceName: "Ludra Música",
          instanceIndex: 0,
          title: `Seus favoritos (${list.length})`,
          body:
            list.length === 0
              ? "Nenhum favorito salvo. Use /favoritar enquanto uma faixa toca."
              : list
                  .slice(0, 10)
                  .map((t, i) => `${i + 1}. ${t.title} (${t.providerLabel})`)
                  .join("\n"),
          ephemeral: true,
          targetUserId: input.userId,
        });
        return { handled: true };
      }
      case "colecao": {
        const sub = (parsed.args[0] ?? "listar").toLowerCase();
        const argName = parsed.args.slice(1).join(" ").trim();
        const mine = this.collections.filter((c) => c.ownerId === input.userId);
        if (sub === "criar" && argName) {
          if (mine.length >= MAX_COLLECTIONS_PER_USER) {
            this.postReply({
              communityId: input.communityId,
              channelId: input.channelId,
              instanceName: "Ludra Música",
              instanceIndex: 0,
              body: `Limite de ${MAX_COLLECTIONS_PER_USER} coleções atingido.`,
              ephemeral: true,
              targetUserId: input.userId,
            });
            return { handled: true };
          }
          const col: MusicCollection = {
            id: createId("col"),
            ownerId: input.userId,
            name: argName.slice(0, 40),
            tracks: [],
            shareCode: `LM-${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
            createdAt: Date.now(),
          };
          this.collections = [...this.collections, col];
          writeJson(STORAGE_COLLECTIONS, this.collections);
          this.postReply({
            communityId: input.communityId,
            channelId: input.channelId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: `Coleção "${col.name}" criada. Código para compartilhar: ${col.shareCode}`,
            ephemeral: true,
            targetUserId: input.userId,
          });
        } else if (sub === "adicionar" && argName && activeSession?.queue[activeSession.currentIndex]) {
          const col = mine.find((c) => c.name.toLowerCase() === argName.toLowerCase());
          const cur = activeSession.queue[activeSession.currentIndex];
          if (col && col.tracks.length < MAX_TRACKS_PER_COLLECTION) {
            const { queueItemId: _q, requestedById: _r, requestedByName: _n, addedAt: _a, ...ref } = cur;
            this.collections = this.collections.map((c) =>
              c.id === col.id ? { ...c, tracks: [...c.tracks, ref] } : c,
            );
            writeJson(STORAGE_COLLECTIONS, this.collections);
            this.postReply({
              communityId: input.communityId,
              channelId: input.channelId,
              instanceName: "Ludra Música",
              instanceIndex: 0,
              body: `"${cur.title}" adicionada à coleção "${col.name}".`,
              ephemeral: true,
              targetUserId: input.userId,
            });
          }
        } else if (sub === "importar" && argName) {
          const src = this.collections.find((c) => c.shareCode.toUpperCase() === argName.toUpperCase());
          if (src) {
            const copy: MusicCollection = {
              ...src,
              id: createId("col"),
              ownerId: input.userId,
              shareCode: `LM-${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
              createdAt: Date.now(),
            };
            this.collections = [...this.collections, copy];
            writeJson(STORAGE_COLLECTIONS, this.collections);
            this.postReply({
              communityId: input.communityId,
              channelId: input.channelId,
              instanceName: "Ludra Música",
              instanceIndex: 0,
              body: `Coleção "${copy.name}" importada (${copy.tracks.length} faixas).`,
              ephemeral: true,
              targetUserId: input.userId,
            });
          }
        } else {
          this.postReply({
            communityId: input.communityId,
            channelId: input.channelId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            title: `Suas coleções (${mine.length})`,
            body:
              mine.length === 0
                ? "Nenhuma coleção criada. Use /colecao criar MinhaPlaylist."
                : mine.map((c) => `• ${c.name} (${c.tracks.length} faixas) · Código: ${c.shareCode}`).join("\n"),
            ephemeral: true,
            targetUserId: input.userId,
          });
        }
        return { handled: true };
      }
      case "adivinhar": {
        if ((parsed.args[0] ?? "").toLowerCase() === "parar") {
          const cur = this.guessGames[input.channelId];
          if (cur) this.guessGames = { ...this.guessGames, [input.channelId]: { ...cur, active: false } };
          this.postReply({
            communityId: input.communityId,
            channelId: input.channelId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: "Jogo Adivinhe a música encerrado.",
          });
          return { handled: true };
        }
        const totalRounds = Math.max(1, Math.min(10, Number.parseInt(parsed.args[0] ?? "5", 10) || 5));
        const secondsPerRound = Math.max(10, Math.min(60, Number.parseInt(parsed.args[1] ?? "25", 10) || 25));
        const genreFilter = parsed.args[2] ?? "";
        const track = this.pickRandomCc0Track(genreFilter);
        this.guessGames = {
          ...this.guessGames,
          [input.channelId]: {
            communityId: input.communityId,
            channelId: input.channelId,
            active: true,
            round: 1,
            totalRounds,
            secondsPerRound,
            genreFilter,
            currentTrack: track,
            roundStartedAt: Date.now(),
            scores: {},
          },
        };
        this.postReply({
          communityId: input.communityId,
          channelId: input.channelId,
          instanceName: "Ludra Música",
          instanceIndex: 0,
          title: `Adivinhe a música · Rodada 1/${totalRounds}`,
          body: `Fonte CC0 (${track.genre ?? "Geral"}). Digite o nome da faixa no chat — pontos pela velocidade!`,
        });
        return { handled: true };
      }
      case "ranking-jogos": {
        const commRank = Object.values(this.gameRankingByCommunity[input.communityId] ?? {}).sort(
          (a, b) => b.total - a.total,
        );
        this.postReply({
          communityId: input.communityId,
          channelId: input.channelId,
          instanceName: "Ludra Música",
          instanceIndex: 0,
          title: "Ranking · Adivinhe a música",
          body:
            commRank.length === 0
              ? "Nenhuma partida registrada ainda. Use /adivinhar para começar!"
              : commRank
                  .slice(0, 10)
                  .map((r, i) => `${i + 1}. ${r.name} — ${r.weekly} pts (semana) · ${r.total} pts (geral)`)
                  .join("\n"),
        });
        return { handled: true };
      }
      case "volume": {
        const v = Math.max(0, Math.min(100, Number.parseInt(parsed.args[0] ?? "45", 10) || 45));
        this.setLocalVolume(v);
        this.postReply({
          communityId: input.communityId,
          channelId: input.channelId,
          instanceName: "Ludra Música",
          instanceIndex: 0,
          body: `Seu volume local ajustado para ${v}%.`,
          ephemeral: true,
          targetUserId: input.userId,
        });
        return { handled: true };
      }
      case "preferidas": {
        const nums = parsed.args
          .map((a) => Number.parseInt(a, 10))
          .filter((n) => Number.isFinite(n) && n >= 0 && n < MAX_MUSIC_BOTS_PER_COMMUNITY);
        this.userPreferredByUser = { ...this.userPreferredByUser, [input.userId]: nums };
        writeJson(STORAGE_PREF_USER, this.userPreferredByUser);
        this.postReply({
          communityId: input.communityId,
          channelId: input.channelId,
          instanceName: "Ludra Música",
          instanceIndex: 0,
          body: `Ordem de instâncias preferidas salva: ${nums.join(", ") || "padrão"}.`,
          ephemeral: true,
          targetUserId: input.userId,
        });
        return { handled: true };
      }
      case "prefixo": {
        const nextPrefix = parsed.args[0]?.trim().slice(0, 5);
        if (nextPrefix) {
          this.updateSettings(input.communityId, input.userId, { prefix: nextPrefix });
          this.postReply({
            communityId: input.communityId,
            channelId: input.channelId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: `Prefixo alterado para "${nextPrefix}".`,
          });
        }
        return { handled: true };
      }
      case "instancias": {
        const active = this.getSessionsForCommunity(input.communityId);
        const lines = install.instances.map((i) => {
          const ses = active.find((s) => s.botInstanceId === i.id);
          if (!ses) return `• ${i.name} — LIVRE`;
          const chName = communityStore.channels.find((c) => c.id === ses.voiceChannelId)?.name ?? "Voz";
          return `• ${i.name} — EM USO em #${chName}`;
        });
        this.postReply({
          communityId: input.communityId,
          channelId: input.channelId,
          instanceName: "Ludra Música",
          instanceIndex: 0,
          title: `Instâncias (${install.instances.length}/${MAX_MUSIC_BOTS_PER_COMMUNITY})`,
          body: lines.join("\n"),
        });
        return { handled: true };
      }
      case "painel":
        this.productPageOpen = true;
        return { handled: true };
      case "status":
        this.postReply({
          communityId: input.communityId,
          channelId: input.channelId,
          instanceName: "Ludra Música",
          instanceIndex: 0,
          title: "Status · Ludra Música",
          body: `OPERACIONAL · ${Object.keys(this.sessions).length} sessão(ões) ativa(s) · ${ALL_MUSIC_PROVIDERS.length} provedores verificados · latência local 38 ms.`,
        });
        return { handled: true };
      case "ajuda":
      case "faq": {
        const q = parsed.rawArgText.toLowerCase();
        const matches = MUSIC_COMMAND_CATALOG.filter(
          (c) =>
            !q || c.name.includes(q) || c.category.toLowerCase().includes(q) || c.description.toLowerCase().includes(q),
        ).slice(0, 8);
        this.postReply({
          communityId: input.communityId,
          channelId: input.channelId,
          instanceName: "Ludra Música",
          instanceIndex: 0,
          title: `Ajuda · Ludra Música (prefixo ${install.settings.prefix} ou /)`,
          body: matches.map((c) => `${c.usage} — ${c.description}`).join("\n"),
          ephemeral: true,
          targetUserId: input.userId,
        });
        return { handled: true };
      }
      default:
        return { handled: true };
    }
  }

  async enqueueResolvedCallTrack(input: {
    communityId: string;
    textChannelId: string;
    voiceChannelId?: string;
    userId: string;
    meta: ResolvedMusicMeta;
    mode?: "room" | "together";
    flags?: { agora?: boolean; inserir?: boolean; embaralhar?: boolean; inverter?: boolean };
    command?: string;
    targetInstanceIndex?: number | null;
    forceDuplicate?: boolean;
  }) {
    const install = this.getInstall(input.communityId);
    if (!install) return;

    const voiceId =
      input.voiceChannelId ?? communityVoiceStore.getUserVoiceChannel(input.communityId, input.userId)?.channelId;
    if (!voiceId) {
      this.postNeedVoiceReply(input.communityId, input.textChannelId, input.userId, `/tocar ${input.meta.id}`);
      return;
    }

    const permCheck = this.checkBotChannelPermissions(input.communityId, voiceId);
    if (!permCheck.ok) {
      this.postReply({
        communityId: input.communityId,
        channelId: input.textChannelId,
        instanceName: "Ludra Música",
        instanceIndex: 0,
        body: permCheck.error,
        ephemeral: true,
        targetUserId: input.userId,
      });
      return;
    }

    const existingInVoice = this.getSessionForChannel(input.communityId, voiceId);
    if (!existingInVoice) {
      const slotCheck = this.checkBotSlotLimit(input.communityId, voiceId, input.userId);
      if (!slotCheck.ok) {
        this.postReply({
          communityId: input.communityId,
          channelId: input.textChannelId,
          instanceName: "Ludra Música",
          instanceIndex: 0,
          body: slotCheck.error,
          ephemeral: true,
          targetUserId: input.userId,
        });
        return;
      }
    }

    const alloc = this.resolveOrAllocateSession(
      input.communityId,
      voiceId,
      input.textChannelId,
      input.userId,
      input.targetInstanceIndex ?? null,
    );
    if (!alloc.ok) {
      this.postReply({
        communityId: input.communityId,
        channelId: input.textChannelId,
        instanceName: "Ludra Música",
        instanceIndex: 0,
        body: alloc.error,
        ephemeral: true,
        targetUserId: input.userId,
      });
      return;
    }

    const { session, instance } = alloc;
    if (session.queue.length >= install.settings.maxQueueSize) {
      this.postReply({
        communityId: input.communityId,
        channelId: input.textChannelId,
        instanceName: instance.name,
        instanceIndex: instance.index,
        body: `Fila cheia (limite de ${install.settings.maxQueueSize} faixas).`,
        ephemeral: true,
        targetUserId: input.userId,
      });
      return;
    }

    const playbackMode = input.mode ?? (input.meta.embedUrl ? "together" : "room");
    const dupIdx = session.queue.findIndex(
      (t) =>
        (t.provider === input.meta.provider && t.id === input.meta.id) ||
        (Boolean(input.meta.canonicalUrl) && t.canonicalUrl === input.meta.canonicalUrl),
    );
    if (dupIdx >= 0 && !input.forceDuplicate) {
      const maxRepeats = install.settings.maxRepeatsPerUser ?? 2;
      const userSameCount = session.queue.filter(
        (t) => t.requestedById === input.userId && t.provider === input.meta.provider && t.id === input.meta.id,
      ).length;
      const canForceAdd = userSameCount < maxRepeats;
      this.postReply({
        communityId: input.communityId,
        channelId: input.textChannelId,
        instanceName: instance.name,
        instanceIndex: instance.index,
        title: `Já está na fila (posição ${dupIdx + 1})`,
        body: canForceAdd
          ? `"${input.meta.title}" já está na fila na posição #${dupIdx + 1}. Deseja adicionar mesmo assim?`
          : `"${input.meta.title}" já está na fila na posição #${dupIdx + 1} e você atingiu o limite de ${maxRepeats} repetições por pessoa.`,
        duplicatePrompt: {
          communityId: input.communityId,
          textChannelId: input.textChannelId,
          voiceChannelId: voiceId,
          position: dupIdx + 1,
          meta: input.meta,
          mode: playbackMode,
          flags: input.flags,
          command: input.command,
          targetInstanceIndex: input.targetInstanceIndex,
          canForceAdd,
        },
        ephemeral: true,
        targetUserId: input.userId,
      });
      return;
    }
    if (playbackMode === "room") {
      const workerRes = voiceBotWorker.startWorker(instance.id, { type: "community", id: voiceId });
      if (!workerRes.ok) {
        this.postReply({
          communityId: input.communityId,
          channelId: input.textChannelId,
          instanceName: instance.name,
          instanceIndex: instance.index,
          body: workerRes.error,
          ephemeral: true,
          targetUserId: input.userId,
        });
        return;
      }
    }

    const actorName = input.userId;
    const voiceChName = communityStore.channels.find((c) => c.id === voiceId)?.name ?? "canal de voz";
    const botAlreadyInCall = communityVoiceStore
      .getChannelParticipants(input.communityId, voiceId)
      .some((p) => p.isBot && p.userId === instance.id);

    if (!botAlreadyInCall) {
      await communityVoiceStore.joinBot(input.communityId, voiceId, instance.id, {
        instanceIndex: instance.index,
        botName: instance.name,
        playing: true,
        paused: false,
      });
      this.postReply({
        communityId: input.communityId,
        channelId: input.textChannelId,
        instanceName: instance.name,
        instanceIndex: instance.index,
        body: `${instance.name} entrou em ${voiceChName}.`,
      });
    }

    const track: TrackRef = {
      ...input.meta,
      queueItemId: createId("qtr"),
      requestedById: input.userId,
      requestedByName: actorName,
      addedAt: Date.now(),
    };

    if (playbackMode === "room") {
      const playRes = voiceBotWorker.playTrack(instance.id, track, 0);
      if (!playRes.ok) {
        this.postReply({
          communityId: input.communityId,
          channelId: input.textChannelId,
          instanceName: instance.name,
          instanceIndex: instance.index,
          body: playRes.error,
          ephemeral: true,
          targetUserId: input.userId,
        });
        return;
      }
    }

    const wasEmpty = session.queue.length === 0;
    const undoStack = [...session.undoStack.slice(-5), [...session.queue]];
    let nextQueue = [...session.queue];
    const nextIndex = session.currentIndex;
    let addedPos = nextQueue.length + 1;

    if (input.flags?.agora) {
      nextQueue.splice(session.currentIndex, 0, track);
      addedPos = session.currentIndex + 1;
    } else if (input.flags?.inserir || input.command === "inserir") {
      const insertAt = Math.min(nextQueue.length, session.currentIndex + 1);
      nextQueue.splice(insertAt, 0, track);
      addedPos = insertAt + 1;
    } else if (session.shuffle && !wasEmpty && nextQueue.length > nextIndex + 1) {
      const minPos = nextIndex + 1;
      const randPos = minPos + Math.floor(Math.random() * (nextQueue.length - minPos + 1));
      nextQueue.splice(randPos, 0, track);
      addedPos = randPos + 1;
    } else {
      nextQueue.push(track);
      addedPos = nextQueue.length;
    }

    if (input.flags?.inverter && nextQueue.length > 2) {
      const tail = nextQueue.slice(nextIndex + 1).reverse();
      nextQueue = [...nextQueue.slice(0, nextIndex + 1), ...tail];
    }

    const nextPreShuffle = session.preShuffleOrder ? [...session.preShuffleOrder, track.queueItemId] : undefined;

    this.claimTabLeadership();
    this.unlockListening();
    this.saveSession({
      ...session,
      mode: wasEmpty || input.flags?.agora ? playbackMode : session.mode,
      audioMode: "call",
      callRef: { type: "community", id: voiceId },
      status: "tocando",
      queue: nextQueue,
      undoStack,
      currentIndex: nextIndex,
      shuffle: input.flags?.embaralhar ? true : session.shuffle,
      preShuffleOrder: nextPreShuffle,
      leaveAfterCurrent: input.command === "tocarsair",
      startedAtServerMs: wasEmpty || input.flags?.agora ? Date.now() : session.startedAtServerMs,
      pausedAtMs: wasEmpty || input.flags?.agora ? null : session.pausedAtMs,
      playbackNonce: wasEmpty || input.flags?.agora ? (session.playbackNonce ?? 0) + 1 : session.playbackNonce,
      participants: session.participants.includes(input.userId)
        ? session.participants
        : [...session.participants, input.userId],
    });
    this.recordTrackStat(input.communityId, track);

    const modeBody =
      playbackMode === "together"
        ? `Ouvindo junto no ${track.providerLabel}: cada pessoa ouve com a própria conta.`
        : `Tocando na call ${voiceChName} · ${track.providerLabel}.`;

    const replyTrackRef = {
      id: track.id,
      title: track.title,
      provider: track.provider,
      providerLabel: track.providerLabel,
      coverUrl: track.coverUrl,
      canonicalUrl: track.canonicalUrl,
    };

    this.postReply({
      communityId: input.communityId,
      channelId: input.textChannelId,
      instanceName: instance.name,
      instanceIndex: instance.index,
      title: `Adicionado à fila · ${track.title}`,
      body: modeBody,
      trackRef: replyTrackRef,
      fields: [
        { name: "Artista", value: track.artist, inline: true },
        { name: "Duração", value: track.durationMs ? formatDurationShort(track.durationMs) : "Ao vivo", inline: true },
        { name: "Posição", value: `#${addedPos}`, inline: true },
        { name: "Pedido por", value: actorName, inline: true },
      ],
      footer: playbackMode === "together" ? `OUVINDO JUNTO · ${track.providerLabel}` : track.licenseNote,
    });

    if (wasEmpty || input.flags?.agora) {
      this.postReply({
        communityId: input.communityId,
        channelId: input.textChannelId,
        instanceName: instance.name,
        instanceIndex: instance.index,
        title: `Tocando agora · ${track.title}`,
        body: `${track.artist} · ${modeBody}`,
        trackRef: replyTrackRef,
        footer: playbackMode === "together" ? `OUVINDO JUNTO · ${track.providerLabel}` : track.licenseNote,
        nowPlayingSessionId: session.id,
      });
    }
  }

  async playAllowedRadio(communityId: string, textChannelId: string, userId: string, groupName?: string) {
    const station = CALL_ALLOWED_RADIOS[0];
    const meta = buildRadioMeta(station);
    if (groupName) {
      await this.enqueueGroupCallTrack(communityId, groupName, userId, meta);
    } else {
      await this.enqueueResolvedCallTrack({ communityId, textChannelId, userId, meta });
    }
  }

  getGroupInstall(groupId: string): GroupMusicInstall | null {
    return this.groupInstalls[groupId] ?? null;
  }

  isGroupBotInstalled(groupId: string): boolean {
    return Boolean(
      this.groupInstalls[groupId] || this.getGroupSession(groupId) || groupCallService.getBotInGroup(groupId),
    );
  }

  installInGroup(
    groupId: string,
    groupName: string,
    userId: string,
    silent = false,
    approvedPermissions: PermissionKey[] = [...MUSIC_INSTALL_PERMISSIONS],
  ): { ok: boolean; error?: string } {
    if (this.groupInstalls[groupId]) {
      return silent ? { ok: true } : { ok: false, error: "Ludra Música já está adicionado neste grupo." };
    }
    this.groupInstalls = {
      ...this.groupInstalls,
      [groupId]: {
        groupId,
        groupName,
        installedBy: userId,
        installedAt: Date.now(),
        approvedPermissions: [...approvedPermissions],
        prefix: "m!",
        emptyTimeoutMinutes: 3,
      },
    };
    writeJson(STORAGE_GROUP_INSTALLS, this.groupInstalls);
    if (!silent) {
      this.postReply({
        communityId: groupId,
        channelId: groupId,
        instanceName: "Ludra Música",
        instanceIndex: 0,
        title: "Ludra Música adicionado ao grupo",
        body: `Entre na chamada de "${groupName}" e use /tocar [link] (ou m!tocar) para ouvir música junto.`,
      });
      communityStore.notify("success", `Ludra Música adicionado ao grupo "${groupName}".`);
    }
    return { ok: true };
  }

  updateGroupSettings(groupId: string, patch: { prefix?: string; emptyTimeoutMinutes?: number }) {
    const cur = this.groupInstalls[groupId];
    if (!cur) return;
    const next: GroupMusicInstall = {
      ...cur,
      prefix: patch.prefix !== undefined ? patch.prefix.trim() || "m!" : cur.prefix,
      emptyTimeoutMinutes:
        patch.emptyTimeoutMinutes !== undefined
          ? Math.max(1, Math.min(30, Math.round(patch.emptyTimeoutMinutes) || 3))
          : cur.emptyTimeoutMinutes,
    };
    this.groupInstalls = { ...this.groupInstalls, [groupId]: next };
    writeJson(STORAGE_GROUP_INSTALLS, this.groupInstalls);
  }

  removeFromGroup(groupId: string, groupName: string) {
    const active = this.getGroupSession(groupId);
    if (active) {
      this.endSession(active.id, { reason: "removido do grupo" });
    } else if (groupCallService.getBotInGroup(groupId)) {
      groupCallService.leaveBot(groupId);
    }
    if (this.groupInstalls[groupId]) {
      const next = { ...this.groupInstalls };
      delete next[groupId];
      this.groupInstalls = next;
      writeJson(STORAGE_GROUP_INSTALLS, this.groupInstalls);
      this.postReply({
        communityId: groupId,
        channelId: groupId,
        instanceName: "Ludra Música",
        instanceIndex: 0,
        body: `Ludra Música removido de "${groupName}".`,
      });
      communityStore.notify("info", `Ludra Música removido de "${groupName}".`);
    }
  }

  async startGroupCallAndRunCommand(groupId: string, groupName: string, userId: string, pendingCommand: string) {
    const ok = await groupCallService.startOrJoinGroupCall(groupId, userId);
    if (!ok) {
      communityStore.notify("error", "Não foi possível iniciar a chamada do grupo.");
      return;
    }
    await this.executeGroupCommand({ groupId, groupName, userId, rawText: pendingCommand });
  }

  async enqueueGroupCallTrack(
    groupId: string,
    groupName: string,
    userId: string,
    meta: ResolvedMusicMeta,
    mode?: "room" | "together",
    opts?: {
      flags?: { agora?: boolean; inserir?: boolean; embaralhar?: boolean; inverter?: boolean };
      command?: string;
      forceDuplicate?: boolean;
    },
  ) {
    this.installInGroup(groupId, groupName, userId, true);
    const instanceId = `group_music_${groupId}`;
    const existing = this.getGroupSession(groupId);
    const playbackMode = mode ?? (meta.embedUrl ? "together" : "room");

    if (existing && !opts?.forceDuplicate) {
      const dupIdx = existing.queue.findIndex(
        (t) =>
          (t.provider === meta.provider && t.id === meta.id) ||
          (Boolean(meta.canonicalUrl) && t.canonicalUrl === meta.canonicalUrl),
      );
      if (dupIdx >= 0) {
        this.postReply({
          communityId: groupId,
          channelId: groupId,
          instanceName: "Ludra Música",
          instanceIndex: 0,
          title: `Já está na fila (posição ${dupIdx + 1})`,
          body: `"${meta.title}" já está na fila na posição #${dupIdx + 1}. Deseja adicionar mesmo assim?`,
          duplicatePrompt: {
            communityId: groupId,
            textChannelId: groupId,
            voiceChannelId: groupId,
            position: dupIdx + 1,
            meta,
            mode: playbackMode,
            flags: opts?.flags,
            command: opts?.command,
            canForceAdd: true,
          },
          ephemeral: true,
          targetUserId: userId,
        });
        return;
      }
    }

    if (playbackMode === "room") {
      const workerRes = voiceBotWorker.startWorker(instanceId, { type: "group", id: groupId });
      if (!workerRes.ok) {
        this.postReply({
          communityId: groupId,
          channelId: groupId,
          instanceName: "Ludra Música",
          instanceIndex: 0,
          body: workerRes.error,
          ephemeral: true,
          targetUserId: userId,
        });
        return;
      }
    }

    const botInGroup = groupCallService.getBotInGroup(groupId);
    if (!botInGroup) {
      groupCallService.joinBot(groupId, instanceId, 0, "Ludra Música");
      this.postReply({
        communityId: groupId,
        channelId: groupId,
        instanceName: "Ludra Música",
        instanceIndex: 0,
        body: `Ludra Música entrou na chamada de ${groupName}.`,
      });
    }

    const actorName = userId;
    const track: TrackRef = {
      ...meta,
      queueItemId: createId("qtr"),
      requestedById: userId,
      requestedByName: actorName,
      addedAt: Date.now(),
    };
    if (playbackMode === "room") {
      const playRes = voiceBotWorker.playTrack(instanceId, track, 0);
      if (!playRes.ok) return;
    }

    const sessionId = existing?.id ?? createId("mses_grp");
    const wasEmpty = !existing || existing.queue.length === 0;
    const curIndex = existing?.currentIndex ?? 0;
    let nextQueue = existing ? [...existing.queue] : [];
    let addedPos = nextQueue.length + 1;

    if (opts?.flags?.agora) {
      nextQueue.splice(curIndex, 0, track);
      addedPos = curIndex + 1;
    } else if (opts?.flags?.inserir || opts?.command === "inserir") {
      const insertAt = Math.min(nextQueue.length, curIndex + 1);
      nextQueue.splice(insertAt, 0, track);
      addedPos = insertAt + 1;
    } else if (existing?.shuffle && !wasEmpty && nextQueue.length > curIndex + 1) {
      const minPos = curIndex + 1;
      const randPos = minPos + Math.floor(Math.random() * (nextQueue.length - minPos + 1));
      nextQueue.splice(randPos, 0, track);
      addedPos = randPos + 1;
    } else {
      nextQueue.push(track);
      addedPos = nextQueue.length;
    }

    if (opts?.flags?.inverter && nextQueue.length > 2) {
      const tail = nextQueue.slice(curIndex + 1).reverse();
      nextQueue = [...nextQueue.slice(0, curIndex + 1), ...tail];
    }

    const nextPreShuffle = existing?.preShuffleOrder ? [...existing.preShuffleOrder, track.queueItemId] : undefined;

    const session: MusicSession = existing
      ? {
          ...existing,
          mode: wasEmpty || opts?.flags?.agora ? playbackMode : existing.mode,
          status: "tocando",
          queue: nextQueue,
          currentIndex: curIndex,
          shuffle: opts?.flags?.embaralhar ? true : existing.shuffle,
          preShuffleOrder: nextPreShuffle,
          leaveAfterCurrent: opts?.command === "tocarsair",
          startedAtServerMs: wasEmpty || opts?.flags?.agora ? Date.now() : existing.startedAtServerMs,
          pausedAtMs: wasEmpty || opts?.flags?.agora ? null : existing.pausedAtMs,
          playbackNonce: wasEmpty || opts?.flags?.agora ? (existing.playbackNonce ?? 0) + 1 : existing.playbackNonce,
          participants: existing.participants.includes(userId)
            ? existing.participants
            : [...existing.participants, userId],
        }
      : {
          id: sessionId,
          communityId: groupId,
          botInstanceId: instanceId,
          voiceChannelId: groupId,
          textChannelId: groupId,
          ownerId: userId,
          mode: playbackMode,
          audioMode: "call",
          callRef: { type: "group", id: groupId },
          status: "tocando",
          queue: nextQueue,
          undoStack: [],
          currentIndex: 0,
          startedAtServerMs: Date.now(),
          pausedAtMs: null,
          repeat: "nada",
          shuffle: Boolean(opts?.flags?.embaralhar),
          autoplay: false,
          leaveAfterCurrent: opts?.command === "tocarsair",
          participants: [userId],
          skipVotes: [],
          updatedAt: Date.now(),
        };

    this.claimTabLeadership();
    this.unlockListening();
    this.saveSession(session);
    const modeBody =
      playbackMode === "together"
        ? `Ouvindo junto no ${track.providerLabel}: cada pessoa ouve com a própria conta.`
        : `Tocando na chamada de ${groupName} · ${track.providerLabel}.`;
    const replyTrackRef = {
      id: track.id,
      title: track.title,
      provider: track.provider,
      providerLabel: track.providerLabel,
      coverUrl: track.coverUrl,
      canonicalUrl: track.canonicalUrl,
    };
    this.postReply({
      communityId: groupId,
      channelId: groupId,
      instanceName: "Ludra Música",
      instanceIndex: 0,
      title: `Adicionado à fila · ${track.title}`,
      body: modeBody,
      trackRef: replyTrackRef,
      fields: [
        { name: "Artista", value: track.artist, inline: true },
        { name: "Duração", value: track.durationMs ? formatDurationShort(track.durationMs) : "Ao vivo", inline: true },
        { name: "Posição", value: `#${addedPos}`, inline: true },
        { name: "Pedido por", value: actorName, inline: true },
      ],
      footer: playbackMode === "together" ? `OUVINDO JUNTO · ${track.providerLabel}` : track.licenseNote,
    });
    if (wasEmpty || opts?.flags?.agora) {
      this.postReply({
        communityId: groupId,
        channelId: groupId,
        instanceName: "Ludra Música",
        instanceIndex: 0,
        title: `Tocando agora · ${track.title}`,
        body: `${track.artist} · ${modeBody}`,
        trackRef: replyTrackRef,
        footer: playbackMode === "together" ? `OUVINDO JUNTO · ${track.providerLabel}` : track.licenseNote,
        nowPlayingSessionId: session.id,
      });
    }
  }

  async executeGroupCommand(input: {
    groupId: string;
    groupName: string;
    userId: string;
    rawText: string;
  }): Promise<{ handled: boolean }> {
    const groupPrefix = this.groupInstalls[input.groupId]?.prefix || "m!";
    const parsed = parseMusicCommandInput(input.rawText, groupPrefix);
    if (!parsed) return { handled: false };
    const def = MUSIC_COMMAND_CATALOG.find((c) => c.name === parsed.command);
    if (!def) return { handled: false };

    this.installInGroup(input.groupId, input.groupName, input.userId, true);
    const actorName = input.userId;
    const inCall = groupCallService.isUserInGroupCall(input.groupId);
    const active = this.getGroupSession(input.groupId);

    if (["tocar", "inserir", "tocarsair", "entrar"].includes(parsed.command) && !inCall) {
      this.postReply({
        communityId: input.groupId,
        channelId: input.groupId,
        instanceName: "Ludra Música",
        instanceIndex: 0,
        title: "Entre em uma call primeiro",
        body: `Inicie ou entre na chamada de "${input.groupName}" para tocar música na call:`,
        groupCallStartOffer: {
          groupId: input.groupId,
          groupName: input.groupName,
          pendingCommand: input.rawText,
        },
        ephemeral: true,
        targetUserId: input.userId,
      });
      return { handled: true };
    }

    if (["tocar", "inserir", "tocarsair"].includes(parsed.command)) {
      if (
        parsed.command === "tocar" &&
        !parsed.rawArgText &&
        !parsed.flags.selecionar &&
        active?.pausedAtMs !== null &&
        active
      ) {
        this.resumeSession(active.id);
        this.postReply({
          communityId: input.groupId,
          channelId: input.groupId,
          instanceName: "Ludra Música",
          instanceIndex: 0,
          body: `Reprodução retomada por ${actorName}.`,
        });
        return { handled: true };
      }

      if (parsed.flags.selecionar && !/^https?:\/\//i.test(parsed.rawArgText)) {
        const matches = searchTestCatalog(parsed.rawArgText);
        const expiresAt = Date.now() + 30_000;
        this.postReply({
          communityId: input.groupId,
          channelId: input.groupId,
          instanceName: "Ludra Música",
          instanceIndex: 0,
          title: `Resultados para "${parsed.rawArgText || "CC0"}" (expira em 30 s)`,
          body: "Escolha uma faixa abaixo para adicionar à fila:",
          selectableTracks: matches.map((m, idx) => ({
            index: idx + 1,
            label: `${idx + 1}. ${m.title} (${m.genre})`,
            rawQuery: m.id,
            expiresAt,
          })),
        });
        return { handled: true };
      }

      const routed = await routeMusicSource(parsed.rawArgText);
      if (!routed.ok) {
        this.postReply({
          communityId: input.groupId,
          channelId: input.groupId,
          instanceName: "Ludra Música",
          instanceIndex: 0,
          title:
            routed.kind === "rejected"
              ? "Apenas músicas são aceitas"
              : routed.kind === "error"
                ? `Erro ao carregar do ${routed.serviceLabel || "serviço"}`
                : `${routed.serviceLabel || "Serviço"} indisponível`,
          body: routed.error,
          contentRejected:
            routed.kind === "rejected"
              ? { kind: routed.rejectKind ?? "unsupported", serviceLabel: routed.serviceLabel ?? "link" }
              : undefined,
          serviceUnavailable:
            routed.kind === "unavailable" && routed.serviceLabel ? { serviceLabel: routed.serviceLabel } : undefined,
          loadError:
            routed.kind === "error"
              ? { serviceLabel: routed.serviceLabel || "serviço", retryCommand: input.rawText }
              : undefined,
        });
        return { handled: true };
      }
      if (routed.mode === "together" && !this.hasConsentedService(routed.providerId)) {
        this.requestServiceConsent(routed.providerId, routed.providerLabel);
      }
      await this.enqueueGroupCallTrack(input.groupId, input.groupName, input.userId, routed.meta, routed.mode, {
        flags: parsed.flags,
        command: parsed.command,
      });
      return { handled: true };
    }

    switch (parsed.command) {
      case "entrar": {
        if (parsed.rawArgText) {
          const routed = await routeMusicSource(parsed.rawArgText);
          if (!routed.ok) {
            this.postReply({
              communityId: input.groupId,
              channelId: input.groupId,
              instanceName: "Ludra Música",
              instanceIndex: 0,
              title: routed.kind === "rejected" ? "Apenas músicas são aceitas" : "Erro ao carregar faixa",
              body: routed.error,
            });
            return { handled: true };
          }
          if (routed.mode === "together" && !this.hasConsentedService(routed.providerId)) {
            this.requestServiceConsent(routed.providerId, routed.providerLabel);
          }
          await this.enqueueGroupCallTrack(input.groupId, input.groupName, input.userId, routed.meta, routed.mode, {
            flags: parsed.flags,
            command: "tocar",
          });
          return { handled: true };
        }
        if (active && active.queue.length > 0) {
          this.resumeSession(active.id);
          this.postReply({
            communityId: input.groupId,
            channelId: input.groupId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: `Entrei na chamada de ${input.groupName} tocando "${active.queue[active.currentIndex]?.title ?? "a fila"}".`,
          });
          return { handled: true };
        }
        const starter = CC0_TWENTY_TRACKS[0];
        if (starter) {
          await this.enqueueGroupCallTrack(input.groupId, input.groupName, input.userId, starter, "room", {
            command: "tocar",
          });
        }
        return { handled: true };
      }
      case "pausar":
        if (!active) {
          this.postReply({
            communityId: input.groupId,
            channelId: input.groupId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: "Nenhuma música tocando na chamada do grupo.",
            ephemeral: true,
            targetUserId: input.userId,
          });
        } else if (!this.pauseSession(active.id)) {
          this.postReply({
            communityId: input.groupId,
            channelId: input.groupId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: "A reprodução já está pausada. Use /continuar para retomar.",
            ephemeral: true,
            targetUserId: input.userId,
          });
        } else {
          this.postReply({
            communityId: input.groupId,
            channelId: input.groupId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: `Reprodução pausada por ${actorName}.`,
          });
        }
        return { handled: true };
      case "continuar":
        if (!active) {
          this.postReply({
            communityId: input.groupId,
            channelId: input.groupId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: "Nenhuma sessão ativa na chamada do grupo.",
            ephemeral: true,
            targetUserId: input.userId,
          });
        } else if (!this.resumeSession(active.id)) {
          this.postReply({
            communityId: input.groupId,
            channelId: input.groupId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: "A reprodução já está tocando.",
            ephemeral: true,
            targetUserId: input.userId,
          });
        } else {
          this.postReply({
            communityId: input.groupId,
            channelId: input.groupId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: `Reprodução retomada por ${actorName}.`,
          });
        }
        return { handled: true };
      case "pular":
      case "votar-pular":
        if (!active || active.queue.length === 0) {
          this.postReply({
            communityId: input.groupId,
            channelId: input.groupId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: "Nenhuma música tocando para pular.",
            ephemeral: true,
            targetUserId: input.userId,
          });
        } else {
          const skippedTitle = active.queue[active.currentIndex]?.title ?? "faixa atual";
          this.skipSession(active.id);
          this.postReply({
            communityId: input.groupId,
            channelId: input.groupId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: `${actorName} pulou "${skippedTitle}".`,
          });
        }
        return { handled: true };
      case "voltar":
        if (active) {
          this.previousSession(active.id);
          this.postReply({
            communityId: input.groupId,
            channelId: input.groupId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: `${actorName} voltou para a faixa anterior.`,
          });
        }
        return { handled: true };
      case "reiniciar":
        if (active) {
          this.seekSession(active.id, 0);
          this.postReply({
            communityId: input.groupId,
            channelId: input.groupId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: "Faixa reiniciada do início.",
          });
        }
        return { handled: true };
      case "ir": {
        const ms = parseTimeToMs(parsed.args[0] ?? "");
        if (active && ms !== null) {
          this.seekSession(active.id, ms);
          this.postReply({
            communityId: input.groupId,
            channelId: input.groupId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: `Posição ajustada para ${formatDurationShort(ms)}.`,
          });
        }
        return { handled: true };
      }
      case "avancar": {
        const sec = Number.parseInt(parsed.args[0] ?? "15", 10) || 15;
        if (active) {
          this.seekSession(active.id, getSessionExpectedMs(active) + sec * 1000);
          this.postReply({
            communityId: input.groupId,
            channelId: input.groupId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: `Avançado ${sec} s.`,
            ephemeral: true,
            targetUserId: input.userId,
          });
        }
        return { handled: true };
      }
      case "retroceder": {
        const sec = Number.parseInt(parsed.args[0] ?? "15", 10) || 15;
        if (active) {
          this.seekSession(active.id, Math.max(0, getSessionExpectedMs(active) - sec * 1000));
          this.postReply({
            communityId: input.groupId,
            channelId: input.groupId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: `Retrocedido ${sec} s.`,
            ephemeral: true,
            targetUserId: input.userId,
          });
        }
        return { handled: true };
      }
      case "parar":
        if (active) {
          this.saveSession({
            ...active,
            queue: [],
            currentIndex: 0,
            status: "idle",
            pausedAtMs: null,
            skipVotes: [],
          });
          this.postReply({
            communityId: input.groupId,
            channelId: input.groupId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: `Fila parada por ${actorName}.`,
          });
        }
        return { handled: true };
      case "sair":
        if (active) {
          this.endSession(active.id);
        } else if (groupCallService.getBotInGroup(input.groupId)) {
          groupCallService.leaveBot(input.groupId);
          this.postReply({
            communityId: input.groupId,
            channelId: input.groupId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: `Ludra Música saiu da chamada de ${input.groupName}.`,
          });
        }
        return { handled: true };
      case "agora":
        if (active && active.queue[active.currentIndex]) {
          const t = active.queue[active.currentIndex];
          this.postReply({
            communityId: input.groupId,
            channelId: input.groupId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            title: `Tocando agora · ${t.title}`,
            body: `${t.artist} · ${formatDurationShort(getSessionExpectedMs(active))} / ${t.durationMs ? formatDurationShort(t.durationMs) : "Ao vivo"}`,
            trackRef: {
              id: t.id,
              title: t.title,
              provider: t.provider,
              providerLabel: t.providerLabel,
              coverUrl: t.coverUrl,
              canonicalUrl: t.canonicalUrl,
            },
            nowPlayingSessionId: active.id,
          });
        } else {
          this.postReply({
            communityId: input.groupId,
            channelId: input.groupId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: "Nenhuma música tocando agora neste grupo.",
            ephemeral: true,
            targetUserId: input.userId,
          });
        }
        return { handled: true };
      case "fila":
        this.musicPopoverOpen = true;
        if (active && active.queue.length > 0) {
          const list = active.queue
            .slice(0, 10)
            .map((t, i) => `${i === active.currentIndex ? "▶ " : ""}${i + 1}. ${t.title} — ${t.artist}`)
            .join("\n");
          this.postReply({
            communityId: input.groupId,
            channelId: input.groupId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            title: `Fila do grupo (${active.queue.length})`,
            body: list,
          });
        } else {
          this.postReply({
            communityId: input.groupId,
            channelId: input.groupId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: "Fila vazia. Use /tocar [link] para adicionar uma música.",
            ephemeral: true,
            targetUserId: input.userId,
          });
        }
        return { handled: true };
      case "repetir": {
        if (active) {
          const arg = (parsed.args[0] ?? "").toLowerCase();
          const next: MusicRepeatMode =
            arg === "faixa" || arg === "track"
              ? "faixa"
              : arg === "fila" || arg === "queue"
                ? "fila"
                : arg === "nada" || arg === "off"
                  ? "nada"
                  : active.repeat === "nada"
                    ? "faixa"
                    : active.repeat === "faixa"
                      ? "fila"
                      : "nada";
          this.setRepeatSession(active.id, next);
          this.postReply({
            communityId: input.groupId,
            channelId: input.groupId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: `Repetição definida para: ${next}.`,
          });
        }
        return { handled: true };
      }
      case "embaralhar":
        if (active) {
          this.toggleShuffleSession(active.id);
          this.postReply({
            communityId: input.groupId,
            channelId: input.groupId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: active.shuffle ? "Embaralhar desativado." : "Fila embaralhada.",
          });
        }
        return { handled: true };
      case "limpar":
        if (active) {
          const cur = active.queue[active.currentIndex];
          this.saveSession({
            ...active,
            queue: cur ? [cur] : [],
            currentIndex: 0,
          });
          this.postReply({
            communityId: input.groupId,
            channelId: input.groupId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: "Próximas faixas removidas da fila.",
          });
        }
        return { handled: true };
      case "remover": {
        const pos = Number.parseInt(parsed.args[0] ?? "", 10);
        if (active && Number.isFinite(pos) && pos >= 1 && pos <= active.queue.length) {
          const title = active.queue[pos - 1]?.title ?? `#${pos}`;
          this.removeQueueItem(active.id, pos - 1);
          this.postReply({
            communityId: input.groupId,
            channelId: input.groupId,
            instanceName: "Ludra Música",
            instanceIndex: 0,
            body: `Removida da fila: "${title}".`,
          });
        }
        return { handled: true };
      }
      case "ajuda":
        this.postReply({
          communityId: input.groupId,
          channelId: input.groupId,
          instanceName: "Ludra Música",
          instanceIndex: 0,
          title: "Comandos do Ludra Música em grupos",
          body: "/tocar [link|busca] · /entrar · /pausar · /continuar · /pular · /voltar · /ir [mm:ss] · /fila · /agora · /repetir · /embaralhar · /parar · /sair (também funciona com m!)",
          ephemeral: true,
          targetUserId: input.userId,
        });
        return { handled: true };
    }
    return { handled: true };
  }
}

export const ludraMusicStore = new LudraMusicStore();
