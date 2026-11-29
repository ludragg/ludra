import {
  DEFAULT_EVERYONE_PERMISSIONS,
  migrateLegacyPermissions,
  MODERATOR_PERMISSIONS,
  type PermissionKey,
} from "@/constants/permissions";
import type { ChannelOverride, PermissionMember, PermissionRole } from "@/services/permission-service";

export interface CommunityBanner {
  url: string;
  staticFallbackUrl?: string;
  type: "gif" | "image" | "color";
  color: string;
  crop?: { x: number; y: number; zoom: number };
}

export type CommunityPrivacy = "public" | "invite" | "approval";
export type ChannelType = "text" | "voice" | "lfg";
export type CommunityTemplateId = "blank" | "game" | "clan" | "friends" | "study";

export const COMMUNITY_TAGS = [
  "FPS",
  "MOBA",
  "Battle Royale",
  "Minecraft",
  "RPG",
  "Competitivo",
  "Casual",
  "Clã",
  "Estudos",
  "Projetos",
  "Brasil",
  "Co-op",
];

export interface Community {
  id: string;
  name: string;
  iconUrl: string;
  banner: CommunityBanner;
  accentColor: string;
  description: string;
  mainGameId: string | null;
  tags: string[];
  privacy: CommunityPrivacy;
  ownerId: string;
  createdAt: number;
  memberCount: number;

  category?: string;

  previewChannelId?: string | null;
}

export interface ChannelCategory {
  id: string;
  communityId: string;
  name: string;
  position: number;
}

export interface Channel {
  id: string;
  communityId: string;
  categoryId: string;
  name: string;
  type: ChannelType;
  position: number;
  isPrivate: boolean;

  userLimit?: number;

  slowModeSeconds?: number;
}

export type CommunityRole = PermissionRole;
export type CommunityMember = PermissionMember & { muted?: boolean };
export type { ChannelOverride };

export interface CommunityBan {
  userId: string;
  communityId: string;
  username?: string;
  reason: string;
  bannedBy: string;
  bannedAt: number;
}

export interface CommunityInvite {
  code: string;
  communityId: string;
  createdBy: string;
  createdAt: number;
  expiresAt: number | null;
  maxUses: number | null;
  uses: number;
  revoked?: boolean;
}

export interface CommunityEvent {
  id: string;
  communityId: string;
  title: string;
  gameId: string | null;
  startsAt: number;
  description: string;
  attendees: string[];
  createdBy: string;
}

export interface LfgPost {
  id: string;
  channelId: string;
  communityId: string;
  authorId: string;
  gameId: string;
  slots: number;
  joinedUserIds: string[];
  scheduleText: string;
  notes: string;
  createdAt: number;
  expiresAt: number;
}

export interface ChannelMessage {
  id: string;
  channelId: string;
  authorId: string;
  content: string;
  createdAt: number;
  editedAt: number | null;
}

export interface CommunityModerationReport {
  id: string;
  communityId: string;
  targetType: "message" | "member";
  targetId: string;
  reporterId: string;
  reason: string;
  createdAt: number;
}

export interface JoinRequest {
  id: string;
  communityId: string;
  userId: string;
  username: string;
  message: string;
  createdAt: number;
  status: "pending" | "approved" | "rejected";
}

export type AuditAction =
  | "role_created"
  | "role_updated"
  | "role_deleted"
  | "member_roles_updated"
  | "member_kicked"
  | "member_banned"
  | "member_unbanned"
  | "member_timeout"
  | "member_nickname"
  | "message_deleted"
  | "channel_created"
  | "channel_updated"
  | "channel_deleted"
  | "music_installed"
  | "music_updated"
  | "music_removed"
  | "music_session_ended"
  | "channel_permissions_updated"
  | "community_updated"
  | "ownership_transferred"
  | "join_request_handled";

export interface AuditLogEntry {
  id: string;
  communityId: string;
  actorId: string;
  action: AuditAction;
  target: string;
  details: string;
  createdAt: number;
}

