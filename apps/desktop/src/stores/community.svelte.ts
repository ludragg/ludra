import { ROLE_COLOR_PALETTE, ROLE_PRESETS, type PermissionKey, type RolePresetId } from "@/constants/permissions";
import {
  buildDefaultRoles,
  COMMUNITY_TEMPLATES,
  communityRepo,
  createId,
  createInviteCode,
  sanitizeChannelSlug,
  sanitizeText,
  type AuditAction,
  type AuditLogEntry,
  type Channel,
  type ChannelCategory,
  type ChannelMessage,
  type ChannelOverride,
  type ChannelType,
  type Community,
  type CommunityBanner,
  type CommunityBan,
  type CommunityEvent,
  type CommunityInvite,
  type CommunityMember,
  type CommunityModerationReport,
  type CommunityPrivacy,
  type CommunityRole,
  type CommunityTemplateId,
  type JoinRequest,
  type LfgPost,
} from "@/services/community-repo";
import {
  can as evalCan,
  canActOnMember as evalCanActOnMember,
  canGrantPermission as evalCanGrantPermission,
  canManageRole as evalCanManageRole,
  getDefaultRole,
  getHighestRolePosition,
  isTimedOut,
  type CanOptions,
  type PermissionContext,
} from "@/services/permission-service";

export interface CreateCommunityInput {
  templateId: CommunityTemplateId;
  name: string;
  iconUrl: string;
  banner: CommunityBanner;
  accentColor: string;
  description: string;
  mainGameId: string | null;
  tags: string[];
  privacy: CommunityPrivacy;
  ownerId: string;
  ownerName: string;
}

export interface CommunityToast {
  id: string;
  type: "success" | "info" | "error";
  text: string;
  undoLabel?: string;
  onUndo?: () => void;
}

class CommunityStore {
  communities = $state<Community[]>([]);
  categories = $state<ChannelCategory[]>([]);
  channels = $state<Channel[]>([]);
  roles = $state<CommunityRole[]>([]);
  members = $state<CommunityMember[]>([]);
  overrides = $state<ChannelOverride[]>([]);
  bans = $state<CommunityBan[]>([]);
  invites = $state<CommunityInvite[]>([]);
  events = $state<CommunityEvent[]>([]);
  lfgPosts = $state<LfgPost[]>([]);
  messages = $state<ChannelMessage[]>([]);
  reports = $state<CommunityModerationReport[]>([]);
  joinRequests = $state<JoinRequest[]>([]);
  auditLogs = $state<AuditLogEntry[]>([]);
  order = $state<string[]>([]);
  mutedIds = $state<string[]>([]);
  unreadByChannel = $state<Record<string, number>>({});

  activeCommunityId = $state<string | null>(null);
  activeChannelId = $state<string | null>(null);
  activeView = $state<"channel" | "events" | "music" | "settings">("channel");
  discoverOpen = $state(false);
  createModalOpen = $state(false);
  createModalInitialGameId = $state<string | null>(null);
  createModalInitialCategory = $state<string | null>(null);
  inviteModalCommunityId = $state<string | null>(null);
  joinInviteCode = $state<string | null>(null);
  channelPermissionsModalId = $state<string | null>(null);
  previewRoleId = $state<string | null>(null);
  playingFilterActive = $state(false);
  memberListOpen = $state(true);
  mobileRailOpen = $state(false);
  welcomeBannerByCommunity = $state<Record<string, boolean>>({});
  voiceParticipants = $state<Record<string, string[]>>({});
  toasts = $state<CommunityToast[]>([]);

  #lastSentByUserChannel = new Map<string, number>();
  #remindedEventIds = new Set<string>();
  #reminderTimer: number | undefined;
  #voiceDisconnectListeners = new Set<
    (info: { communityId: string; channelId?: string; userId?: string; reason: string }) => void
  >();

  constructor() {
    const snap = communityRepo.load();
    this.communities = snap.communities;
    this.categories = snap.categories;
    this.channels = snap.channels;
    this.roles = snap.roles;
    this.members = snap.members;
    this.overrides = snap.overrides;
    this.bans = snap.bans;
    this.invites = snap.invites;
    this.events = snap.events;
    this.lfgPosts = snap.lfgPosts;
    this.messages = snap.messages;
    this.reports = snap.reports;
    this.joinRequests = snap.joinRequests;
    this.auditLogs = snap.auditLogs;
    this.order = snap.order;
    this.mutedIds = snap.mutedIds;
    this.unreadByChannel = snap.unreadByChannel;
  }

  onVoiceForceDisconnect(
    listener: (info: { communityId: string; channelId?: string; userId?: string; reason: string }) => void,
  ): () => void {
    this.#voiceDisconnectListeners.add(listener);
    return () => this.#voiceDisconnectListeners.delete(listener);
  }

