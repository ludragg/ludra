export type StatsGameId = "730";

export type StatsGameDef = {
  id: StatsGameId;
  name: string;
  shortName: string;
  provider: "steam";
  coverId: string;
};

export const statsGames: readonly StatsGameDef[] = [
  {
    id: "730",
    name: "Counter-Strike 2",
    shortName: "CS2",
    provider: "steam",
    coverId: "730",
  },
];

export function isStatsGameId(id: string): id is StatsGameId {
  return statsGames.some((game) => game.id === id);
}

export function statsGameOf(id: string): StatsGameDef | null {
  return statsGames.find((game) => game.id === id) ?? null;
}
