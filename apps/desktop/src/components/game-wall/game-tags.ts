import type { Key } from "@/i18n";

export type GameTagId =
  | "better_than_you"
  | "want_to_teach"
  | "rage_quit"
  | "competitive"
  | "casual"
  | "looking_for_duo"
  | "always_in_call"
  | "tryhard";

export const gameTags: { id: GameTagId; label: Key }[] = [
  { id: "better_than_you", label: "profile.gamesTagBetterThanYou" },
  { id: "want_to_teach", label: "profile.gamesTagWantToTeach" },
  { id: "rage_quit", label: "profile.gamesTagRageQuit" },
  { id: "competitive", label: "profile.gamesTagCompetitive" },
  { id: "casual", label: "profile.gamesTagCasual" },
  { id: "looking_for_duo", label: "profile.gamesTagLookingForDuo" },
  { id: "always_in_call", label: "profile.gamesTagAlwaysInCall" },
  { id: "tryhard", label: "profile.gamesTagTryhard" },
];

const tagById = new Map<string, { id: GameTagId; label: Key }>(gameTags.map((item) => [item.id, item]));

export function gameTagOf(id: string): { id: GameTagId; label: Key } | null {
  return tagById.get(id) ?? null;
}
