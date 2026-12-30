<script lang="ts">
  import { t, type Key } from "@/i18n";
  import type { GameEntry } from "@/protocol/ludra/v1/models_pb";
  import { ErrorCode, GameLibraryStatus } from "@/protocol/ludra/v1/server_pb";
  import { ServerError } from "@/services/client";
  import { gameArtUrl } from "@/services/server";
  import { chat } from "@/stores/chat.svelte";
  import GameImage from "./game-image.svelte";
  import GameStats from "./game-stats.svelte";
  import type { Draft } from "./games";

  let { chosen, onadd }: { chosen: string[]; onadd: (draft: Draft) => void } = $props();

  const delay = 300;
  const problems: Partial<Record<GameLibraryStatus, Key>> = {
    [GameLibraryStatus.NOT_LINKED]: "games.notLinked",
    [GameLibraryStatus.PRIVATE]: "games.private",
    [GameLibraryStatus.UNAVAILABLE]: "games.unavailable",
  };

  let query = $state("");
  let results = $state.raw<GameEntry[] | null>(null);
  let problem = $state<Key | null>(null);

  $effect(() => {
    const wanted = query.trim();
    let stale = false;
    const timer = setTimeout(
      async () => {
        try {
          const reply = await chat.searchGames(wanted);
          if (!stale) {
            results = reply.games;
            problem = problems[reply.status] ?? null;
          }
        } catch (cause) {
          if (!stale) {
            const busy = cause instanceof ServerError && cause.code === ErrorCode.TOO_MANY_REQUESTS;
            problem = busy ? "common.tooManyRequests" : "games.unavailable";
          }
        }
      },
      wanted ? delay : 0,
    );
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  });

  function add(game: GameEntry) {
    onadd({
      id: game.id,
      name: game.name,
      art: "default",
      preview: gameArtUrl(game.id, "default"),
      playtimeMinutes: game.playtimeMinutes,
      achievementsDone: game.achievementsDone,
      achievementsTotal: game.achievementsTotal,
      achievementsHidden: game.achievementsHidden,
    });
  }
</script>

<div class="game-library">
  <input
    class="game-library__search"
    type="text"
    maxlength="64"
    placeholder={t("games.search")}
    aria-label={t("games.search")}
    bind:value={query}
    {@attach (input) => input.focus()}
  />

  <div class="game-library__results">
    {#if problem}
      <p class="game-library__notice">{t(problem)}</p>
    {:else if !results}
      <p class="game-library__notice">{t("games.loading")}</p>
    {:else}
      {#each results as game (game.id)}
        <button type="button" class="game-library__game" disabled={chosen.includes(game.id)} onclick={() => add(game)}>
          <span class="game-library__image"><GameImage src={gameArtUrl(game.id, "default")} /></span>
          <span class="game-library__info">
            <span class="game-library__name">{game.name}</span>
            <GameStats minutes={game.playtimeMinutes} done={game.achievementsDone} total={game.achievementsTotal} />
          </span>
          <span class="game-library__mark">
            {#if chosen.includes(game.id)}
              <svg
                class="game-library__chosen"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2.4"
                stroke-linecap="round"
                stroke-linejoin="round"
                role="img"
                aria-label={t("games.chosen")}
              >
                <path d="M5 12.5l4.5 4.5L19 7.5" />
              </svg>
            {/if}
          </span>
        </button>
      {:else}
        <p class="game-library__notice">{t("games.noResults")}</p>
      {/each}
    {/if}
  </div>
</div>

<style>
  .game-library {
    min-height: 0;
    flex: 1;
    display: flex;
    flex-direction: column;
  }

  .game-library__search {
    height: 38px;
    flex: none;
    margin: 16px 20px 10px;
    padding: 0 14px;
    border: 0;
    border-radius: 19px;
    background: #222;
    color: var(--muted-color);
    font: inherit;
    font-size: var(--hint-font-size);
  }

  .game-library__results {
    min-height: 0;
    flex: 1;
    padding: 0 10px 12px 20px;
    scrollbar-gutter: stable;
    display: flex;
    flex-direction: column;
    gap: 4px;
    overflow-y: auto;
  }

  .game-library__game {
    flex: none;
    padding: 10px;
    display: flex;
    align-items: center;
    gap: 14px;
    border: 0;
    border-radius: 10px;
    background: transparent;
    color: inherit;
    text-align: left;
  }

  .game-library__game:not(:disabled):hover {
    background: var(--surface-color);
  }

  .game-library__game:disabled {
    cursor: default;
  }

  .game-library__image {
    width: 56px;
    height: 56px;
    flex: none;
    overflow: hidden;
    border-radius: 8px;
  }

  .game-library__info {
    min-width: 0;
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .game-library__name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: var(--font-display);
    font-size: var(--body-font-size);
    font-weight: 600;
    color: var(--muted-color);
  }

  .game-library__mark {
    width: 18px;
    flex: none;
  }

  .game-library__chosen {
    width: 18px;
    height: 18px;
    display: block;
    color: var(--brand-color);
  }

  .game-library__notice {
    margin: 0;
    padding: 24px 0;
    text-align: center;
    color: var(--subtle-color);
  }
</style>