  #emitVoiceForceDisconnect(info: { communityId: string; channelId?: string; userId?: string; reason: string }) {
    for (const listener of this.#voiceDisconnectListeners) {
      listener(info);
    }
  }

  #persist() {
    communityRepo.save({
      version: 2,
      communities: this.communities,
      categories: this.categories,
      channels: this.channels,
      roles: this.roles,
      members: this.members,
      overrides: this.overrides,
      bans: this.bans,
      invites: this.invites,
      events: this.events,
      lfgPosts: this.lfgPosts,
      messages: this.messages,
      reports: this.reports,
      joinRequests: this.joinRequests,
      auditLogs: this.auditLogs,
      order: this.order,
      mutedIds: this.mutedIds,
      unreadByChannel: this.unreadByChannel,
    });
  }

  #logAudit(communityId: string, actorId: string, action: AuditAction, target: string, details: string) {
    const entry: AuditLogEntry = {
      id: createId("audit"),
      communityId,
      actorId,
      action,
      target,
      details,
      createdAt: Date.now(),
    };
    this.auditLogs = [entry, ...this.auditLogs].slice(0, 300);
  }

  notify(type: CommunityToast["type"], text: string, undo?: { label?: string; action: () => void }) {
    const id = createId("toast");
    this.toasts = [
      ...this.toasts,
      {
        id,
        type,
        text,
        undoLabel: undo ? (undo.label ?? "Desfazer") : undefined,
        onUndo: undo
          ? () => {
              this.toasts = this.toasts.filter((t) => t.id !== id);
              undo.action();
            }
          : undefined,
      },
    ];
    if (typeof window !== "undefined") {
      window.setTimeout(
        () => {
          this.toasts = this.toasts.filter((t) => t.id !== id);
        },
        undo ? 5500 : 3600,
      );
    }
  }

  getPermissionContext(communityId: string): PermissionContext {
    return {
      community: this.communities.find((c) => c.id === communityId),
      roles: this.roles.filter((r) => r.communityId === communityId),
      members: this.members.filter((m) => m.communityId === communityId),
      overrides: this.overrides,
    };
  }

  can(communityId: string, userId: string | null, permission: PermissionKey, options: CanOptions = {}): boolean {
    const usePreview = options.previewRoleId !== undefined ? options.previewRoleId : this.previewRoleId;
    return evalCan(this.getPermissionContext(communityId), userId, permission, {
      ...options,
      previewRoleId: usePreview,
    });
  }

  canReal(communityId: string, userId: string | null, permission: PermissionKey, channelId?: string): boolean {
    return evalCan(this.getPermissionContext(communityId), userId, permission, { channelId, previewRoleId: null });
  }

  canManageRole(communityId: string, actorId: string | null, role: CommunityRole): boolean {
    return evalCanManageRole(this.getPermissionContext(communityId), actorId, role);
  }

  canGrantPermission(communityId: string, actorId: string | null, perm: PermissionKey): boolean {
    return evalCanGrantPermission(this.getPermissionContext(communityId), actorId, perm);
  }

  canActOnMember(communityId: string, actorId: string | null, targetUserId: string): boolean {
    return evalCanActOnMember(this.getPermissionContext(communityId), actorId, targetUserId);
  }

  startEventReminders(getUserId: () => string | null): () => void {
    if (typeof window === "undefined") return () => undefined;
    const check = () => {
      const uid = getUserId();
      if (!uid) return;
      const now = Date.now();
      for (const ev of this.events) {
        if (!ev.attendees.includes(uid)) continue;
        if (this.#remindedEventIds.has(ev.id)) continue;
        const diff = ev.startsAt - now;
        if (diff > 0 && diff <= 15 * 60 * 1000) {
          this.#remindedEventIds.add(ev.id);
          const mins = Math.max(1, Math.round(diff / 60_000));
          this.notify("info", `Lembrete: "${ev.title}" começa em ${mins} min!`);
        }
      }
    };
    check();
    this.#reminderTimer = window.setInterval(check, 30_000);
    return () => window.clearInterval(this.#reminderTimer);
  }

  getOrderedCommunities(userId: string | null): Community[] {
    const mine = userId
      ? this.communities.filter((c) => this.members.some((m) => m.communityId === c.id && m.userId === userId))
      : this.communities;
    const rank = new Map(this.order.map((id, i) => [id, i]));
    return [...mine].sort((a, b) => {
      const ra = rank.has(a.id) ? rank.get(a.id)! : 9999;
      const rb = rank.has(b.id) ? rank.get(b.id)! : 9999;
      return ra - rb || a.createdAt - b.createdAt;
    });
  }

  getCommunityUnread(communityId: string): number {
    if (this.mutedIds.includes(communityId)) return 0;
    return this.channels
      .filter((ch) => ch.communityId === communityId)
      .reduce((sum, ch) => sum + (this.unreadByChannel[ch.id] ?? 0), 0);
  }

  getMember(communityId: string, userId: string | null): CommunityMember | null {
    if (!userId) return null;
    return this.members.find((m) => m.communityId === communityId && m.userId === userId) ?? null;
  }

  openHome() {
    this.activeCommunityId = null;
    this.activeChannelId = null;
    this.discoverOpen = false;
    this.mobileRailOpen = false;
    this.previewRoleId = null;
  }

  openDiscover() {
    this.activeCommunityId = null;
    this.activeChannelId = null;
    this.discoverOpen = true;
    this.mobileRailOpen = false;
    this.previewRoleId = null;
  }

  selectCommunity(communityId: string) {
    this.discoverOpen = false;
    this.activeCommunityId = communityId;
    this.activeView = "channel";
    this.playingFilterActive = false;
    this.mobileRailOpen = false;
    this.previewRoleId = null;

    const commChannels = this.channels
      .filter((ch) => ch.communityId === communityId)
      .sort((a, b) => a.position - b.position);
    const general = commChannels.find((ch) => ch.name === "geral") ?? commChannels[0] ?? null;
    if (general) this.selectChannel(general.id);
    else this.activeChannelId = null;
  }

  selectChannel(channelId: string) {
    this.activeChannelId = channelId;
    this.activeView = "channel";
    if (this.unreadByChannel[channelId]) {
      const next = { ...this.unreadByChannel };
      delete next[channelId];
      this.unreadByChannel = next;
      this.#persist();
    }
  }

  openEvents(communityId?: string) {
    if (communityId) this.activeCommunityId = communityId;
    this.discoverOpen = false;
    this.activeView = "events";
  }

  openMusic(communityId?: string) {
    if (communityId) this.activeCommunityId = communityId;
    this.discoverOpen = false;
    this.activeView = "music";
  }

  openSettings(communityId?: string) {
    if (communityId) this.activeCommunityId = communityId;
    this.discoverOpen = false;
    this.activeView = "settings";
  }

  dismissWelcome(communityId: string) {
    const next = { ...this.welcomeBannerByCommunity };
    delete next[communityId];
    this.welcomeBannerByCommunity = next;
  }

  reorderCommunities(fromId: string, toId: string, userId: string | null) {
    if (fromId === toId) return;
    const ids = this.getOrderedCommunities(userId).map((c) => c.id);
    const fromIdx = ids.indexOf(fromId);
    const toIdx = ids.indexOf(toId);
    if (fromIdx === -1 || toIdx === -1) return;
    ids.splice(fromIdx, 1);
    ids.splice(toIdx, 0, fromId);
    this.order = ids;
    this.#persist();
  }

  markCommunityRead(communityId: string) {
    const next = { ...this.unreadByChannel };
    for (const ch of this.channels) {
      if (ch.communityId === communityId) delete next[ch.id];
    }
    this.unreadByChannel = next;
    this.#persist();
    this.notify("info", "Comunidade marcada como lida.");
  }

  toggleMuteCommunity(communityId: string) {
    if (this.mutedIds.includes(communityId)) {
      this.mutedIds = this.mutedIds.filter((id) => id !== communityId);
      this.notify("info", "Notificações da comunidade reativadas.");
    } else {
      this.mutedIds = [...this.mutedIds, communityId];
      this.notify("info", "Comunidade silenciada.");
    }
    this.#persist();
  }

  async createCommunity(input: CreateCommunityInput): Promise<Community> {
    const name = sanitizeText(input.name, 40);
    if (name.length < 3) {
      throw new Error("O nome da comunidade precisa ter entre 3 e 40 caracteres.");
    }

    const communityId = createId("comm");
    const now = Date.now();
    const template = COMMUNITY_TEMPLATES.find((tpl) => tpl.id === input.templateId) ?? COMMUNITY_TEMPLATES[0];

    const newRoles = buildDefaultRoles(communityId);
    const modRole = newRoles.find((r) => r.name === "Moderador");

    const newCategories: ChannelCategory[] = [];
    const newChannels: Channel[] = [];
    let generalChannelId: string | null = null;
    let lfgChannelId: string | null = null;

    template.categories.forEach((cat, cIdx) => {
      const catId = createId("cat");
      newCategories.push({ id: catId, communityId, name: cat.name, position: cIdx });
      cat.channels.forEach((ch, idx) => {
        const chId = createId("ch");
        newChannels.push({
          id: chId,
          communityId,
          categoryId: catId,
          name: ch.type === "voice" ? ch.name : sanitizeChannelSlug(ch.name) || "geral",
          type: ch.type,
          position: idx,
          isPrivate: false,
          slowModeSeconds: 0,
        });
        if (!generalChannelId && ch.name === "geral") generalChannelId = chId;
        if (!lfgChannelId && ch.type === "lfg") lfgChannelId = chId;
      });
    });

    if (!generalChannelId) {
      const firstText = newChannels.find((ch) => ch.type === "text");
      generalChannelId = firstText?.id ?? newChannels[0]?.id ?? null;
    }

    const seededMembers: CommunityMember[] = [
      { userId: input.ownerId, communityId, roleIds: [], joinedAt: now, nickname: input.ownerName, timeoutUntil: null },
      {
        userId: "peer-1",
        communityId,
        roleIds: modRole ? [modRole.id] : [],
        joinedAt: now - 1000 * 60 * 5,
        nickname: "dexty",
        timeoutUntil: null,
      },
      {
        userId: "peer-2",
        communityId,
        roleIds: [],
        joinedAt: now - 1000 * 60 * 10,
        nickname: "felipe_dev",
        timeoutUntil: null,
      },
      {
        userId: "peer-3",
        communityId,
        roleIds: [],
        joinedAt: now - 1000 * 60 * 15,
        nickname: "gpaschoal01",
        timeoutUntil: null,
      },
      {
        userId: "peer-4",
        communityId,
        roleIds: [],
        joinedAt: now - 1000 * 60 * 20,
        nickname: "ghost_gamer",
        timeoutUntil: null,
      },
    ];

    const community: Community = {
      id: communityId,
      name,
      iconUrl: input.iconUrl,
      banner: input.banner,
      accentColor: input.accentColor || "#8b5cf6",
      description: sanitizeText(input.description, 190),
      mainGameId: input.mainGameId,
      tags: input.tags.slice(0, 5),
      privacy: input.privacy,
      ownerId: input.ownerId,
      createdAt: now,
      memberCount: seededMembers.length,
    };

    const seedMessages: ChannelMessage[] = generalChannelId
      ? [
          {
            id: createId("msg"),
            channelId: generalChannelId,
            authorId: input.ownerId,
            content: `Bem-vindos à comunidade ${community.name}! Use os canais ao lado para conversar e montar grupos.`,
            createdAt: now,
            editedAt: null,
          },
        ]
      : [];

    const seedLfg: LfgPost[] = lfgChannelId
      ? [
          {
            id: createId("lfg"),
            channelId: lfgChannelId,
            communityId,
            authorId: "peer-1",
            gameId: input.mainGameId || "valorant",
            slots: 5,
            joinedUserIds: ["peer-1", "peer-2"],
            scheduleText: "Hoje às 21h",
            notes: "Ranqueada tranquila com comunicação em voz.",
            createdAt: now,
            expiresAt: now + 1000 * 60 * 60 * 3,
          },
        ]
      : [];

    const seedEvent: CommunityEvent = {
      id: createId("ev"),
      communityId,
      title: `Sessão inaugural — ${community.name}`,
      gameId: input.mainGameId || "cs2",
      startsAt: now + 1000 * 60 * 60 * 2,
      description: "Encontro da comunidade para jogar junto e testar as salas.",
      attendees: [input.ownerId, "peer-1"],
      createdBy: input.ownerId,
    };

    const seedRequests: JoinRequest[] =
      input.privacy === "approval"
        ? [
            {
              id: createId("req"),
              communityId,
              userId: "applicant-1",
              username: "lucas_fps",
              message: "Salve! Quero jogar junto com a galera da comunidade.",
              createdAt: now - 60_000,
              status: "pending",
            },
          ]
        : [];

    this.communities = [...this.communities, community];
    this.categories = [...this.categories, ...newCategories];
    this.channels = [...this.channels, ...newChannels];
    this.roles = [...this.roles, ...newRoles];
    this.members = [...this.members, ...seededMembers];
    this.messages = [...this.messages, ...seedMessages];
    this.lfgPosts = [...this.lfgPosts, ...seedLfg];
    this.events = [...this.events, seedEvent];
    this.joinRequests = [...this.joinRequests, ...seedRequests];
    this.order = [...this.order, communityId];
    this.welcomeBannerByCommunity = { ...this.welcomeBannerByCommunity, [communityId]: true };
    this.#persist();

    this.createModalOpen = false;
    this.selectCommunity(communityId);
    if (generalChannelId) this.selectChannel(generalChannelId);
    this.notify("success", "Comunidade criada!");
    return community;
  }

  updateCommunity(
    communityId: string,
    actorId: string,
    patch: Partial<
      Pick<
        Community,
        | "name"
        | "iconUrl"
        | "banner"
        | "accentColor"
        | "description"
        | "mainGameId"
        | "tags"
        | "privacy"
        | "previewChannelId"
      >
    >,
  ): boolean {
    if (!this.canReal(communityId, actorId, "manageCommunity")) {
      this.notify("error", "Sem permissão para editar esta comunidade.");
      return false;
    }
    this.communities = this.communities.map((c) => {
      if (c.id !== communityId) return c;
      const nextName = patch.name !== undefined ? sanitizeText(patch.name, 40) : c.name;
      return {
        ...c,
        ...patch,
        name: nextName.length >= 3 ? nextName : c.name,
        description: patch.description !== undefined ? sanitizeText(patch.description, 190) : c.description,
        tags: patch.tags !== undefined ? patch.tags.slice(0, 5) : c.tags,
      };
    });
    this.#logAudit(
      communityId,
      actorId,
      "community_updated",
      communityId,
      "Atualizou configurações gerais da comunidade.",
    );
    this.#persist();
    return true;
  }

  deleteCommunity(communityId: string, actorId: string): boolean {
    const community = this.communities.find((c) => c.id === communityId);
    if (!community || community.ownerId !== actorId) {
      this.notify("error", "Apenas o Dono pode excluir a comunidade.");
      return false;
    }
    const chIds = new Set(this.channels.filter((ch) => ch.communityId === communityId).map((ch) => ch.id));
    this.communities = this.communities.filter((c) => c.id !== communityId);
    this.categories = this.categories.filter((c) => c.communityId !== communityId);
    this.channels = this.channels.filter((c) => c.communityId !== communityId);
    this.roles = this.roles.filter((r) => r.communityId !== communityId);
    this.members = this.members.filter((m) => m.communityId !== communityId);
    this.overrides = this.overrides.filter((o) => !chIds.has(o.channelId));
    this.bans = this.bans.filter((b) => b.communityId !== communityId);
    this.invites = this.invites.filter((i) => i.communityId !== communityId);
    this.events = this.events.filter((e) => e.communityId !== communityId);
    this.lfgPosts = this.lfgPosts.filter((p) => p.communityId !== communityId);
    this.messages = this.messages.filter((m) => !chIds.has(m.channelId));
    this.joinRequests = this.joinRequests.filter((r) => r.communityId !== communityId);
    this.auditLogs = this.auditLogs.filter((a) => a.communityId !== communityId);
    this.order = this.order.filter((id) => id !== communityId);
    this.mutedIds = this.mutedIds.filter((id) => id !== communityId);
    this.#emitVoiceForceDisconnect({
      communityId,
      reason: `Desconectado da voz: a comunidade "${community.name}" foi excluída.`,
    });
    if (this.activeCommunityId === communityId) this.openHome();
    this.#persist();
    this.notify("info", `Comunidade "${community.name}" excluída.`);
    return true;
  }

  transferOwnership(communityId: string, actorId: string, newOwnerId: string): boolean {
    const community = this.communities.find((c) => c.id === communityId);
    if (!community || community.ownerId !== actorId || actorId === newOwnerId) {
      this.notify("error", "Apenas o Dono pode transferir a posse.");
      return false;
    }
    this.communities = this.communities.map((c) => (c.id === communityId ? { ...c, ownerId: newOwnerId } : c));
    this.#logAudit(communityId, actorId, "ownership_transferred", newOwnerId, "Transferiu a posse da comunidade.");
    this.#persist();
    this.notify("success", "Posse da comunidade transferida!");
    return true;
  }

  leaveCommunity(communityId: string, userId: string): boolean {
    const community = this.communities.find((c) => c.id === communityId);
    if (!community) return false;
    if (community.ownerId === userId) {
      this.notify("error", "Transfira a posse da comunidade antes de sair.");
      return false;
    }
    this.members = this.members.filter((m) => !(m.communityId === communityId && m.userId === userId));
    this.communities = this.communities.map((c) =>
      c.id === communityId ? { ...c, memberCount: Math.max(1, c.memberCount - 1) } : c,
    );
    this.#emitVoiceForceDisconnect({
      communityId,
      userId,
      reason: `Desconectado da voz ao sair de "${community.name}".`,
    });
    if (this.activeCommunityId === communityId) this.openHome();
    this.#persist();
    this.notify("info", `Você saiu de "${community.name}".`);
    return true;
  }

  createRole(communityId: string, actorId: string, presetId: RolePresetId = "blank"): CommunityRole | null {
    if (!this.canReal(communityId, actorId, "manageRoles")) {
      this.notify("error", "Sem permissão para criar cargos.");
      return null;
    }
    const preset = ROLE_PRESETS.find((p) => p.id === presetId) ?? ROLE_PRESETS[4];
    const commRoles = this.roles.filter((r) => r.communityId === communityId);
    const actor = this.getMember(communityId, actorId);
    const actorMaxPos = getHighestRolePosition(
      this.communities.find((c) => c.id === communityId),
      actor,
      commRoles,
    );
    const maxExisting = commRoles.reduce((m, r) => Math.max(m, r.position), 0);
    const position = Number.isFinite(actorMaxPos)
      ? Math.max(1, Math.min(maxExisting + 1, actorMaxPos - 1))
      : maxExisting + 5;

    const safePerms = preset.permissions.filter((p) => this.canGrantPermission(communityId, actorId, p));
    const randomColor = ROLE_COLOR_PALETTE[Math.floor(Math.random() * ROLE_COLOR_PALETTE.length)];

    const role: CommunityRole = {
      id: createId("role"),
      communityId,
      name: presetId === "blank" ? "Novo cargo" : preset.name,
      color: presetId === "blank" ? randomColor : preset.color,
      icon: preset.emoji,
      position,
      permissions: safePerms,
      displaySeparately: preset.displaySeparately,
      mentionable: false,
      isDefault: false,
      isManaged: false,
    };
    this.roles = [...this.roles, role];
    this.#logAudit(communityId, actorId, "role_created", role.name, `Criou o cargo "${role.name}".`);
    this.#persist();
    this.notify("success", `Cargo "${role.name}" criado!`);
    return role;
  }

  updateRole(
    communityId: string,
    actorId: string,
    roleId: string,
    patch: Partial<
      Pick<CommunityRole, "name" | "color" | "icon" | "iconUrl" | "permissions" | "displaySeparately" | "mentionable">
    >,
  ): boolean {
    const target = this.roles.find((r) => r.id === roleId && r.communityId === communityId);
    if (!target) return false;

    if (!this.canManageRole(communityId, actorId, target)) {
      this.notify("error", "Você não pode editar um cargo igual ou acima do seu na hierarquia.");
      return false;
    }

    let nextPerms = target.permissions;
    if (patch.permissions) {
      for (const p of patch.permissions) {
        if (!target.permissions.includes(p) && !this.canGrantPermission(communityId, actorId, p)) {
          this.notify("error", `Você não tem permissão para conceder "${p}".`);
          return false;
        }
      }
      nextPerms = [...patch.permissions];
    }

    const nextName =
      target.isDefault || patch.name === undefined ? target.name : sanitizeText(patch.name, 32) || target.name;

    this.roles = this.roles.map((r) =>
      r.id === roleId
        ? {
            ...r,
            name: nextName,
            color: patch.color !== undefined ? patch.color : r.color,
            icon: patch.icon !== undefined ? patch.icon.slice(0, 8) : r.icon,
            iconUrl: patch.iconUrl !== undefined ? patch.iconUrl : r.iconUrl,
            displaySeparately: target.isDefault ? false : (patch.displaySeparately ?? r.displaySeparately),
            mentionable: patch.mentionable ?? r.mentionable,
            permissions: nextPerms,
          }
        : r,
    );
    this.#logAudit(
      communityId,
      actorId,
      "role_updated",
      nextName,
      `Atualizou aparência/permissões do cargo "${nextName}".`,
    );
    this.#persist();
    return true;
  }

  moveRole(communityId: string, actorId: string, roleId: string, direction: -1 | 1): boolean {
    const sorted = this.roles
      .filter((r) => r.communityId === communityId && !r.isDefault)
      .sort((a, b) => b.position - a.position);
    const idx = sorted.findIndex((r) => r.id === roleId);
    const swapIdx = idx + direction;
    if (idx === -1 || swapIdx < 0 || swapIdx >= sorted.length) return false;
    return this.reorderRoles(communityId, actorId, roleId, sorted[swapIdx].id);
  }

  duplicateRole(communityId: string, actorId: string, roleId: string): CommunityRole | null {
    const src = this.roles.find((r) => r.id === roleId && r.communityId === communityId);
    if (!src || src.isDefault || !this.canManageRole(communityId, actorId, src)) {
      this.notify("error", "Não foi possível duplicar este cargo.");
      return null;
    }
    const safePerms = src.permissions.filter((p) => this.canGrantPermission(communityId, actorId, p));
    const copy: CommunityRole = {
      ...src,
      id: createId("role"),
      name: sanitizeText(`${src.name} (cópia)`, 32),
      position: Math.max(1, src.position - 1),
      permissions: safePerms,
      isDefault: false,
      isManaged: false,
    };
    this.roles = [...this.roles, copy];
    this.#logAudit(communityId, actorId, "role_created", copy.name, `Duplicou o cargo "${src.name}".`);
    this.#persist();
    this.notify("success", `Cargo "${copy.name}" duplicado!`);
    return copy;
  }

  deleteRole(communityId: string, actorId: string, roleId: string): boolean {
    const target = this.roles.find((r) => r.id === roleId && r.communityId === communityId);
    if (!target || target.isDefault || target.isManaged || !this.canManageRole(communityId, actorId, target)) {
      this.notify("error", "Não é possível excluir este cargo.");
      return false;
    }
    this.roles = this.roles.filter((r) => r.id !== roleId);
    this.members = this.members.map((m) =>
      m.communityId === communityId ? { ...m, roleIds: m.roleIds.filter((id) => id !== roleId) } : m,
    );
    this.overrides = this.overrides.filter((o) => !(o.targetType === "role" && o.targetId === roleId));
    this.#logAudit(communityId, actorId, "role_deleted", target.name, `Excluiu o cargo "${target.name}".`);
    this.#persist();
    this.notify("info", `Cargo "${target.name}" excluído.`);
    return true;
  }

  reorderRoles(communityId: string, actorId: string, fromRoleId: string, toRoleId: string): boolean {
    if (fromRoleId === toRoleId) return false;
    const fromRole = this.roles.find((r) => r.id === fromRoleId && r.communityId === communityId);
    const toRole = this.roles.find((r) => r.id === toRoleId && r.communityId === communityId);
    if (!fromRole || !toRole || fromRole.isDefault || toRole.isDefault) return false;
    if (!this.canManageRole(communityId, actorId, fromRole) || !this.canManageRole(communityId, actorId, toRole)) {
      this.notify("error", "Você só pode reordenar cargos abaixo do seu cargo mais alto.");
      return false;
    }
    const sorted = this.roles
      .filter((r) => r.communityId === communityId && !r.isDefault)
      .sort((a, b) => b.position - a.position);
    const fromIdx = sorted.findIndex((r) => r.id === fromRoleId);
    const toIdx = sorted.findIndex((r) => r.id === toRoleId);
    if (fromIdx === -1 || toIdx === -1) return false;
    const [moved] = sorted.splice(fromIdx, 1);
    sorted.splice(toIdx, 0, moved);

    const newPos = new Map<string, number>();
    sorted.forEach((r, idx) => newPos.set(r.id, (sorted.length - idx) * 10));
    this.roles = this.roles.map((r) => (newPos.has(r.id) ? { ...r, position: newPos.get(r.id)! } : r));
    this.#logAudit(communityId, actorId, "role_updated", moved.name, `Alterou hierarquia do cargo "${moved.name}".`);
    this.#persist();
    return true;
  }

  toggleMemberRole(communityId: string, actorId: string, targetUserId: string, roleId: string): boolean {
    const role = this.roles.find((r) => r.id === roleId && r.communityId === communityId);
    const community = this.communities.find((c) => c.id === communityId);
    if (!role || role.isDefault || !community) return false;
    if (community.ownerId === targetUserId && actorId !== community.ownerId) {
      this.notify("error", "Ninguém pode alterar os cargos do Dono.");
      return false;
    }
    if (!this.canManageRole(communityId, actorId, role)) {
      this.notify("error", "Você não pode atribuir/remover um cargo igual ou acima do seu.");
      return false;
    }
    this.members = this.members.map((m) => {
      if (m.communityId !== communityId || m.userId !== targetUserId) return m;
      const has = m.roleIds.includes(roleId);
      return { ...m, roleIds: has ? m.roleIds.filter((id) => id !== roleId) : [...m.roleIds, roleId] };
    });
    this.#logAudit(
      communityId,
      actorId,
      "member_roles_updated",
      targetUserId,
      `Atualizou cargo "${role.name}" do membro.`,
    );
    this.#persist();
    return true;
  }

  createChannel(
    communityId: string,
    actorId: string,
    categoryId: string,
    name: string,
    type: ChannelType,
  ): Channel | null {
    if (!this.canReal(communityId, actorId, "manageChannels")) {
      this.notify("error", "Sem permissão para criar canais.");
      return null;
    }
    const cleanName = type === "voice" ? sanitizeText(name, 32) : sanitizeChannelSlug(name);
    if (!cleanName) {
      this.notify("error", "Informe um nome válido para o canal.");
      return null;
    }
    const siblings = this.channels.filter((ch) => ch.communityId === communityId && ch.categoryId === categoryId);
    const channel: Channel = {
      id: createId("ch"),
      communityId,
      categoryId,
      name: cleanName,
      type,
      position: siblings.length,
      isPrivate: false,
      slowModeSeconds: 0,
    };
    this.channels = [...this.channels, channel];
    this.#logAudit(communityId, actorId, "channel_created", channel.name, `Criou canal "${channel.name}" (${type}).`);
    this.#persist();
    this.selectChannel(channel.id);
    this.notify("success", `Canal "${channel.name}" criado.`);
    return channel;
  }

  renameChannel(communityId: string, actorId: string, channelId: string, newName: string): boolean {
    if (!this.canReal(communityId, actorId, "manageChannels")) {
      this.notify("error", "Sem permissão para renomear canais.");
      return false;
    }
    const target = this.channels.find((ch) => ch.id === channelId && ch.communityId === communityId);
    if (!target) return false;
    const clean = target.type === "voice" ? sanitizeText(newName, 32) : sanitizeChannelSlug(newName);
    if (!clean) return false;
    this.channels = this.channels.map((ch) => (ch.id === channelId ? { ...ch, name: clean } : ch));
    this.#logAudit(communityId, actorId, "channel_updated", clean, `Renomeou canal "${target.name}" para "${clean}".`);
    this.#persist();
    return true;
  }

  moveChannel(communityId: string, actorId: string, channelId: string, direction: -1 | 1): boolean {
    if (!this.canReal(communityId, actorId, "manageChannels")) return false;
    const target = this.channels.find((ch) => ch.id === channelId && ch.communityId === communityId);
    if (!target) return false;
    const siblings = this.channels
      .filter((ch) => ch.communityId === communityId && ch.categoryId === target.categoryId)
      .sort((a, b) => a.position - b.position);
    const idx = siblings.findIndex((s) => s.id === channelId);
    const swapIdx = idx + direction;
    if (idx === -1 || swapIdx < 0 || swapIdx >= siblings.length) return false;
    const other = siblings[swapIdx];
    this.channels = this.channels.map((ch) => {
      if (ch.id === target.id) return { ...ch, position: other.position };
      if (ch.id === other.id) return { ...ch, position: target.position };
      return ch;
    });
    this.#persist();
    return true;
  }

  deleteChannel(communityId: string, actorId: string, channelId: string): boolean {
    if (!this.canReal(communityId, actorId, "manageChannels")) {
      this.notify("error", "Sem permissão para excluir canais.");
      return false;
    }
    const target = this.channels.find((ch) => ch.id === channelId && ch.communityId === communityId);
    const remaining = this.channels.filter((ch) => ch.communityId === communityId && ch.id !== channelId);
    if (!target || remaining.length === 0) {
      this.notify("error", "A comunidade precisa manter pelo menos um canal.");
      return false;
    }
    this.channels = this.channels.filter((ch) => ch.id !== channelId);
    this.messages = this.messages.filter((m) => m.channelId !== channelId);
    this.overrides = this.overrides.filter((o) => o.channelId !== channelId);
    this.#emitVoiceForceDisconnect({
      communityId,
      channelId,
      reason: "Desconectado da voz porque o canal foi excluído.",
    });
    if (this.activeChannelId === channelId) this.selectChannel(remaining[0].id);
    this.#logAudit(communityId, actorId, "channel_deleted", target.name, `Excluiu o canal "${target.name}".`);
    this.#persist();
    this.notify("info", "Canal excluído.");
    return true;
  }

  updateChannelConfig(
    communityId: string,
    actorId: string,
    channelId: string,
    patch: Partial<Pick<Channel, "isPrivate" | "slowModeSeconds" | "userLimit">>,
  ): boolean {
    if (!this.canReal(communityId, actorId, "manageChannels")) {
      this.notify("error", "Sem permissão para configurar este canal.");
      return false;
    }
    const ch = this.channels.find((c) => c.id === channelId && c.communityId === communityId);
    if (!ch) return false;

    this.channels = this.channels.map((c) => (c.id === channelId ? { ...c, ...patch } : c));

    if (patch.isPrivate !== undefined) {
      const defRole = getDefaultRole(this.roles.filter((r) => r.communityId === communityId));
      if (defRole) {
        this.setChannelOverridePermission(
          communityId,
          actorId,
          channelId,
          "role",
          defRole.id,
          "viewChannels",
          patch.isPrivate ? "deny" : "inherit",
          true,
        );
      }
    }

    this.#logAudit(communityId, actorId, "channel_updated", ch.name, `Atualizou limitações do canal "${ch.name}".`);
    this.#persist();
    return true;
  }

  setChannelOverridePermission(
    communityId: string,
    actorId: string,
    channelId: string,
    targetType: "role" | "member",
    targetId: string,
    permission: PermissionKey,
    mode: "allow" | "inherit" | "deny",
    silent = false,
  ): boolean {
    if (!this.canReal(communityId, actorId, "manageChannels")) {
      if (!silent) this.notify("error", "Sem permissão para editar permissões do canal.");
      return false;
    }
    const existing = this.overrides.find(
      (o) => o.channelId === channelId && o.targetType === targetType && o.targetId === targetId,
    );
    const allow = new Set<PermissionKey>(existing?.allow ?? []);
    const deny = new Set<PermissionKey>(existing?.deny ?? []);
    allow.delete(permission);
    deny.delete(permission);
    if (mode === "allow") allow.add(permission);
    if (mode === "deny") deny.add(permission);

    const others = this.overrides.filter(
      (o) => !(o.channelId === channelId && o.targetType === targetType && o.targetId === targetId),
    );
    if (allow.size > 0 || deny.size > 0) {
      this.overrides = [
        ...others,
        { channelId, targetType, targetId, allow: Array.from(allow), deny: Array.from(deny) },
      ];
    } else {
      this.overrides = others;
    }
    if (!silent) {
      this.#logAudit(
        communityId,
        actorId,
        "channel_permissions_updated",
        channelId,
        `Ajustou "${permission}" para ${mode}.`,
      );
      this.#persist();
    }
    return true;
  }

  resetChannelOverrides(communityId: string, actorId: string, channelId: string): boolean {
    if (!this.canReal(communityId, actorId, "manageChannels")) return false;
    this.overrides = this.overrides.filter((o) => o.channelId !== channelId);
    this.channels = this.channels.map((c) =>
      c.id === channelId ? { ...c, isPrivate: false, slowModeSeconds: 0, userLimit: 0 } : c,
    );
    this.#logAudit(
      communityId,
      actorId,
      "channel_permissions_updated",
      channelId,
      "Resetou todas as permissões do canal.",
    );
    this.#persist();
    this.notify("info", "Permissões do canal resetadas.");
    return true;
  }

  applyChannelPreset(
    communityId: string,
    actorId: string,
    channelId: string,
    preset: "announcements" | "readonly" | "voice_limit",
  ) {
    if (!this.canReal(communityId, actorId, "manageChannels")) return;
    const defRole = getDefaultRole(this.roles.filter((r) => r.communityId === communityId));
    if (!defRole) return;
    if (preset === "announcements") {
      this.setChannelOverridePermission(
        communityId,
        actorId,
        channelId,
        "role",
        defRole.id,
        "sendMessages",
        "deny",
        true,
      );
      this.setChannelOverridePermission(
        communityId,
        actorId,
        channelId,
        "role",
        defRole.id,
        "addReactions",
        "allow",
        true,
      );
      this.notify("success", "Predefinição 'Canal de anúncios' aplicada!");
    } else if (preset === "readonly") {
      this.setChannelOverridePermission(
        communityId,
        actorId,
        channelId,
        "role",
        defRole.id,
        "sendMessages",
        "deny",
        true,
      );
      this.setChannelOverridePermission(
        communityId,
        actorId,
        channelId,
        "role",
        defRole.id,
        "addReactions",
        "deny",
        true,
      );
      this.notify("success", "Predefinição 'Somente leitura' aplicada!");
    } else if (preset === "voice_limit") {
      this.channels = this.channels.map((c) => (c.id === channelId ? { ...c, userLimit: 5 } : c));
      this.notify("success", "Limite de 5 vagas aplicado ao canal de voz!");
    }
    this.#logAudit(communityId, actorId, "channel_permissions_updated", channelId, `Aplicou predefinição "${preset}".`);
    this.#persist();
  }

  getSlowModeRemaining(communityId: string, channelId: string, userId: string): number {
    const ch = this.channels.find((c) => c.id === channelId);
    if (!ch?.slowModeSeconds || ch.slowModeSeconds <= 0) return 0;
    if (
      this.canReal(communityId, userId, "manageMessages", channelId) ||
      this.canReal(communityId, userId, "manageChannels", channelId)
    ) {
      return 0;
    }
    const last = this.#lastSentByUserChannel.get(`${userId}:${channelId}`) ?? 0;
    const diff = ch.slowModeSeconds * 1000 - (Date.now() - last);
    return diff > 0 ? Math.ceil(diff / 1000) : 0;
  }

  sendMessage(communityId: string, channelId: string, authorId: string, rawContent: string): ChannelMessage | null {
    const member = this.getMember(communityId, authorId);
    if (isTimedOut(member)) {
      this.notify("error", "Você está em silenciamento temporário (timeout) nesta comunidade.");
      return null;
    }
    if (member?.muted) {
      this.notify("error", "Você está silenciado nesta comunidade.");
      return null;
    }
    if (!this.canReal(communityId, authorId, "sendMessages", channelId)) {
      this.notify("error", "Sem permissão para enviar mensagens neste canal.");
      return null;
    }
    const remaining = this.getSlowModeRemaining(communityId, channelId, authorId);
    if (remaining > 0) {
      this.notify("info", `Modo lento ativo: aguarde ${remaining}s para enviar outra mensagem.`);
      return null;
    }
    const content = sanitizeText(rawContent, 2000);
    if (!content) return null;
    const msg: ChannelMessage = {
      id: createId("msg"),
      channelId,
      authorId,
      content,
      createdAt: Date.now(),
      editedAt: null,
    };
    this.#lastSentByUserChannel.set(`${authorId}:${channelId}`, msg.createdAt);
    this.messages = [...this.messages, msg];
    if (this.activeChannelId !== channelId) {
      this.unreadByChannel = {
        ...this.unreadByChannel,
        [channelId]: (this.unreadByChannel[channelId] ?? 0) + 1,
      };
    }
    this.#persist();
    return msg;
  }

  editMessage(messageId: string, actorId: string, rawContent: string): boolean {
    const content = sanitizeText(rawContent, 2000);
    if (!content) return false;
    const target = this.messages.find((m) => m.id === messageId);
    if (!target || target.authorId !== actorId) return false;
    this.messages = this.messages.map((m) => (m.id === messageId ? { ...m, content, editedAt: Date.now() } : m));
    this.#persist();
    return true;
  }

  deleteMessage(communityId: string, messageId: string, actorId: string): boolean {
    const target = this.messages.find((m) => m.id === messageId);
    if (!target) return false;
    if (target.authorId !== actorId && !this.canReal(communityId, actorId, "manageMessages", target.channelId)) {
      this.notify("error", "Sem permissão para apagar esta mensagem.");
      return false;
    }
    this.messages = this.messages.filter((m) => m.id !== messageId);
    if (target.authorId !== actorId) {
      this.#logAudit(communityId, actorId, "message_deleted", target.authorId, "Apagou mensagem de outro membro.");
    }
    this.#persist();
    return true;
  }

  createLfgPost(input: {
    communityId: string;
    channelId: string;
    authorId: string;
    gameId: string;
    slots: number;
    scheduleText: string;
    notes: string;
    durationMinutes: number;
  }): LfgPost | null {
    if (!this.canReal(input.communityId, input.authorId, "useLfg", input.channelId)) {
      this.notify("error", "Sem permissão para publicar no quadro Procurando grupo.");
      return null;
    }
    const now = Date.now();
    const post: LfgPost = {
      id: createId("lfg"),
      channelId: input.channelId,
      communityId: input.communityId,
      authorId: input.authorId,
      gameId: input.gameId,
      slots: Math.max(2, Math.min(20, input.slots)),
      joinedUserIds: [input.authorId],
      scheduleText: sanitizeText(input.scheduleText, 40) || "Agora",
      notes: sanitizeText(input.notes, 160),
      createdAt: now,
      expiresAt: now + Math.max(15, input.durationMinutes) * 60_000,
    };
    this.lfgPosts = [post, ...this.lfgPosts];
    this.#persist();
    this.notify("success", "Anúncio de grupo publicado!");
    return post;
  }

  toggleLfgJoin(postId: string, userId: string) {
    this.lfgPosts = this.lfgPosts.map((post) => {
      if (post.id !== postId) return post;
      if (post.joinedUserIds.includes(userId)) {
        return { ...post, joinedUserIds: post.joinedUserIds.filter((id) => id !== userId) };
      }
      if (post.joinedUserIds.length >= post.slots) {
        this.notify("info", "Este grupo já está completo.");
        return post;
      }
      return { ...post, joinedUserIds: [...post.joinedUserIds, userId] };
    });
    this.#persist();
  }

  createEvent(input: {
    communityId: string;
    createdBy: string;
    title: string;
    gameId: string | null;
    startsAt: number;
    description: string;
  }): CommunityEvent | null {
    if (
      !this.canReal(input.communityId, input.createdBy, "manageEvents") &&
      !this.canReal(input.communityId, input.createdBy, "sendMessages")
    ) {
      return null;
    }
    const title = sanitizeText(input.title, 60);
    if (!title) return null;
    const ev: CommunityEvent = {
      id: createId("ev"),
      communityId: input.communityId,
      title,
      gameId: input.gameId,
      startsAt: input.startsAt,
      description: sanitizeText(input.description, 240),
      attendees: [input.createdBy],
      createdBy: input.createdBy,
    };
    this.events = [...this.events, ev].sort((a, b) => a.startsAt - b.startsAt);
    this.#persist();
    this.notify("success", "Evento criado!");
    return ev;
  }

  toggleEventRsvp(eventId: string, userId: string) {
    this.events = this.events.map((ev) => {
      if (ev.id !== eventId) return ev;
      const attending = ev.attendees.includes(userId);
      return {
        ...ev,
        attendees: attending ? ev.attendees.filter((id) => id !== userId) : [...ev.attendees, userId],
      };
    });
    this.#persist();
  }

  createInvite(
    communityId: string,
    actorId: string,
    expiresInMs: number | null,
    maxUses: number | null,
  ): CommunityInvite | null {
    if (!this.canReal(communityId, actorId, "createInvite")) {
      this.notify("error", "Sem permissão para criar convites.");
      return null;
    }
    const now = Date.now();
    const invite: CommunityInvite = {
      code: createInviteCode(),
      communityId,
      createdBy: actorId,
      createdAt: now,
      expiresAt: expiresInMs ? now + expiresInMs : null,
      maxUses: maxUses && maxUses > 0 ? maxUses : null,
      uses: 0,
    };
    this.invites = [invite, ...this.invites];
    this.#persist();
    return invite;
  }

  revokeInvite(communityId: string, actorId: string, code: string) {
    if (!this.canReal(communityId, actorId, "manageInvites") && !this.canReal(communityId, actorId, "createInvite")) {
      this.notify("error", "Sem permissão para revogar convites.");
      return;
    }
    this.invites = this.invites.map((inv) => (inv.code === code ? { ...inv, revoked: true } : inv));
    this.#persist();
    this.notify("info", "Convite revogado.");
  }

  validateInvite(
    code: string,
  ): { ok: true; invite: CommunityInvite; community: Community } | { ok: false; error: string } {
    const clean = code.trim().replace(/^.*\/c\//i, "");
    const invite = this.invites.find((inv) => inv.code.toLowerCase() === clean.toLowerCase());
    if (!invite) return { ok: false, error: "Convite não encontrado." };
    if (invite.revoked) return { ok: false, error: "Este convite foi revogado por um moderador." };
    if (invite.expiresAt && Date.now() > invite.expiresAt) return { ok: false, error: "Este convite expirou." };
    if (invite.maxUses && invite.uses >= invite.maxUses) {
      return { ok: false, error: "Este convite atingiu o limite máximo de usos." };
    }
    const community = this.communities.find((c) => c.id === invite.communityId);
    if (!community) return { ok: false, error: "A comunidade deste convite não existe mais." };
    return { ok: true, invite, community };
  }

  joinByInvite(
    code: string,
    userId: string,
    nickname: string,
  ): { ok: true; community: Community } | { ok: false; error: string } {
    const check = this.validateInvite(code);
    if (!check.ok) return check;
    const { invite, community } = check;
    if (this.bans.some((b) => b.communityId === community.id && b.userId === userId)) {
      return { ok: false, error: "Você está banido desta comunidade." };
    }
    const already = this.members.some((m) => m.communityId === community.id && m.userId === userId);
    if (!already) {
      this.members = [
        ...this.members,
        { userId, communityId: community.id, roleIds: [], joinedAt: Date.now(), nickname, timeoutUntil: null },
      ];
      this.communities = this.communities.map((c) =>
        c.id === community.id ? { ...c, memberCount: c.memberCount + 1 } : c,
      );
      this.invites = this.invites.map((inv) => (inv.code === invite.code ? { ...inv, uses: inv.uses + 1 } : inv));
      if (!this.order.includes(community.id)) this.order = [...this.order, community.id];
      this.#persist();
    }
    this.joinInviteCode = null;
    this.selectCommunity(community.id);
    this.notify("success", `Você entrou em "${community.name}"!`);
    return { ok: true, community };
  }

  joinPublicCommunity(publicComm: Community, userId: string, nickname: string) {
    const exists = this.communities.find((c) => c.id === publicComm.id);
    if (!exists) {
      const roles = buildDefaultRoles(publicComm.id);
      const catId = createId("cat");
      const generalId = createId("ch");
      const lfgId = createId("ch");
      const voiceId = createId("ch");
      this.communities = [...this.communities, { ...publicComm, memberCount: publicComm.memberCount + 1 }];
      this.roles = [...this.roles, ...roles];
      this.categories = [...this.categories, { id: catId, communityId: publicComm.id, name: "Canais", position: 0 }];
      this.channels = [
        ...this.channels,
        {
          id: generalId,
          communityId: publicComm.id,
          categoryId: catId,
          name: "geral",
          type: "text",
          position: 0,
          isPrivate: false,
        },
        {
          id: lfgId,
          communityId: publicComm.id,
          categoryId: catId,
          name: "procurando-grupo",
          type: "lfg",
          position: 1,
          isPrivate: false,
        },
        {
          id: voiceId,
          communityId: publicComm.id,
          categoryId: catId,
          name: "Voz Geral",
          type: "voice",
          position: 2,
          isPrivate: false,
        },
      ];
      this.members = [
        ...this.members,
        {
          userId: publicComm.ownerId,
          communityId: publicComm.id,
          roleIds: [],
          joinedAt: publicComm.createdAt,
          nickname: "dexty",
          timeoutUntil: null,
        },
        { userId, communityId: publicComm.id, roleIds: [], joinedAt: Date.now(), nickname, timeoutUntil: null },
      ];
      this.messages = [
        ...this.messages,
        {
          id: createId("msg"),
          channelId: generalId,
          authorId: publicComm.ownerId,
          content: `Bem-vindo à ${publicComm.name}! Sinta-se em casa.`,
          createdAt: Date.now() - 1000 * 60 * 5,
          editedAt: null,
        },
      ];
      this.order = [...this.order, publicComm.id];
    } else if (!this.members.some((m) => m.communityId === publicComm.id && m.userId === userId)) {
      this.members = [
        ...this.members,
        { userId, communityId: publicComm.id, roleIds: [], joinedAt: Date.now(), nickname, timeoutUntil: null },
      ];
      this.communities = this.communities.map((c) =>
        c.id === publicComm.id ? { ...c, memberCount: c.memberCount + 1 } : c,
      );
    }
    this.#persist();
    this.selectCommunity(publicComm.id);
    this.notify("success", `Você entrou em "${publicComm.name}"!`);
  }

  setMemberNickname(communityId: string, actorId: string, targetUserId: string, nickname: string): boolean {
    const isSelf = actorId === targetUserId;
    if (isSelf) {
      if (!this.canReal(communityId, actorId, "changeNickname")) {
        this.notify("error", "Sem permissão para alterar o próprio apelido.");
        return false;
      }
    } else {
      if (
        !this.canReal(communityId, actorId, "manageNicknames") ||
        !this.canActOnMember(communityId, actorId, targetUserId)
      ) {
        this.notify("error", "Sem permissão ou hierarquia para alterar este apelido.");
        return false;
      }
    }
    const clean = sanitizeText(nickname, 32);
    if (!clean) return false;
    this.members = this.members.map((m) =>
      m.communityId === communityId && m.userId === targetUserId ? { ...m, nickname: clean } : m,
    );
    this.#logAudit(communityId, actorId, "member_nickname", targetUserId, `Alterou apelido para "${clean}".`);
    this.#persist();
    this.notify("success", "Apelido atualizado!");
    return true;
  }

  timeoutMember(
    communityId: string,
    actorId: string,
    targetUserId: string,
    durationMs: number,
    reason: string,
  ): boolean {
    if (
      !this.canReal(communityId, actorId, "timeoutMembers") ||
      !this.canActOnMember(communityId, actorId, targetUserId)
    ) {
      this.notify("error", "Sem permissão ou hierarquia para aplicar timeout neste membro.");
      return false;
    }
    const prev = this.getMember(communityId, targetUserId)?.timeoutUntil ?? null;
    const until = Date.now() + durationMs;
    this.members = this.members.map((m) =>
      m.communityId === communityId && m.userId === targetUserId ? { ...m, timeoutUntil: until } : m,
    );
    this.#emitVoiceForceDisconnect({
      communityId,
      userId: targetUserId,
      reason: "Você recebeu um silenciamento temporário (timeout).",
    });
    this.#logAudit(
      communityId,
      actorId,
      "member_timeout",
      targetUserId,
      `Timeout aplicado (${Math.round(durationMs / 60_000)} min): ${sanitizeText(reason, 120) || "Sem motivo"}.`,
    );
    this.#persist();
    this.notify("info", "Timeout aplicado ao membro.", {
      label: "Desfazer",
      action: () => {
        this.members = this.members.map((m) =>
          m.communityId === communityId && m.userId === targetUserId ? { ...m, timeoutUntil: prev } : m,
        );
        this.#persist();
      },
    });
    return true;
  }

  clearTimeout(communityId: string, actorId: string, targetUserId: string): boolean {
    if (
      !this.canReal(communityId, actorId, "timeoutMembers") ||
      !this.canActOnMember(communityId, actorId, targetUserId)
    ) {
      return false;
    }
    this.members = this.members.map((m) =>
      m.communityId === communityId && m.userId === targetUserId ? { ...m, timeoutUntil: null } : m,
    );
    this.#persist();
    this.notify("info", "Timeout removido.");
    return true;
  }

  kickMember(communityId: string, actorId: string, targetUserId: string): boolean {
    if (
      !this.canReal(communityId, actorId, "kickMembers") ||
      !this.canActOnMember(communityId, actorId, targetUserId)
    ) {
      this.notify("error", "Sem permissão ou hierarquia para expulsar este membro.");
      return false;
    }
    this.members = this.members.filter((m) => !(m.communityId === communityId && m.userId === targetUserId));
    this.communities = this.communities.map((c) =>
      c.id === communityId ? { ...c, memberCount: Math.max(1, c.memberCount - 1) } : c,
    );
    this.#emitVoiceForceDisconnect({
      communityId,
      userId: targetUserId,
      reason: "Desconectado da voz porque você foi expulso da comunidade.",
    });
    this.#logAudit(communityId, actorId, "member_kicked", targetUserId, "Expulsou o membro da comunidade.");
    this.#persist();
    this.notify("info", "Membro expulso da comunidade.");
    return true;
  }

  banMember(
    communityId: string,
    actorId: string,
    targetUserId: string,
    reason: string,
    deleteRecentMessages = false,
  ): boolean {
    if (!this.canReal(communityId, actorId, "banMembers") || !this.canActOnMember(communityId, actorId, targetUserId)) {
      this.notify("error", "Sem permissão ou hierarquia para banir este membro.");
      return false;
    }
    const target = this.getMember(communityId, targetUserId);
    this.members = this.members.filter((m) => !(m.communityId === communityId && m.userId === targetUserId));
    this.bans = [
      ...this.bans.filter((b) => !(b.communityId === communityId && b.userId === targetUserId)),
      {
        userId: targetUserId,
        communityId,
        username: target?.nickname ?? targetUserId,
        reason: sanitizeText(reason, 160) || "Violação das regras da comunidade.",
        bannedBy: actorId,
        bannedAt: Date.now(),
      },
    ];
    if (deleteRecentMessages) {
      const chIds = new Set(this.channels.filter((c) => c.communityId === communityId).map((c) => c.id));
      const cutoff = Date.now() - 24 * 3600_000;
      this.messages = this.messages.filter(
        (m) => !(chIds.has(m.channelId) && m.authorId === targetUserId && m.createdAt >= cutoff),
      );
    }
    this.communities = this.communities.map((c) =>
      c.id === communityId ? { ...c, memberCount: Math.max(1, c.memberCount - 1) } : c,
    );
    this.#emitVoiceForceDisconnect({ communityId, userId: targetUserId, reason: "Você foi banido desta comunidade." });
    this.#logAudit(
      communityId,
      actorId,
      "member_banned",
      target?.nickname ?? targetUserId,
      `Baniu: ${reason || "Sem motivo"}.`,
    );
    this.#persist();
    this.notify("info", "Membro banido.");
    return true;
  }

  unbanMember(communityId: string, actorId: string, targetUserId: string): boolean {
    if (!this.canReal(communityId, actorId, "banMembers")) {
      this.notify("error", "Sem permissão para desbanir membros.");
      return false;
    }
    this.bans = this.bans.filter((b) => !(b.communityId === communityId && b.userId === targetUserId));
    this.#logAudit(communityId, actorId, "member_unbanned", targetUserId, "Removeu banimento do usuário.");
    this.#persist();
    this.notify("success", "Usuário desbanido.");
    return true;
  }

  handleJoinRequest(communityId: string, actorId: string, requestId: string, approve: boolean): boolean {
    if (!this.canReal(communityId, actorId, "approveJoinRequests")) {
      this.notify("error", "Sem permissão para gerenciar pedidos de entrada.");
      return false;
    }
    const req = this.joinRequests.find((r) => r.id === requestId && r.communityId === communityId);
    if (!req || req.status !== "pending") return false;
    this.joinRequests = this.joinRequests.map((r) =>
      r.id === requestId ? { ...r, status: approve ? "approved" : "rejected" } : r,
    );
    if (approve && !this.members.some((m) => m.communityId === communityId && m.userId === req.userId)) {
      this.members = [
        ...this.members,
        {
          userId: req.userId,
          communityId,
          roleIds: [],
          joinedAt: Date.now(),
          nickname: req.username,
          timeoutUntil: null,
        },
      ];
      this.communities = this.communities.map((c) =>
        c.id === communityId ? { ...c, memberCount: c.memberCount + 1 } : c,
      );
    }
    this.#logAudit(
      communityId,
      actorId,
      "join_request_handled",
      req.username,
      approve ? "Aprovou pedido de entrada." : "Recusou pedido de entrada.",
    );
    this.#persist();
    this.notify("success", approve ? `${req.username} aprovado na comunidade!` : `Pedido de ${req.username} recusado.`);
    return true;
  }

  toggleMuteMember(communityId: string, actorId: string, targetUserId: string): boolean {
    if (
      !this.canReal(communityId, actorId, "manageMessages") ||
      !this.canActOnMember(communityId, actorId, targetUserId)
    ) {
      this.notify("error", "Sem permissão para silenciar este membro.");
      return false;
    }
    this.members = this.members.map((m) =>
      m.communityId === communityId && m.userId === targetUserId ? { ...m, muted: !m.muted } : m,
    );
    this.#persist();
    this.notify("info", "Status de silenciamento atualizado.");
    return true;
  }

  reportItem(
    communityId: string,
    reporterId: string,
    targetType: "message" | "member",
    targetId: string,
    reason: string,
  ) {
    this.reports = [
      ...this.reports,
      {
        id: createId("rep"),
        communityId,
        targetType,
        targetId,
        reporterId,
        reason: sanitizeText(reason, 200) || "Reportado por um membro.",
        createdAt: Date.now(),
      },
    ];
    this.#persist();
    this.notify("info", "Denúncia registrada para a moderação.");
  }
}

