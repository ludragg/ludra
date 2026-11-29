import type { PermissionKey } from "@/constants/permissions";

export const MAX_MUSIC_BOTS_PER_COMMUNITY = 4;
export const MAX_COLLECTIONS_PER_USER = 50;
export const MAX_TRACKS_PER_COLLECTION = 500;
export const DRIFT_THRESHOLD_MS = 2000;
export const SEEK_COOLDOWN_MS = 10_000;

export type MusicProviderId =
  | "youtube"
  | "spotify"
  | "apple-music"
  | "soundcloud"
  | "deezer"
  | "mixcloud"
  | "bandcamp"
  | "test"
  | "radio"
  | "http"
  | "attachment"
  | "licensed";

export type MusicPlaybackMode = "call" | "together" | "room";
export type MusicRemoteControlMode = "automatic" | "per-track";
export type MusicListenState =
  | "TOCANDO"
  | "PAUSADO"
  | "AGUARDANDO CLIQUE"
  | "PRÉVIA"
  | "PAUSADO POR OUTRO PLAYER"
  | "OUVINDO EM OUTRA ABA"
  | "FORA DE SINCRONIA"
  | "BLOQUEADO PELO NAVEGADOR"
  | "SEM CONTA";
export type MusicRepeatMode = "nada" | "faixa" | "fila";
export type MusicSessionStatus = "idle" | "tocando" | "pausado" | "carregando" | "encerrando" | "erro";
export type MusicStatsVisibility = "everyone" | "roles" | "nobody";

export interface MusicCallRef {
  type: "community" | "group";
  id: string;
}

export interface TrackAvailability {
  callAllowed: boolean;
  source: string;
  license: string;
}

export const MUSIC_INSTALL_PERMISSIONS: PermissionKey[] = ["sendMessages", "embedLinks", "connectVoice", "speak"];

export interface MusicInstance {
  id: string;

  index: number;
  name: string;
  emblemId: number;
  roleId: string;
  approvedPermissions: PermissionKey[];
}

export interface MusicCommandRule {
  allowRoleIds: string[];
  denyRoleIds: string[];
}

export interface MusicCommunitySettings {
  prefix: string;
  djRoleId: string | null;
  allowedChannelIds: string[] | "all";
  maxQueueSize: number;
  maxPerUser: number;

  maxRepeatsPerUser?: number;
  skipVotePercent: number;
  emptyTimeoutMinutes: number;
  allowMultipleSessionsPerUser: boolean;
  cleanCommandMessages: boolean;
  statsVisibility: MusicStatsVisibility;
  statsRoleIds: string[];
  preferredInstanceIds: string[];
  showPreviewWarnings: boolean;

  allowListenAlone?: boolean;
  enabledProviders: Record<string, boolean>;
  commandRules: Record<string, MusicCommandRule>;
}

export interface MusicBotInstall {
  communityId: string;
  instances: MusicInstance[];
  prefix: string;
  djRoleId: string | null;
  settings: MusicCommunitySettings;
  installedBy: string;
  installedAt: number;
}

export interface TrackRef {
  queueItemId: string;
  provider: MusicProviderId;
  providerLabel: string;
  id: string;
  title: string;
  artist: string;
  genre?: string;
  coverUrl: string;
  embeddedCoverUrl?: string;
  stationCoverUrl?: string;
  durationMs: number;
  canonicalUrl: string;
  embedUrl?: string;
  licenseNote: string;
  availability?: TrackAvailability;
  remoteControl?: MusicRemoteControlMode;
  duckingAllowed?: boolean;
  supportsVolume?: boolean;
  requestedById: string;
  requestedByName: string;
  addedAt: number;
  cc0Notes?: number[];
  cc0Bpm?: number;
}

export interface MusicSession {
  id: string;
  communityId: string;
  botInstanceId: string;
  voiceChannelId: string;
  textChannelId: string;
  ownerId: string;
  mode: MusicPlaybackMode;
  audioMode?: "call" | "listen-alone";
  callRef?: MusicCallRef;
  status: MusicSessionStatus;
  queue: TrackRef[];

  undoStack: TrackRef[][];
  currentIndex: number;
  startedAtServerMs: number;
  pausedAtMs: number | null;

  playbackNonce?: number;
  repeat: MusicRepeatMode;
  shuffle: boolean;

  preShuffleOrder?: string[];
  autoplay: boolean;
  leaveAfterCurrent: boolean;
  participants: string[];
  skipVotes: string[];
  updatedAt: number;
}

export interface MusicCollection {
  id: string;
  ownerId: string;
  name: string;
  tracks: Omit<TrackRef, "queueItemId" | "requestedById" | "requestedByName" | "addedAt">[];
  shareCode: string;
  createdAt: number;
}

