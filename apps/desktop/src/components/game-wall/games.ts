import { localeTag, t } from "@/i18n";
import type { ProfileGame } from "@/protocol/ludra/v1/models_pb";
import { gameArtUrl, gameImageUrl } from "@/services/server";

export const maxGames = 3;

export type Draft = {
  id: string;
  name: string;
  art: string;
  preview: string;
  playtimeMinutes: bigint;
  achievementsDone: number;
  achievementsTotal: number;
  achievementsHidden: boolean;
};

export function draftFrom(game: ProfileGame): Draft {
  return {
    id: game.id,
    name: game.name,
    art: game.art,
    preview: game.image ? gameImageUrl(game.image) : gameArtUrl(game.id, "default"),
    playtimeMinutes: game.playtimeMinutes,
    achievementsDone: game.achievementsDone,
    achievementsTotal: game.achievementsTotal,
    achievementsHidden: game.achievementsHidden,
  };
}

export function playtime(minutes: bigint): string {
  const total = Number(minutes);
  if (total === 0) {
    return "";
  }
  if (total < 60) {
    return t("games.minutes", { count: total });
  }
  const hours = Math.floor(total / 60);
  if (hours === 1) {
    return t("games.hour");
  }
  return t("games.hours", { count: hours.toLocaleString(localeTag()) });
}