export const communityStore = new CommunityStore();

export function useCommunities(getUserId: () => string | null = () => null) {
  return {
    get list(): Community[] {
      return communityStore.getOrderedCommunities(getUserId());
    },
    get discover(): Community[] {
      return communityRepo.discover();
    },
    get activeId(): string | null {
      return communityStore.activeCommunityId;
    },
  };
}

export function useCommunity(getId: () => string | null) {
  return {
    get community(): Community | null {
      const id = getId();
      return id ? (communityStore.communities.find((c) => c.id === id) ?? null) : null;
    },
    get categories(): ChannelCategory[] {
      const id = getId();
      return id
        ? communityStore.categories.filter((c) => c.communityId === id).sort((a, b) => a.position - b.position)
        : [];
    },
    get channels(): Channel[] {
      const id = getId();
      return id
        ? communityStore.channels.filter((c) => c.communityId === id).sort((a, b) => a.position - b.position)
        : [];
    },
    get roles(): CommunityRole[] {
      const id = getId();
      return id ? communityStore.roles.filter((r) => r.communityId === id).sort((a, b) => b.position - a.position) : [];
    },
    get members(): CommunityMember[] {
      const id = getId();
      return id ? communityStore.members.filter((m) => m.communityId === id) : [];
    },
    get invites(): CommunityInvite[] {
      const id = getId();
      return id ? communityStore.invites.filter((i) => i.communityId === id) : [];
    },
    get events(): CommunityEvent[] {
      const id = getId();
      return id
        ? communityStore.events.filter((e) => e.communityId === id).sort((a, b) => a.startsAt - b.startsAt)
        : [];
    },
    get bans(): CommunityBan[] {
      const id = getId();
      return id ? communityStore.bans.filter((b) => b.communityId === id) : [];
    },
    get joinRequests(): JoinRequest[] {
      const id = getId();
      return id ? communityStore.joinRequests.filter((r) => r.communityId === id && r.status === "pending") : [];
    },
    get auditLogs(): AuditLogEntry[] {
      const id = getId();
      return id ? communityStore.auditLogs.filter((a) => a.communityId === id) : [];
    },
  };
}