export interface GuessGameState {
  communityId: string;
  channelId: string;
  active: boolean;
  round: number;
  totalRounds: number;
  secondsPerRound: number;
  genreFilter: string;
  currentTrack: TrackRef | null;
  roundStartedAt: number;
  scores: Record<string, { name: string; points: number }>;
}

export interface MusicStats {
  tracksPlayed: number;
  totalListenMs: number;
  topTracks: Record<
    string,
    { id?: string; title: string; artist: string; provider: string; coverUrl?: string; count: number }
  >;
  topRequesters: Record<string, { name: string; count: number }>;
  byHour: number[];
  byWeekday: number[];
}

export interface MusicChatReply {
  id: string;
  communityId: string;
  channelId: string;
  instanceName: string;
  instanceIndex: number;
  title?: string;
  body: string;
  fields?: { name: string; value: string; inline?: boolean }[];
  footer?: string;
  ephemeral?: boolean;
  targetUserId?: string;

  selectableTracks?: {
    index: number;
    label: string;
    rawQuery: string;
    expiresAt: number;
  }[];

  selectableVoiceChannels?: {
    channelId: string;
    name: string;
    countLabel: string;
    pendingCommand: string;
  }[];

  groupCallStartOffer?: {
    groupId: string;
    groupName: string;
    pendingCommand: string;
  };

  contentRejected?: {
    kind: "video" | "podcast" | "unsupported";
    serviceLabel: string;
  };

  serviceUnavailable?: {
    serviceLabel: string;
  };

  loadError?: {
    serviceLabel: string;
    retryCommand: string;
  };

  trackRef?: {
    id: string;
    title: string;
    provider: MusicProviderId;
    providerLabel: string;
    coverUrl: string;
    canonicalUrl: string;
  };

  duplicatePrompt?: {
    communityId: string;
    textChannelId: string;
    voiceChannelId: string;
    position: number;
    meta: ResolvedMusicMeta;
    mode: "room" | "together";
    flags?: { agora?: boolean; inserir?: boolean; embaralhar?: boolean; inverter?: boolean };
    command?: string;
    targetInstanceIndex?: number | null;
    canForceAdd: boolean;
  };

  nowPlayingSessionId?: string;
  createdAt: number;
}

export interface DetectedMusicRef {
  provider: MusicProviderId;
  id: string;
  kind: "track" | "video" | "episode" | "mix";
  canonicalUrl: string;
  embedUrl?: string;
}

export interface ResolvedMusicMeta {
  provider: MusicProviderId;
  providerLabel: string;
  id: string;
  title: string;
  artist: string;
  genre?: string;
  coverUrl: string;
  embeddedCoverUrl?: string;
  stationCoverUrl?: string;
  durationMs: number;
  canonicalUrl: string;
  embedUrl?: string;
  licenseNote: string;
  availability?: TrackAvailability;
  remoteControl?: MusicRemoteControlMode;
  duckingAllowed?: boolean;
  supportsVolume?: boolean;
  cc0Notes?: number[];
  cc0Bpm?: number;
}

export interface PlayerAdapterEvents {
  onReady?: () => void;
  onEnded?: () => void;
  onError?: (reason: string) => void;
  onStateChange?: (state: "playing" | "paused" | "buffering" | "ended") => void;
  onPreviewOnly?: (measuredDurationMs?: number) => void;
  onProgress?: (info: { positionMs: number; durationMs: number; isPaused: boolean; isBuffering: boolean }) => void;
}

export interface PlayerAdapter {
  load(idOrUrl: string, startMs: number): void;

  loadTrack?(idOrUrl: string, startMs: number): void;
  play(): void;
  pause(): void;
  seek(ms: number): void;
  getPositionMs(): number;
  setVolume(vol0to100: number): void;
  destroy(): void;
}

export interface MusicProvider {
  readonly id: MusicProviderId;
  readonly label: string;
  readonly available: boolean;
  readonly remoteControl?: MusicRemoteControlMode;
  readonly duckingAllowed?: boolean;
  readonly supportsVolume?: boolean;
  mode(): MusicPlaybackMode;
  detect(urlOrQuery: string): DetectedMusicRef | null;
  resolve(ref: DetectedMusicRef): Promise<ResolvedMusicMeta>;
  createPlayer?(container: HTMLElement, events: PlayerAdapterEvents): PlayerAdapter;

  openStream?(ref: DetectedMusicRef): Promise<string | null>;
}

export const LUDRA_MUSIC_BOT_LOGO_URL = "/ludra-music-bot-logo.jpg";

export function buildMusicInstanceEmblemSvg(_index = 0): string {
  return LUDRA_MUSIC_BOT_LOGO_URL;
}