export interface CommunityTemplateDef {
  id: CommunityTemplateId;
  name: string;
  tagline: string;
  defaultTags: string[];
  defaultAccent: string;
  categories: {
    name: string;
    channels: { name: string; type: ChannelType }[];
  }[];
}

export const COMMUNITY_TEMPLATES: CommunityTemplateDef[] = [
  {
    id: "blank",
    name: "Criar do zero",
    tagline: "Um canal de texto e uma sala de voz. O resto é com você.",
    defaultTags: ["Casual"],
    defaultAccent: "#8b5cf6",
    categories: [
      {
        name: "Canais de texto",
        channels: [{ name: "geral", type: "text" }],
      },
      {
        name: "Chat de Voz",
        channels: [{ name: "Voz Geral", type: "voice" }],
      },
    ],
  },
  {
    id: "game",
    name: "Jogo específico",
    tagline: "Para quem joga o mesmo jogo: dicas, clipes e um canal para achar gente pra jogar.",
    defaultTags: ["FPS", "Co-op"],
    defaultAccent: "#8b5cf6",
    categories: [
      {
        name: "Comunidade",
        channels: [
          { name: "geral", type: "text" },
          { name: "dicas", type: "text" },
          { name: "procurando-grupo", type: "lfg" },
          { name: "clipes", type: "text" },
        ],
      },
      {
        name: "Chat de Voz",
        channels: [
          { name: "Voz Geral", type: "voice" },
          { name: "Sala 2", type: "voice" },
        ],
      },
    ],
  },
  {
    id: "clan",
    name: "Clã / Time competitivo",
    tagline: "Anúncios, treinos e resultados em canais separados. Cargos prontos para o time.",
    defaultTags: ["Clã", "Competitivo"],
    defaultAccent: "#a855f7",
    categories: [
      {
        name: "Quartel",
        channels: [
          { name: "geral", type: "text" },
          { name: "anúncios", type: "text" },
          { name: "treinos", type: "text" },
          { name: "estratégias", type: "text" },
          { name: "resultados", type: "text" },
        ],
      },
      {
        name: "Voz do time",
        channels: [{ name: "Treino", type: "voice" }],
      },
    ],
  },
  {
    id: "friends",
    name: "Amigos",
    tagline: "Papo solto, memes e uma sala de voz. Sem regras demais.",
    defaultTags: ["Casual", "Brasil"],
    defaultAccent: "#ec4899",
    categories: [
      {
        name: "Papo",
        channels: [
          { name: "geral", type: "text" },
          { name: "memes", type: "text" },
          { name: "fotos", type: "text" },
        ],
      },
      {
        name: "Voz",
        channels: [{ name: "Sala de conversa", type: "voice" }],
      },
    ],
  },
  {
    id: "study",
    name: "Estudos / Projetos",
    tagline: "Avisos, dúvidas e uma sala de foco para estudar em grupo.",
    defaultTags: ["Estudos", "Projetos"],
    defaultAccent: "#38bdf8",
    categories: [
      {
        name: "Organização",
        channels: [
          { name: "geral", type: "text" },
          { name: "avisos", type: "text" },
          { name: "dúvidas", type: "text" },
          { name: "recursos", type: "text" },
        ],
      },
      {
        name: "Voz",
        channels: [{ name: "Estudo em grupo", type: "voice" }],
      },
    ],
  },
];

export interface CommunityStateSnapshot {
  version: number;
  communities: Community[];
  categories: ChannelCategory[];
  channels: Channel[];
  roles: CommunityRole[];
  members: CommunityMember[];
  overrides: ChannelOverride[];
  bans: CommunityBan[];
  invites: CommunityInvite[];
  events: CommunityEvent[];
  lfgPosts: LfgPost[];
  messages: ChannelMessage[];
  reports: CommunityModerationReport[];
  joinRequests: JoinRequest[];
  auditLogs: AuditLogEntry[];
  order: string[];
  mutedIds: string[];
  unreadByChannel: Record<string, number>;
}

const STORAGE_KEY = "ludra:communities";
const ROLES_KEY_PREFIX = "ludra:roles:";
const MEMBERS_KEY_PREFIX = "ludra:members:";

