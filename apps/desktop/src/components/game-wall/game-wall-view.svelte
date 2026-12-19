<script lang="ts">
  import { Button } from "@/components";
  import { t } from "@/i18n";
  import type { GameWall } from "@/protocol/ludra/v1/models_pb";
  import GameCover from "./game-cover.svelte";
  import GameTagIcon from "./game-tag-icon.svelte";
  import { gameTagOf } from "./game-tags";

  let {
    wall,
    username,
    self = false,
    statsGameIds = [],
    onedit,
    onselect,
    onopenstats,
  }: {
    wall?: GameWall;
    username: string;
    self?: boolean;
    statsGameIds?: readonly string[];
    onedit?: () => void;
    onselect?: (game: { id: string; name: string }) => void;
    onopenstats?: (gameId: string) => void;
  } = $props();

  const favorite = $derived(wall?.favorite?.id ? wall.favorite : null);
  const liked = $derived(wall?.liked ?? []);
  const empty = $derived(!favorite && liked.length === 0);
  const statsSet = $derived(new Set(statsGameIds));
  const favoriteTags = $derived(
    (favorite?.tags ?? []).map((id) => gameTagOf(id)).filter((item): item is NonNullable<typeof item> => item !== null),
  );
  const likedHeading = $derived(self ? t("profile.gamesLiked") : t("profile.gamesLikedOf", { name: username }));
</script>

