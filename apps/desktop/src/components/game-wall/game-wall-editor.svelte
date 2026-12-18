<script lang="ts">
  import { onDestroy } from "svelte";
  import { Button } from "@/components";
  import { localeTag, t } from "@/i18n";
  import type { GameEntry, GameWall } from "@/protocol/ludra/v1/models_pb";
  import { GameLibraryStatus } from "@/protocol/ludra/v1/server_pb";
  import { chat } from "@/stores/chat.svelte";
  import { profiles } from "@/stores/profiles.svelte";
  import GameCover from "./game-cover.svelte";
  import GameTagIcon from "./game-tag-icon.svelte";
  import { gameTags, type GameTagId } from "./game-tags";
  import { isStatsGameId, statsGames, type StatsGameId } from "./stats-games";

  const maxNote = 140;
  const maxLiked = 8;
  const maxTags = 3;

  let {
    wall,
    oncancel,
    onsaved,
  }: {
    wall?: GameWall;
    oncancel: () => void;
    onsaved: () => void;
  } = $props();

  let favorite = $state<{ id: string; name: string } | null>(null);
  let note = $state("");
  let tags = $state<GameTagId[]>([]);
  let liked = $state<{ id: string; name: string }[]>([]);
  let hiddenStats = $state<StatsGameId[]>([]);

  let libraryStatus = $state<GameLibraryStatus>(GameLibraryStatus.UNSPECIFIED);

  let favQuery = $state("");
  let favResults = $state<GameEntry[]>([]);
  let favOpen = $state(false);
  let favSearching = $state(false);

  let likedQuery = $state("");
  let likedResults = $state<GameEntry[]>([]);
  let likedOpen = $state(false);
  let likedSearching = $state(false);

  let saving = $state(false);
  let error = $state("");

  let favTimer = 0;
  let likedTimer = 0;
  let favSeq = 0;
  let likedSeq = 0;
  let initialized = false;

  const tag = $derived(localeTag());

  const libraryNotice = $derived.by(() => {
    switch (libraryStatus) {
      case GameLibraryStatus.NOT_LINKED:
        return t("profile.gamesLibraryNotLinked");
      case GameLibraryStatus.PRIVATE:
        return t("profile.gamesLibraryPrivate");
      case GameLibraryStatus.UNAVAILABLE:
        return t("profile.gamesLibraryUnavailable");
      default:
        return null;
    }
  });

  $effect(() => {
    if (initialized) {
      return;
    }
    initialized = true;
    favorite = wall?.favorite?.id ? { id: wall.favorite.id, name: wall.favorite.name } : null;
    note = wall?.favorite?.note ?? "";
    tags = (wall?.favorite?.tags ?? []).filter((id): id is GameTagId => gameTags.some((item) => item.id === id));
    liked = (wall?.liked ?? []).map((item) => ({ id: item.id, name: item.name }));
    hiddenStats = (wall?.hiddenStatsGames ?? []).filter(isStatsGameId);
    void preloadLibrary();
  });

  onDestroy(() => {
    window.clearTimeout(favTimer);
    window.clearTimeout(likedTimer);
  });

  async function preloadLibrary() {
    try {
      const reply = await chat.searchGames("");
      libraryStatus = reply.status;
      favResults = reply.games;
      likedResults = reply.games;
    } catch {
      libraryStatus = GameLibraryStatus.UNAVAILABLE;
    }
  }

  function formatHours(minutes: bigint): string {
    if (minutes <= 0n) {
      return "";
    }
    const hours = Number(minutes) / 60;
    return `${hours.toLocaleString(tag, { maximumFractionDigits: hours >= 100 ? 0 : 1 })}h`;
  }

  function searchFav(value: string) {
    favQuery = value;
    favOpen = true;
    window.clearTimeout(favTimer);
    const delay = value.trim() ? 150 : 0;
    favTimer = window.setTimeout(async () => {
      const seq = ++favSeq;
      favSearching = true;
      try {
        const reply = await chat.searchGames(value.trim());
        if (seq === favSeq) {
          libraryStatus = reply.status;
          favResults = reply.games;
        }
      } catch {
        if (seq === favSeq) {
          favResults = [];
          libraryStatus = GameLibraryStatus.UNAVAILABLE;
        }
      } finally {
        if (seq === favSeq) {
          favSearching = false;
        }
      }
    }, delay);
  }

  function searchLiked(value: string) {
    likedQuery = value;
    likedOpen = true;
    window.clearTimeout(likedTimer);
    const delay = value.trim() ? 150 : 0;
    likedTimer = window.setTimeout(async () => {
      const seq = ++likedSeq;
      likedSearching = true;
      try {
        const reply = await chat.searchGames(value.trim());
        if (seq === likedSeq) {
          libraryStatus = reply.status;
          likedResults = reply.games;
        }
      } catch {
        if (seq === likedSeq) {
          likedResults = [];
          libraryStatus = GameLibraryStatus.UNAVAILABLE;
        }
      } finally {
        if (seq === likedSeq) {
          likedSearching = false;
        }
      }
    }, delay);
  }

  function pickFavorite(game: GameEntry) {
    favorite = { id: game.id, name: game.name };
    favQuery = "";
    favOpen = false;
  }

  function clearFavorite() {
    favorite = null;
    note = "";
    tags = [];
  }

  function toggleTag(id: GameTagId) {
    if (tags.includes(id)) {
      tags = tags.filter((item) => item !== id);
    } else if (tags.length < maxTags) {
      tags = [...tags, id];
    }
  }

  function addLiked(game: GameEntry) {
    if (liked.length >= maxLiked || liked.some((item) => item.id === game.id)) {
      return;
    }
    liked = [...liked, { id: game.id, name: game.name }];
    likedQuery = "";
    likedOpen = false;
  }

  function removeLiked(id: string) {
    liked = liked.filter((item) => item.id !== id);
  }

  function toggleStatsGame(id: StatsGameId) {
    if (hiddenStats.includes(id)) {
      hiddenStats = hiddenStats.filter((item) => item !== id);
    } else {
      hiddenStats = [...hiddenStats, id];
    }
  }

  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (saving) {
      return;
    }
    saving = true;
    error = "";
    try {
      const updated = await chat.setGameWall({
        favorite: favorite
          ? {
              id: favorite.id,
              name: favorite.name,
              note: note.trim(),
              tags,
            }
          : undefined,
        liked,
        hiddenStatsGames: hiddenStats,
      });
      profiles.keep(updated);
      onsaved();
    } catch {
      error = t("profile.gamesSaveFailed");
    } finally {
      saving = false;
    }
  }