export function loadCommunityRoles(communityId: string): CommunityRole[] | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(`${ROLES_KEY_PREFIX}${communityId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CommunityRole[]) : null;
  } catch {
    return null;
  }
}

export function saveCommunityRoles(communityId: string, roles: CommunityRole[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(`${ROLES_KEY_PREFIX}${communityId}`, JSON.stringify(roles));
  } catch {}
}

export function loadCommunityMembers(communityId: string): CommunityMember[] | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(`${MEMBERS_KEY_PREFIX}${communityId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CommunityMember[]) : null;
  } catch {
    return null;
  }
}

export function saveCommunityMembers(communityId: string, members: CommunityMember[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(`${MEMBERS_KEY_PREFIX}${communityId}`, JSON.stringify(members));
  } catch {}
}

export function sanitizeText(value: string, maxLength: number): string {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim()
    .slice(0, maxLength);
}

export function sanitizeChannelSlug(value: string): string {
  const clean = sanitizeText(value, 32).toLowerCase();
  return clean
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9à-ú_-]/gi, "")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

export function createId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function createInviteCode(): string {
  const chars = "abcdefghjkmnpqrstuvwxyz23456789";
  let out = "";
  for (let i = 0; i < 8; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export function buildDefaultRoles(communityId: string): CommunityRole[] {
  return [
    {
      id: `${communityId}-role-everyone`,
      communityId,
      name: "@todos",
      color: "#9ca3af",
      icon: "",
      position: 0,
      permissions: [...DEFAULT_EVERYONE_PERMISSIONS],
      displaySeparately: false,
      mentionable: false,
      isDefault: true,
      isManaged: false,
    },
    {
      id: `${communityId}-role-mod`,
      communityId,
      name: "Moderador",
      color: "#38bdf8",
      icon: "🛡️",
      position: 10,
      permissions: [...MODERATOR_PERMISSIONS],
      displaySeparately: true,
      mentionable: true,
      isDefault: false,
      isManaged: false,
    },
    {
      id: `${communityId}-role-admin`,
      communityId,
      name: "Administrador",
      color: "#8b5cf6",
      icon: "⚡",
      position: 20,
      permissions: ["administrator"],
      displaySeparately: true,
      mentionable: false,
      isDefault: false,
      isManaged: false,
    },
  ];
}

function migrateSnapshot(parsed: Record<string, unknown>): CommunityStateSnapshot {
  const communities = Array.isArray(parsed.communities) ? (parsed.communities as Community[]) : [];
  const rawRoles = Array.isArray(parsed.roles) ? (parsed.roles as Array<Record<string, unknown>>) : [];
  const rawMembers = Array.isArray(parsed.members) ? (parsed.members as Array<Record<string, unknown>>) : [];

  const roles: CommunityRole[] = rawRoles
    .filter((r) => {
      const legacyRank = typeof r.rank === "number" ? r.rank : null;
      return !(legacyRank === 0 || String(r.id).endsWith("-role-owner") || r.isManaged === true);
    })
    .map((r) => {
      const legacyRank = typeof r.rank === "number" ? r.rank : null;
      const isLegacyMember = legacyRank === 3 || String(r.id).endsWith("-role-member");
      const rawPerms = Array.isArray(r.permissions) ? (r.permissions as string[]) : [];
      const permissions: PermissionKey[] = legacyRank === 1 ? ["administrator"] : migrateLegacyPermissions(rawPerms);

      return {
        id: String(r.id),
        communityId: String(r.communityId),
        name: isLegacyMember && r.name === "Membro" ? "@todos" : String(r.name || "Cargo"),
        color: typeof r.color === "string" ? r.color : "#8b5cf6",
        icon: typeof r.icon === "string" ? r.icon : "",
        iconUrl: typeof r.iconUrl === "string" ? r.iconUrl : "",
        position:
          typeof r.position === "number" ? r.position : legacyRank !== null ? Math.max(0, (3 - legacyRank) * 10) : 10,
        permissions: isLegacyMember && permissions.length === 0 ? [...DEFAULT_EVERYONE_PERMISSIONS] : permissions,
        displaySeparately: typeof r.displaySeparately === "boolean" ? r.displaySeparately : !isLegacyMember,
        mentionable: typeof r.mentionable === "boolean" ? r.mentionable : !isLegacyMember,
        isDefault: typeof r.isDefault === "boolean" ? r.isDefault : isLegacyMember,
        isManaged: false,
      };
    });

  for (const comm of communities) {
    const hasDefault = roles.some((r) => r.communityId === comm.id && r.isDefault);
    if (!hasDefault) {
      roles.push({
        id: `${comm.id}-role-everyone`,
        communityId: comm.id,
        name: "@todos",
        color: "#9ca3af",
        icon: "",
        position: 0,
        permissions: [...DEFAULT_EVERYONE_PERMISSIONS],
        displaySeparately: false,
        mentionable: false,
        isDefault: true,
        isManaged: false,
      });
    }
  }

  const members: CommunityMember[] = rawMembers.map((m) => {
    const legacyRoleId = typeof m.roleId === "string" ? m.roleId : null;
    const roleIds = Array.isArray(m.roleIds) ? (m.roleIds as string[]) : legacyRoleId ? [legacyRoleId] : [];
    return {
      userId: String(m.userId),
      communityId: String(m.communityId),
      roleIds,
      nickname: typeof m.nickname === "string" ? m.nickname : String(m.userId),
      joinedAt: typeof m.joinedAt === "number" ? m.joinedAt : Date.now(),
      timeoutUntil: typeof m.timeoutUntil === "number" ? m.timeoutUntil : null,
      muted: Boolean(m.muted),
    };
  });

  return {
    version: 2,
    communities,
    categories: Array.isArray(parsed.categories) ? (parsed.categories as ChannelCategory[]) : [],
    channels: Array.isArray(parsed.channels) ? (parsed.channels as Channel[]) : [],
    roles,
    members,
    overrides: Array.isArray(parsed.overrides) ? (parsed.overrides as ChannelOverride[]) : [],
    bans: Array.isArray(parsed.bans) ? (parsed.bans as CommunityBan[]) : [],
    invites: Array.isArray(parsed.invites) ? (parsed.invites as CommunityInvite[]) : [],
    events: Array.isArray(parsed.events) ? (parsed.events as CommunityEvent[]) : [],
    lfgPosts: Array.isArray(parsed.lfgPosts) ? (parsed.lfgPosts as LfgPost[]) : [],
    messages: Array.isArray(parsed.messages) ? (parsed.messages as ChannelMessage[]) : [],
    reports: Array.isArray(parsed.reports) ? (parsed.reports as CommunityModerationReport[]) : [],
    joinRequests: Array.isArray(parsed.joinRequests) ? (parsed.joinRequests as JoinRequest[]) : [],
    auditLogs: Array.isArray(parsed.auditLogs) ? (parsed.auditLogs as AuditLogEntry[]) : [],
    order: Array.isArray(parsed.order) ? (parsed.order as string[]) : [],
    mutedIds: Array.isArray(parsed.mutedIds) ? (parsed.mutedIds as string[]) : [],
    unreadByChannel:
      parsed.unreadByChannel && typeof parsed.unreadByChannel === "object"
        ? (parsed.unreadByChannel as Record<string, number>)
        : {},
  };
}

export function getDiscoverCommunities(): Community[] {
  const now = Date.now();
  return [
    {
      id: "discover-val-br",
      name: "Valorant Brasil Squad",
      iconUrl: "",
      banner: { url: "", type: "color", color: "#3b0764" },
      accentColor: "#a855f7",
      description: "Comunidade aberta para fechar lobby ranqueado, trocar dicas de agentes e organizar campeonatos.",
      mainGameId: "valorant",
      tags: ["FPS", "Competitivo", "Brasil"],
      privacy: "public",
      ownerId: "peer-1",
      createdAt: now - 1000 * 60 * 60 * 24 * 60,
      memberCount: 148,
    },
    {
      id: "discover-cs2-mix",
      name: "CS2 Mix & Premier",
      iconUrl: "",
      banner: { url: "", type: "color", color: "#1e1b4b" },
      accentColor: "#8b5cf6",
      description: "Mix diário, treino de utilitárias e busca rápida de time sem toxicidade.",
      mainGameId: "cs2",
      tags: ["FPS", "Clã", "Competitivo"],
      privacy: "public",
      ownerId: "peer-2",
      createdAt: now - 1000 * 60 * 60 * 24 * 45,
      memberCount: 92,
    },
    {
      id: "discover-mc-builders",
      name: "Minecraft Builders BR",
      iconUrl: "",
      banner: { url: "", type: "color", color: "#064e3b" },
      accentColor: "#22c55e",
      description: "Servidores survival, projetos de redstone e construção colaborativa.",
      mainGameId: "minecraft",
      tags: ["Minecraft", "Casual", "Co-op"],
      privacy: "public",
      ownerId: "peer-3",
      createdAt: now - 1000 * 60 * 60 * 24 * 30,
      memberCount: 214,
    },
    {
      id: "discover-lol-flex",
      name: "League Flex & Clash",
      iconUrl: "",
      banner: { url: "", type: "color", color: "#172554" },
      accentColor: "#38bdf8",
      description: "Monte seu time de Clash, analise replays e jogue Flex com a galera.",
      mainGameId: "lol",
      tags: ["MOBA", "Competitivo", "Brasil"],
      privacy: "public",
      ownerId: "peer-1",
      createdAt: now - 1000 * 60 * 60 * 24 * 20,
      memberCount: 165,
    },
    {
      id: "discover-dev-study",
      name: "Dev & Estudos em Grupo",
      iconUrl: "",
      banner: { url: "", type: "color", color: "#1f1235" },
      accentColor: "#c084fc",
      description: "Pomodoro em grupo, revisão de código, projetos open-source e preparação para entrevistas.",
      mainGameId: null,
      tags: ["Estudos", "Projetos", "Brasil"],
      privacy: "public",
      ownerId: "peer-2",
      createdAt: now - 1000 * 60 * 60 * 24 * 12,
      memberCount: 73,
    },
  ];
}

function emptySnapshot(): CommunityStateSnapshot {
  return {
    version: 2,
    communities: [],
    categories: [],
    channels: [],
    roles: [],
    members: [],
    overrides: [],
    bans: [],
    invites: [],
    events: [],
    lfgPosts: [],
    messages: [],
    reports: [],
    joinRequests: [],
    auditLogs: [],
    order: [],
    mutedIds: [],
    unreadByChannel: {},
  };
}

export interface CommunityRepository {
  load(): CommunityStateSnapshot;
  save(snapshot: CommunityStateSnapshot): void;
  discover(): Community[];
}

class LocalStorageCommunityRepo implements CommunityRepository {
  load(): CommunityStateSnapshot {
    if (typeof window === "undefined") return emptySnapshot();
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return emptySnapshot();
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.communities)) {
        return emptySnapshot();
      }
      const snap = migrateSnapshot(parsed);

      for (const comm of snap.communities) {
        const storedRoles = loadCommunityRoles(comm.id);
        if (storedRoles && storedRoles.length > 0) {
          snap.roles = [...snap.roles.filter((r) => r.communityId !== comm.id), ...storedRoles];
        }
        const storedMembers = loadCommunityMembers(comm.id);
        if (storedMembers && storedMembers.length > 0) {
          snap.members = [...snap.members.filter((m) => m.communityId !== comm.id), ...storedMembers];
        }
      }
      return snap;
    } catch {
      return emptySnapshot();
    }
  }

  save(snapshot: CommunityStateSnapshot): void {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
      for (const comm of snapshot.communities) {
        saveCommunityRoles(
          comm.id,
          snapshot.roles.filter((r) => r.communityId === comm.id),
        );
        saveCommunityMembers(
          comm.id,
          snapshot.members.filter((m) => m.communityId === comm.id),
        );
      }
    } catch {}
  }

  discover(): Community[] {
    return getDiscoverCommunities();
  }
}

export const communityRepo: CommunityRepository = new LocalStorageCommunityRepo();