{#if empty}
  <div class="game-wall__empty">
    <p class="game-wall__empty-text">{self ? t("profile.gamesEmptySelf") : t("profile.gamesEmptyOther")}</p>
    {#if self && onedit}
      <Button size="small" onclick={onedit}>{t("profile.gamesSetup")}</Button>
    {/if}
  </div>
{:else}
  <div class="game-wall">
    {#if favorite}
      <section class="game-wall__section" aria-label={t("profile.gamesFavorite")}>
        <div class="game-wall__header">
          <h3 class="game-wall__title">{t("profile.gamesFavorite")}</h3>
          {#if self && onedit}
            <button
              type="button"
              class="game-wall__action"
              aria-label={t("profile.gamesEdit")}
              data-tooltip={t("profile.gamesEdit")}
              onclick={onedit}
            >
              <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <circle cx="5" cy="12" r="1.8" />
                <circle cx="12" cy="12" r="1.8" />
                <circle cx="19" cy="12" r="1.8" />
              </svg>
            </button>
          {/if}
        </div>

        <div class="game-wall__favorite">
          {#if onselect}
            <button
              type="button"
              class="game-wall__fav-cover game-wall__fav-cover--interactive"
              aria-label={t("profile.gameOverviewOpen", { name: favorite.name })}
              data-tooltip={t("profile.gameOverviewOpen", { name: favorite.name })}
              onclick={() => onselect({ id: favorite.id, name: favorite.name })}
            >
              <GameCover id={favorite.id} name={favorite.name} />
            </button>
          {:else}
            <span class="game-wall__fav-cover" data-tooltip={favorite.name}>
              <GameCover id={favorite.id} name={favorite.name} />
            </span>
          {/if}

          <div class="game-wall__fav-info">
            <div class="game-wall__fav-top">
              {#if onselect}
                <button
                  type="button"
                  class="game-wall__fav-title-btn"
                  onclick={() => onselect({ id: favorite.id, name: favorite.name })}
                >
                  {favorite.name}
                </button>
              {:else}
                <h4 class="game-wall__fav-name">{favorite.name}</h4>
              {/if}
              {#if statsSet.has(favorite.id) && onopenstats}
                <button
                  type="button"
                  class="game-wall__stats-pill"
                  aria-label={t("profile.gamesStatsViewGame", { name: favorite.name })}
                  data-tooltip={t("profile.gamesStatsViewGame", { name: favorite.name })}
                  onclick={() => onopenstats(favorite.id)}
                >
                  <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                    <rect x="2" y="9" width="3" height="5" rx="0.8" />
                    <rect x="6.5" y="5.5" width="3" height="8.5" rx="0.8" />
                    <rect x="11" y="2" width="3" height="12" rx="0.8" />
                  </svg>
                  <span>{t("profile.gamesStatsBadge")}</span>
                </button>
              {/if}
            </div>
            {#if favorite.note}
              <p class="game-wall__quote">
                <svg class="game-wall__quote-mark" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path
                    d="M9.5 7C6.46 7 4 9.46 4 12.5V18h5.5v-5.5H6.8c.28-1.56 1.56-2.7 3.2-2.7V7h-.5Zm9 0c-3.04 0-5.5 2.46-5.5 5.5V18h5.5v-5.5h-2.7c.28-1.56 1.56-2.7 3.2-2.7V7h-.5Z"
                  />
                </svg>
                <span>{favorite.note}</span>
              </p>
            {/if}
            {#if favoriteTags.length > 0}
              <ul class="game-wall__tags">
                {#each favoriteTags as tag (tag.id)}
                  <li class="game-wall__tag">
                    <GameTagIcon id={tag.id} />
                    <span>{t(tag.label)}</span>
                  </li>
                {/each}
              </ul>
            {/if}
          </div>
        </div>
      </section>
    {/if}

    {#if liked.length > 0}
      <section class="game-wall__section" aria-label={likedHeading}>
        <div class="game-wall__header">
          <h3 class="game-wall__title">{likedHeading}</h3>
          {#if self && onedit}
            <button
              type="button"
              class="game-wall__action"
              aria-label={t("profile.gamesEdit")}
              data-tooltip={t("profile.gamesEdit")}
              onclick={onedit}
            >
              <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <circle cx="5" cy="12" r="1.8" />
                <circle cx="12" cy="12" r="1.8" />
                <circle cx="19" cy="12" r="1.8" />
              </svg>
            </button>
          {/if}
        </div>

        <ul class="game-wall__grid">
          {#each liked as game (game.id)}
            <li class="game-wall__item">
              {#if onselect}
                <button
                  type="button"
                  class="game-wall__tile game-wall__tile--interactive"
                  aria-label={t("profile.gameOverviewOpen", { name: game.name })}
                  data-tooltip={game.name}
                  onclick={() => onselect({ id: game.id, name: game.name })}
                >
                  <GameCover id={game.id} name={game.name} />
                </button>
              {:else}
                <span class="game-wall__tile" data-tooltip={game.name}>
                  <GameCover id={game.id} name={game.name} />
                </span>
              {/if}
              {#if statsSet.has(game.id) && onopenstats}
                <button
                  type="button"
                  class="game-wall__tile-stats"
                  aria-label={t("profile.gamesStatsViewGame", { name: game.name })}
                  data-tooltip={t("profile.gamesStatsViewGame", { name: game.name })}
                  onclick={() => onopenstats(game.id)}
                >
                  <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                    <rect x="2" y="9" width="3" height="5" rx="0.8" />
                    <rect x="6.5" y="5.5" width="3" height="8.5" rx="0.8" />
                    <rect x="11" y="2" width="3" height="12" rx="0.8" />
                  </svg>
                </button>
              {/if}
            </li>
          {/each}
        </ul>
      </section>
    {/if}
  </div>
{/if}

<style>
  .game-wall {
    flex: 0 0 auto;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .game-wall__empty {
    margin: auto;
    padding: 24px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 14px;
    text-align: center;
  }

  .game-wall__empty-text {
    margin: 0;
    max-width: 320px;
    font-size: var(--hint-font-size);
    color: var(--subtle-color);
    line-height: 1.5;
  }

  .game-wall__section {
    padding: 14px 16px;
    border: 1px solid var(--border-color);
    border-radius: 8px;
    background: var(--dark-background-color);
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .game-wall__header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .game-wall__title {
    margin: 0;
    font-size: var(--small-font-size);
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--subtle-color);
  }

  .game-wall__action {
    width: 26px;
    height: 26px;
    padding: 0;
    display: grid;
    place-items: center;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--subtle-color);
    transition: all ease 0.1s;
  }

  .game-wall__action:hover {
    background: var(--active-color);
    color: var(--muted-color);
  }

  .game-wall__action svg {
    width: 15px;
    height: 15px;
  }

  .game-wall__favorite {
    display: flex;
    align-items: flex-start;
    gap: 16px;
  }

  .game-wall__fav-cover {
    width: 82px;
    flex: none;
    padding: 0;
    border: 0;
    background: transparent;
    display: block;
  }

  .game-wall__fav-cover--interactive:hover > :global(.game-cover) {
    border-color: var(--brand-color);
  }

  .game-wall__fav-info {
    min-width: 0;
    flex: 1 1 auto;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .game-wall__fav-top {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
  }

  .game-wall__fav-name {
    margin: 0;
    font-family: var(--font-display);
    font-size: 16px;
    font-weight: 700;
    line-height: 1.25;
    color: var(--muted-color);
  }

  .game-wall__stats-pill {
    height: 22px;
    padding: 0 8px;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    border: 1px solid var(--border-color);
    border-radius: 6px;
    background: var(--surface-color);
    color: var(--body-color);
    font-size: var(--tiny-font-size);
    font-weight: 600;
    transition:
      background ease 0.1s,
      border-color ease 0.1s,
      color ease 0.1s;
  }

  .game-wall__stats-pill:hover {
    background: var(--active-color);
    border-color: var(--hover-color);
    color: var(--muted-color);
  }

  .game-wall__stats-pill svg {
    width: 11px;
    height: 11px;
    flex: none;
    color: var(--brand-color);
  }

  .game-wall__fav-title-btn {
    width: fit-content;
    padding: 0;
    border: 0;
    background: transparent;
    text-align: left;
    font-family: var(--font-display);
    font-size: 16px;
    font-weight: 700;
    line-height: 1.25;
    color: var(--muted-color);
    transition: color ease 0.1s;
  }

  .game-wall__fav-title-btn:hover {
    color: var(--brand-color);
  }

  .game-wall__quote {
    margin: 0;
    display: flex;
    align-items: flex-start;
    gap: 6px;
    font-size: var(--hint-font-size);
    line-height: 1.45;
    color: var(--subtle-color);
    overflow-wrap: anywhere;
  }

  .game-wall__quote-mark {
    width: 14px;
    height: 14px;
    margin-top: 2px;
    flex: none;
    color: var(--subtle-color);
    opacity: 0.7;
  }

  .game-wall__tags {
    margin: 2px 0 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .game-wall__tag {
    height: 26px;
    padding: 0 9px;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    border: 1px solid var(--border-color);
    border-radius: 6px;
    background: var(--surface-color);
    color: var(--body-color);
    font-size: var(--small-font-size);
    font-weight: 500;
  }

  .game-wall__grid {
    margin: 0;
    padding: 0;
    list-style: none;
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 10px;
  }

  .game-wall__item {
    position: relative;
    min-width: 0;
  }

  .game-wall__tile-stats {
    position: absolute;
    right: 6px;
    bottom: 6px;
    width: 24px;
    height: 24px;
    padding: 0;
    display: grid;
    place-items: center;
    border: 1px solid rgba(255, 255, 255, 0.16);
    border-radius: 6px;
    background: rgba(13, 13, 13, 0.84);
    color: var(--brand-color);
    transition:
      background ease 0.1s,
      border-color ease 0.1s,
      color ease 0.1s;
  }

  .game-wall__tile-stats:hover {
    background: var(--brand-color);
    border-color: var(--brand-color);
    color: var(--on-brand-color);
  }

  .game-wall__tile-stats svg {
    width: 12px;
    height: 12px;
  }

  .game-wall__tile {
    width: 100%;
    padding: 0;
    border: 0;
    background: transparent;
    display: block;
  }

  .game-wall__tile:hover > :global(.game-cover) {
    border-color: var(--hover-color);
  }

  .game-wall__tile--interactive:hover > :global(.game-cover) {
    border-color: var(--brand-color);
  }
</style>