</script>

<form class="game-editor" onsubmit={save}>
  {#if libraryNotice}
    <p class="game-editor__notice" role="status">{libraryNotice}</p>
  {/if}

  <section class="game-editor__section">
    <div class="game-editor__head">
      <h3 class="game-editor__title">{t("profile.gamesFavorite")}</h3>
      {#if favorite}
        <button type="button" class="game-editor__link" onclick={clearFavorite}>{t("profile.gamesRemove")}</button>
      {/if}
    </div>

    {#if favorite}
      <div class="game-editor__selected">
        <span class="game-editor__selected-cover">
          <GameCover id={favorite.id} name={favorite.name} compact />
        </span>
        <span class="game-editor__selected-name">{favorite.name}</span>
      </div>

      <label class="game-editor__field">
        <span class="game-editor__label">
          <span>{t("profile.gamesNoteLabel")}</span>
          <span class="game-editor__count">{note.length}/{maxNote}</span>
        </span>
        <input
          class="game-editor__input"
          type="text"
          maxlength={maxNote}
          placeholder={t("profile.gamesNotePlaceholder")}
          bind:value={note}
        />
      </label>

      <div class="game-editor__field">
        <span class="game-editor__label">{t("profile.gamesTagsLabel")}</span>
        <div class="game-editor__tags">
          {#each gameTags as item (item.id)}
            {@const active = tags.includes(item.id)}
            <button
              type="button"
              class="game-editor__tag"
              class:game-editor__tag--active={active}
              disabled={!active && tags.length >= maxTags}
              aria-pressed={active}
              onclick={() => toggleTag(item.id)}
            >
              <GameTagIcon id={item.id} />
              <span>{t(item.label)}</span>
            </button>
          {/each}
        </div>
      </div>
    {:else}
      <div class="game-editor__picker">
        <input
          class="game-editor__input"
          type="search"
          placeholder={t("profile.gamesSearchPlaceholder")}
          disabled={!!libraryNotice}
          value={favQuery}
          onfocus={() => searchFav(favQuery)}
          oninput={(event) => searchFav(event.currentTarget.value)}
        />
        {#if favOpen && !libraryNotice}
          <div class="game-editor__results">
            {#if favResults.length > 0}
              {#each favResults as game (game.id)}
                {@const hours = formatHours(game.playtimeMinutes)}
                <button type="button" class="game-editor__result" onclick={() => pickFavorite(game)}>
                  <span class="game-editor__result-cover"><GameCover id={game.id} name={game.name} compact /></span>
                  <span class="game-editor__result-name">{game.name}</span>
                  {#if hours}
                    <span class="game-editor__result-hours">{hours}</span>
                  {/if}
                </button>
              {/each}
            {:else if !favSearching}
              <span class="game-editor__empty">{t("profile.gamesSearchEmpty")}</span>
            {/if}
          </div>
        {/if}
      </div>
    {/if}
  </section>

  <section class="game-editor__section">
    <div class="game-editor__head">
      <h3 class="game-editor__title">{t("profile.gamesLiked")}</h3>
      <span class="game-editor__count">{t("profile.gamesLikedLimit", { count: liked.length, max: maxLiked })}</span>
    </div>

    {#if liked.length < maxLiked}
      <div class="game-editor__picker">
        <input
          class="game-editor__input"
          type="search"
          placeholder={t("profile.gamesSearchPlaceholder")}
          disabled={!!libraryNotice}
          value={likedQuery}
          onfocus={() => searchLiked(likedQuery)}
          oninput={(event) => searchLiked(event.currentTarget.value)}
        />
        {#if likedOpen && !libraryNotice}
          <div class="game-editor__results">
            {#each likedResults.filter((item) => !liked.some((picked) => picked.id === item.id)) as game (game.id)}
              {@const hours = formatHours(game.playtimeMinutes)}
              <button type="button" class="game-editor__result" onclick={() => addLiked(game)}>
                <span class="game-editor__result-cover"><GameCover id={game.id} name={game.name} compact /></span>
                <span class="game-editor__result-name">{game.name}</span>
                {#if hours}
                  <span class="game-editor__result-hours">{hours}</span>
                {/if}
              </button>
            {:else}
              {#if !likedSearching}
                <span class="game-editor__empty">{t("profile.gamesSearchEmpty")}</span>
              {/if}
            {/each}
          </div>
        {/if}
      </div>
    {/if}

    {#if liked.length > 0}
      <ul class="game-editor__grid">
        {#each liked as game (game.id)}
          <li class="game-editor__slot" data-tooltip={game.name}>
            <GameCover id={game.id} name={game.name} />
            <button
              type="button"
              class="game-editor__remove"
              aria-label={t("profile.gamesRemove")}
              data-tooltip={t("profile.gamesRemove")}
              onclick={() => removeLiked(game.id)}
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2.4"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          </li>
        {/each}
      </ul>
    {/if}
  </section>

  <section class="game-editor__section">
    <div class="game-editor__head">
      <h3 class="game-editor__title">{t("profile.gamesStatsEditorTitle")}</h3>
    </div>
    <p class="game-editor__hint">{t("profile.gamesStatsEditorHint")}</p>
    <ul class="game-editor__stats-list">
      {#each statsGames as game (game.id)}
        {@const enabled = !hiddenStats.includes(game.id)}
        <li class="game-editor__stats-row">
          <span class="game-editor__result-cover">
            <GameCover id={game.coverId} name={game.name} compact />
          </span>
          <span class="game-editor__stats-name">{game.name}</span>
          <button
            type="button"
            class="game-editor__toggle"
            class:game-editor__toggle--on={enabled}
            role="switch"
            aria-checked={enabled}
            aria-label={game.name}
            onclick={() => toggleStatsGame(game.id)}
          >
            <span class="game-editor__toggle-thumb" aria-hidden="true"></span>
          </button>
        </li>
      {/each}
    </ul>
  </section>

  {#if error}
    <span class="game-editor__error" role="alert">{error}</span>
  {/if}

  <div class="game-editor__actions">
    <Button theme="outline" size="small" disabled={saving} onclick={oncancel}>{t("profile.gamesCancel")}</Button>
    <Button type="submit" size="small" disabled={saving || (!!libraryNotice && (!!favorite || liked.length > 0))}>
      {saving ? t("profile.gamesSaving") : t("profile.gamesSave")}
    </Button>
  </div>
</form>

<style>
  .game-editor {
    flex: 0 0 auto;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .game-editor__notice {
    margin: 0;
    padding: 10px 12px;
    border: 1px solid var(--border-color);
    border-radius: 8px;
    background: var(--dark-background-color);
    font-size: var(--small-font-size);
    color: var(--subtle-color);
  }

  .game-editor__section {
    padding: 14px 16px;
    border: 1px solid var(--border-color);
    border-radius: 8px;
    background: var(--dark-background-color);
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .game-editor__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .game-editor__title {
    margin: 0;
    font-size: var(--small-font-size);
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--subtle-color);
  }

  .game-editor__link {
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--subtle-color);
    font-size: var(--small-font-size);
    font-weight: 600;
  }

  .game-editor__link:hover {
    color: var(--muted-color);
  }

  .game-editor__selected {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .game-editor__selected-cover {
    width: 32px;
    flex: none;
  }

  .game-editor__selected-name {
    font-family: var(--font-display);
    font-size: var(--body-font-size);
    font-weight: 600;
    color: var(--muted-color);
  }

  .game-editor__field {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .game-editor__label {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
    font-size: var(--small-font-size);
    color: var(--subtle-color);
  }

  .game-editor__count {
    font-size: var(--tiny-font-size);
    color: var(--subtle-color);
    font-variant-numeric: tabular-nums;
  }

  .game-editor__input {
    height: 36px;
    padding: 0 12px;
    border: 1px solid var(--border-color);
    border-radius: 8px;
    background: var(--background-color);
    color: var(--muted-color);
    font-size: var(--hint-font-size);
    outline: 0;
    transition: border-color ease 0.1s;
  }

  .game-editor__input:focus {
    border-color: var(--hover-color);
  }

  .game-editor__input:disabled {
    opacity: var(--disabled-opacity);
  }

  .game-editor__tags {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .game-editor__tag {
    height: 28px;
    padding: 0 9px;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    border: 1px solid var(--border-color);
    border-radius: 6px;
    background: transparent;
    color: var(--subtle-color);
    font-size: var(--small-font-size);
    transition: all ease 0.1s;
  }

  .game-editor__tag:hover:not(:disabled) {
    background: var(--surface-color);
    color: var(--muted-color);
  }

  .game-editor__tag--active,
  .game-editor__tag--active:hover {
    border-color: var(--brand-color);
    background: var(--active-color);
    color: var(--muted-color);
  }

  .game-editor__tag:disabled {
    opacity: var(--disabled-opacity);
  }

  .game-editor__picker {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .game-editor__results {
    max-height: 156px;
    padding: 4px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 2px;
    border: 1px solid var(--border-color);
    border-radius: 8px;
    background: var(--background-color);
  }

  .game-editor__result {
    padding: 6px 8px;
    display: flex;
    align-items: center;
    gap: 10px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--body-color);
    text-align: left;
    transition: background ease 0.1s;
  }

  .game-editor__result:hover {
    background: var(--active-color);
    color: var(--muted-color);
  }

  .game-editor__result-cover {
    width: 24px;
    flex: none;
  }

  .game-editor__result-name {
    min-width: 0;
    flex: 1 1 auto;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--hint-font-size);
    font-weight: 500;
  }

  .game-editor__result-hours {
    flex: none;
    font-size: var(--tiny-font-size);
    color: var(--subtle-color);
    font-variant-numeric: tabular-nums;
  }

  .game-editor__empty {
    padding: 10px 8px;
    font-size: var(--small-font-size);
    color: var(--subtle-color);
  }

  .game-editor__grid {
    margin: 2px 0 0;
    padding: 0;
    list-style: none;
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 10px;
  }

  .game-editor__slot {
    position: relative;
    min-width: 0;
  }

  .game-editor__remove {
    position: absolute;
    top: 4px;
    right: 4px;
    width: 22px;
    height: 22px;
    padding: 0;
    display: grid;
    place-items: center;
    border: 1px solid var(--border-color);
    border-radius: 6px;
    background: rgba(13, 13, 13, 0.85);
    color: var(--muted-color);
    opacity: 0;
    transition: opacity ease 0.1s;
  }

  .game-editor__slot:hover .game-editor__remove,
  .game-editor__remove:focus-visible {
    opacity: 1;
  }

  .game-editor__remove svg {
    width: 12px;
    height: 12px;
  }

  .game-editor__error {
    font-size: var(--small-font-size);
    color: var(--error-color);
  }

  .game-editor__actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }

  .game-editor__hint {
    margin: 0;
    font-size: var(--small-font-size);
    color: var(--subtle-color);
  }

  .game-editor__stats-list {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .game-editor__stats-row {
    padding: 6px 8px;
    display: flex;
    align-items: center;
    gap: 10px;
    border: 1px solid var(--border-color);
    border-radius: 6px;
    background: var(--background-color);
  }

  .game-editor__stats-name {
    min-width: 0;
    flex: 1 1 auto;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--hint-font-size);
    font-weight: 500;
    color: var(--muted-color);
  }

  .game-editor__toggle {
    position: relative;
    width: 34px;
    height: 20px;
    padding: 0;
    flex: none;
    border: 1px solid var(--border-color);
    border-radius: 999px;
    background: var(--surface-color);
    transition:
      background ease 0.12s,
      border-color ease 0.12s;
  }

  .game-editor__toggle--on {
    background: var(--brand-color);
    border-color: var(--brand-color);
  }

  .game-editor__toggle-thumb {
    position: absolute;
    top: 2px;
    left: 2px;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: var(--muted-color);
    transition: transform ease 0.12s;
  }

  .game-editor__toggle--on .game-editor__toggle-thumb {
    transform: translateX(14px);
    background: var(--on-brand-color);
  }
</style>
