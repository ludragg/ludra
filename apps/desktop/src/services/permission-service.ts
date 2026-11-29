import { ALL_PERMISSION_KEYS, TIMEOUT_BLOCKED_PERMISSIONS, type PermissionKey } from "../constants/permissions";

export interface PermissionCommunity {
  id: string;
  ownerId: string;
}

export interface PermissionRole {
  id: string;
  communityId: string;
  name: string;
  color: string;
  icon?: string;
  iconUrl?: string;
  position: number;
  permissions: PermissionKey[];
  displaySeparately: boolean;
  mentionable: boolean;
  isDefault: boolean;
  isManaged: boolean;
}

export interface PermissionMember {
  userId: string;
  communityId: string;
  roleIds: string[];
  nickname: string;
  joinedAt: number;
  timeoutUntil: number | null;
}

export interface ChannelOverride {
  channelId: string;
  targetType: "role" | "member";
  targetId: string;
  allow: PermissionKey[];
  deny: PermissionKey[];
}

export interface PermissionContext {
  community: PermissionCommunity | null | undefined;
  roles: PermissionRole[];
  members: PermissionMember[];
  overrides: ChannelOverride[];
}

export interface CanOptions {
  channelId?: string;

  previewRoleId?: string | null;
  now?: number;
}

export function isOwner(community: PermissionCommunity | null | undefined, userId: string | null | undefined): boolean {
  return Boolean(community && userId && community.ownerId === userId);
}

export function getDefaultRole(roles: PermissionRole[]): PermissionRole | undefined {
  return roles.find((r) => r.isDefault);
}

export function getMemberRoles(member: PermissionMember | null | undefined, roles: PermissionRole[]): PermissionRole[] {
  if (!member) return [];
  const idSet = new Set(member.roleIds);
  return roles.filter((r) => r.isDefault || idSet.has(r.id)).sort((a, b) => b.position - a.position);
}

export function getHighestRolePosition(
  community: PermissionCommunity | null | undefined,
  member: PermissionMember | null | undefined,
  roles: PermissionRole[],
): number {
  if (!community || !member) return -1;
  if (community.ownerId === member.userId) return Number.POSITIVE_INFINITY;
  const memberRoles = getMemberRoles(member, roles);
  if (memberRoles.length === 0) return -1;
  return memberRoles[0].position;
}

export function getMemberDisplayRole(
  member: PermissionMember | null | undefined,
  roles: PermissionRole[],
): PermissionRole | null {
  const list = getMemberRoles(member, roles);
  return list.find((r) => r.displaySeparately && !r.isDefault) ?? null;
}

export function getMemberEffectiveColor(
  member: PermissionMember | null | undefined,
  roles: PermissionRole[],
): string | null {
  const list = getMemberRoles(member, roles);
  const colored = list.find((r) => !r.isDefault && Boolean(r.color));
  return colored?.color ?? null;
}

export function isTimedOut(member: PermissionMember | null | undefined, now = Date.now()): boolean {
  return Boolean(member?.timeoutUntil && member.timeoutUntil > now);
}

export function can(
  ctx: PermissionContext,
  userId: string | null | undefined,
  permission: PermissionKey,
  options: CanOptions = {},
): boolean {
  const { community, roles, members, overrides } = ctx;
  if (!community || !userId) return false;

  const now = options.now ?? Date.now();
  const previewRoleId = options.previewRoleId ?? null;

  if (previewRoleId) {
    const defaultRole = getDefaultRole(roles);
    const previewRole = roles.find((r) => r.id === previewRoleId);
    const simulatedRoles = [defaultRole, previewRole].filter((r): r is PermissionRole => Boolean(r));
    const simulatedMember: PermissionMember = {
      userId: "__preview__",
      communityId: community.id,
      roleIds: simulatedRoles.map((r) => r.id),
      nickname: "Prévia",
      joinedAt: 0,
      timeoutUntil: null,
    };
    return evaluateForMember(
      { ...ctx, community: { ...community, ownerId: "__nobody__" } },
      simulatedMember,
      permission,
      options.channelId,
      now,
    );
  }

  if (community.ownerId === userId) return true;

  const member = members.find((m) => m.communityId === community.id && m.userId === userId);
  if (!member) return false;

  return evaluateForMember(ctx, member, permission, options.channelId, now);
}

