export const serverUrl: string = import.meta.env.VITE_LUDRA_SERVER ?? "ws://127.0.0.1:8080/ws";

const httpBase = serverUrl.replace(/^ws/, "http").replace(/\/ws$/, "");

export function changelogUrl(): string {
  return `${httpBase}/changelog`;
}

export function groupAvatarUrl(groupId: string, avatar: string): string {
  return `${httpBase}/group-avatars/${groupId}?v=${avatar}`;
}

export function avatarUrl(userId: string, avatar: string): string {
  return `${httpBase}/avatars/${userId}?v=${avatar}`;
}

export function animatedAvatar(avatar: string): boolean {
  return avatar.startsWith("a-");
}

export function animationUrl(userId: string, animation: string): string {
  return `${httpBase}/animations/${userId}?v=${animation}`;
}

export function bannerUrl(userId: string, banner: string): string {
  return `${httpBase}/banners/${userId}?v=${banner}`;
}

export function gameArtUrl(gameId: string, art: string): string {
  return `${httpBase}/game-art/${encodeURIComponent(gameId)}/${encodeURIComponent(art)}`;
}

export function gameMediaUrl(gameId: string, kind: "hero" | "shot" | "trailer", index = 0): string {
  return `${httpBase}/game-media/${encodeURIComponent(gameId)}/${kind}/${index}`;
}