export function useChannelMessages(getChannelId: () => string | null) {
  return {
    get list(): ChannelMessage[] {
      const id = getChannelId();
      return id ? communityStore.messages.filter((m) => m.channelId === id) : [];
    },
    get unread(): number {
      const id = getChannelId();
      return id ? (communityStore.unreadByChannel[id] ?? 0) : 0;
    },
  };
}

export function useRoles(getCommunityId: () => string | null) {
  return {
    get list(): CommunityRole[] {
      const id = getCommunityId();
      return id
        ? communityStore.roles
            .filter((r) => r.communityId === id && !r.isManaged)
            .sort((a, b) => b.position - a.position)
        : [];
    },
    get custom(): CommunityRole[] {
      return this.list.filter((r) => !r.isDefault);
    },
    get defaultRole(): CommunityRole | null {
      return this.list.find((r) => r.isDefault) ?? null;
    },
  };
}

export function usePermissions(getCommunityId: () => string | null, getUserId: () => string | null) {
  return {
    can(permission: PermissionKey, channelId?: string): boolean {
      const cid = getCommunityId();
      return cid ? communityStore.can(cid, getUserId(), permission, { channelId }) : false;
    },
    canManageRole(role: CommunityRole): boolean {
      const cid = getCommunityId();
      return cid ? communityStore.canManageRole(cid, getUserId(), role) : false;
    },
    canGrant(permission: PermissionKey): boolean {
      const cid = getCommunityId();
      return cid ? communityStore.canGrantPermission(cid, getUserId(), permission) : false;
    },
    canActOn(targetUserId: string): boolean {
      const cid = getCommunityId();
      return cid ? communityStore.canActOnMember(cid, getUserId(), targetUserId) : false;
    },
  };
}