function evaluateForMember(
  ctx: PermissionContext,
  member: PermissionMember,
  permission: PermissionKey,
  channelId: string | undefined,
  now: number,
): boolean {
  const { roles, overrides } = ctx;
  const defaultRole = getDefaultRole(roles);
  const memberRoles = getMemberRoles(member, roles);

  if (memberRoles.some((r) => r.permissions.includes("administrator"))) {
    return true;
  }

  const effective = new Set<PermissionKey>();
  if (defaultRole) {
    for (const p of defaultRole.permissions) effective.add(p);
  }
  for (const role of memberRoles) {
    for (const p of role.permissions) effective.add(p);
  }

  if (channelId) {
    const chOverrides = overrides.filter((o) => o.channelId === channelId);

    if (defaultRole) {
      const everyoneOv = chOverrides.find((o) => o.targetType === "role" && o.targetId === defaultRole.id);
      if (everyoneOv) {
        for (const p of everyoneOv.deny) effective.delete(p);
        for (const p of everyoneOv.allow) effective.add(p);
      }
    }

    const nonDefaultRoleIds = new Set(memberRoles.filter((r) => !r.isDefault).map((r) => r.id));
    const roleAllow = new Set<PermissionKey>();
    const roleDeny = new Set<PermissionKey>();
    for (const ov of chOverrides) {
      if (ov.targetType === "role" && nonDefaultRoleIds.has(ov.targetId)) {
        for (const p of ov.allow) roleAllow.add(p);
        for (const p of ov.deny) roleDeny.add(p);
      }
    }
    for (const p of roleDeny) {
      if (!roleAllow.has(p)) effective.delete(p);
    }
    for (const p of roleAllow) {
      effective.add(p);
    }

    const memberOv = chOverrides.find((o) => o.targetType === "member" && o.targetId === member.userId);
    if (memberOv) {
      for (const p of memberOv.deny) effective.delete(p);
      for (const p of memberOv.allow) effective.add(p);
    }
  }

  if (isTimedOut(member, now) && TIMEOUT_BLOCKED_PERMISSIONS.has(permission)) {
    return false;
  }

  if (channelId && permission !== "viewChannels" && !effective.has("viewChannels")) {
    return false;
  }

  return effective.has(permission);
}

export function getGrantablePermissions(
  ctx: PermissionContext,
  actorId: string | null | undefined,
): Set<PermissionKey> {
  if (!ctx.community || !actorId) return new Set();
  if (ctx.community.ownerId === actorId) return new Set(ALL_PERMISSION_KEYS);

  const actor = ctx.members.find((m) => m.communityId === ctx.community!.id && m.userId === actorId);
  if (!actor) return new Set();
  const actorRoles = getMemberRoles(actor, ctx.roles);
  if (actorRoles.some((r) => r.permissions.includes("administrator"))) {
    return new Set(ALL_PERMISSION_KEYS);
  }
  const set = new Set<PermissionKey>();
  for (const r of actorRoles) {
    for (const p of r.permissions) set.add(p);
  }
  return set;
}

export function canGrantPermission(
  ctx: PermissionContext,
  actorId: string | null | undefined,
  permission: PermissionKey,
): boolean {
  return getGrantablePermissions(ctx, actorId).has(permission);
}

export function canManageRole(
  ctx: PermissionContext,
  actorId: string | null | undefined,
  targetRole: PermissionRole,
): boolean {
  if (!ctx.community || !actorId) return false;
  if (targetRole.isManaged) return false;
  if (ctx.community.ownerId === actorId) return true;
  if (!can(ctx, actorId, "manageRoles")) return false;
  const actor = ctx.members.find((m) => m.communityId === ctx.community!.id && m.userId === actorId);
  const actorPos = getHighestRolePosition(ctx.community, actor, ctx.roles);
  return actorPos > targetRole.position;
}

export function canActOnMember(
  ctx: PermissionContext,
  actorId: string | null | undefined,
  targetUserId: string,
): boolean {
  if (!ctx.community || !actorId || actorId === targetUserId) return false;
  if (ctx.community.ownerId === targetUserId) return false;
  if (ctx.community.ownerId === actorId) return true;

  const actor = ctx.members.find((m) => m.communityId === ctx.community!.id && m.userId === actorId);
  const target = ctx.members.find((m) => m.communityId === ctx.community!.id && m.userId === targetUserId);
  const actorPos = getHighestRolePosition(ctx.community, actor, ctx.roles);
  const targetPos = getHighestRolePosition(ctx.community, target, ctx.roles);
  return actorPos > targetPos;
}
