<script lang="ts">
  import { Button } from "@/components";
  import Avatar from "@/components/avatar/avatar.svelte";
  import GameCover from "@/components/game-wall/game-cover.svelte";
  import GameDetailsView from "@/components/game-wall/game-details-view.svelte";
  import GameWallEditor from "@/components/game-wall/game-wall-editor.svelte";
  import GameWallView from "@/components/game-wall/game-wall-view.svelte";
  import { isStatsGameId, statsGames, type StatsGameDef, type StatsGameId } from "@/components/game-wall/stats-games";
  import SteamMark from "@/components/steam-mark/steam-mark.svelte";
  import { openExternal } from "@/helpers/external";
  import { pop } from "@/helpers/pop";
  import { formatRecent, toDate } from "@/helpers/time";
  import { t } from "@/i18n";
  import { SteamStatsStatus } from "@/protocol/ludra/v1/models_pb";
  import { ErrorCode } from "@/protocol/ludra/v1/server_pb";
  import { ServerError } from "@/services/client";
  import { chat } from "@/stores/chat.svelte";
  import { profiles } from "@/stores/profiles.svelte";
  import Cs2StatsMaps from "./cs2-stats-maps.svelte";
  import Cs2StatsOverview from "./cs2-stats-overview.svelte";
  import Cs2StatsWeapons from "./cs2-stats-weapons.svelte";

  type DialogTab = "wall" | "stats";
  type Cs2SubTab = "overview" | "weapons" | "maps";
  type SelectedGame = { id: string; name: string };

  let tab = $state<DialogTab>("wall");
  let selectedStatsGame = $state<StatsGameId>("730");
  let cs2SubTab = $state<Cs2SubTab>("overview");
  let editing = $state(false);
  let managingStats = $state(false);
  let savingStatsGames = $state(false);
  let statsSaveError = $state<string | null>(null);
  let gameStack = $state<SelectedGame[]>([]);
  let addingGame = $state(false);
  let addNotice = $state<string | null>(null);
  let copiedLink = $state(false);

  const person = $derived(profiles.statsFor);
  const profile = $derived(person ? profiles.loaded[person.id] : undefined);
  const steam = $derived(profile?.steam);
  const stats = $derived(steam?.cs2);
  const wall = $derived(profile?.gameWall);
  const self = $derived(!!person && person.id === chat.user?.id);
  const myId = $derived(chat.user?.id);
  const myProfile = $derived(myId ? profiles.loaded[myId] : undefined);
  const selectedGame = $derived(gameStack.length > 0 ? gameStack[gameStack.length - 1] : null);

  const user = $derived(
    person
      ? {
          id: person.id,
          username: profile?.user?.username ?? person.username,
          avatar: profile ? (profile.user?.avatar ?? "") : (person.avatar ?? ""),
        }
      : null,
  );

  const hiddenStatsSet = $derived(new Set((wall?.hiddenStatsGames ?? []).filter(isStatsGameId)));

  const availableStatsGames = $derived.by((): StatsGameDef[] => {
    return statsGames.filter((game) => {
      if (game.id === "730") {
        return !!stats;
      }
      return false;
    });
  });

  const visibleStatsGames = $derived.by((): StatsGameDef[] => {
    return availableStatsGames.filter((game) => !hiddenStatsSet.has(game.id));
  });

  const visibleStatsIds = $derived(visibleStatsGames.map((game) => game.id));

  const activeStatsGame = $derived.by((): StatsGameDef | null => {
    return visibleStatsGames.find((game) => game.id === selectedStatsGame) ?? visibleStatsGames[0] ?? null;
  });

  const hasWall = $derived(!!wall?.favorite?.id || (wall?.liked.length ?? 0) > 0);
  const showWallTab = $derived(!!steam && (hasWall || self));
  const showStatsTab = $derived(self ? availableStatsGames.length > 0 : visibleStatsGames.length > 0);

  const hasMetrics = $derived.by(() => {
    if (!stats || stats.status !== SteamStatsStatus.OK) {
      return false;
    }
    return (
      stats.kd !== undefined ||
      stats.headshotPercent !== undefined ||
      stats.matches !== undefined ||
      stats.winPercent !== undefined ||
      stats.hours !== undefined ||
      stats.adr !== undefined
    );
  });

  const hasWeapons = $derived(hasMetrics && (stats?.weapons.length ?? 0) > 0);
  const hasMaps = $derived(hasMetrics && (stats?.maps.length ?? 0) > 0);
  const showCs2SubTabs = $derived(activeStatsGame?.id === "730" && hasMetrics && (hasWeapons || hasMaps));

  const myWall = $derived(myProfile?.gameWall);
  const canAddToProfile = $derived(!!selectedGame && !!myProfile?.steam);
  const alreadyOnMyWall = $derived.by(() => {
    if (!selectedGame || !myWall) {
      return false;
    }
    if (myWall.favorite?.id === selectedGame.id) {
      return true;
    }
    return myWall.liked.some((entry) => entry.id === selectedGame.id);
  });

  const subtitle = $derived.by(() => {
    if (tab === "wall") {
      return t("profile.gamesTitle");
    }
    const label = activeStatsGame?.name ?? t("profile.gamesStatsTitle");
    if (steam?.personaName && steam.personaName !== user?.username) {
      return `${label} — ${steam.personaName}`;
    }
    return label;
  });

  const updated = $derived(stats?.updatedAt ? formatRecent(toDate(stats.updatedAt)) : "");
  const updatedLabel = $derived(
    updated && stats ? t(stats.stale ? "profile.cs2Saved" : "profile.cs2Updated", { time: updated }) : "",
  );

  const notice = $derived.by(() => {
    if (hasMetrics) {
      return null;
    }
    if (!stats) {
      return profiles.failed === person?.id ? t("profile.cs2Unavailable") : t("profile.cs2Loading");
    }
    switch (stats.status) {
      case SteamStatsStatus.LOADING:
      case SteamStatsStatus.UNSPECIFIED:
        return t("profile.cs2Loading");
      case SteamStatsStatus.PRIVATE:
        return t("profile.cs2Private");
      case SteamStatsStatus.NO_GAME:
      case SteamStatsStatus.NO_STATS:
        return t("profile.cs2Empty");
      default:
        return t("profile.cs2Unavailable");
    }
  });

  const showFooter = $derived(
    !selectedGame && tab === "stats" && !!activeStatsGame && ((updatedLabel && hasMetrics) || !!steam?.profileUrl),
  );
  const showTabs = $derived((showWallTab ? 1 : 0) + (showStatsTab ? 1 : 0) > 1);

  $effect(() => {
    void person?.id;
    tab = profiles.gamesTab;
    selectedStatsGame = profiles.gamesStatsId && isStatsGameId(profiles.gamesStatsId) ? profiles.gamesStatsId : "730";
    cs2SubTab = "overview";
    editing = profiles.gamesEditing && self;
    managingStats = false;
    statsSaveError = null;
    gameStack = [];
    addNotice = null;
    copiedLink = false;
  });

  $effect(() => {
    if (selectedGame && myId && !myProfile) {
      void profiles.refresh(myId);
    }
  });

  $effect(() => {
    if (tab === "wall" && !showWallTab && showStatsTab) {
      tab = "stats";
    } else if (tab === "stats" && !showStatsTab && showWallTab) {
      tab = "wall";
    }
    if (cs2SubTab === "weapons" && !hasWeapons) {
      cs2SubTab = "overview";
    } else if (cs2SubTab === "maps" && !hasMaps) {
      cs2SubTab = "overview";
    }
  });

  function selectTab(next: DialogTab) {
    tab = next;
    gameStack = [];
    addNotice = null;
    statsSaveError = null;
    if (next !== "wall") {
      editing = false;
    }
    if (next !== "stats") {
      managingStats = false;
    }
  }

  function openStatsFor(gameId: string) {
    if (isStatsGameId(gameId)) {
      selectedStatsGame = gameId;
    }
    cs2SubTab = "overview";
    managingStats = false;
    selectTab("stats");
  }

  function selectStatsGame(gameId: StatsGameId) {
    selectedStatsGame = gameId;
    cs2SubTab = "overview";
  }

  async function toggleStatsGameVisibility(gameId: StatsGameId) {
    if (!self || savingStatsGames) {
      return;
    }
    const currentHidden = (wall?.hiddenStatsGames ?? []).filter(isStatsGameId);
    const nextHidden = currentHidden.includes(gameId)
      ? currentHidden.filter((id) => id !== gameId)
      : [...currentHidden, gameId];
    savingStatsGames = true;
    statsSaveError = null;
    try {
      const updatedProfile = await chat.setGameWall({
        favorite: wall?.favorite?.id
          ? {
              id: wall.favorite.id,
              name: wall.favorite.name,
              note: wall.favorite.note,
              tags: [...wall.favorite.tags],
            }
          : undefined,
        liked: (wall?.liked ?? []).map((entry) => ({ id: entry.id, name: entry.name })),
        hiddenStatsGames: nextHidden,
      });
      profiles.keep(updatedProfile);
    } catch {
      statsSaveError = t("profile.gamesStatsSaveFailed");
    } finally {
      savingStatsGames = false;
    }
  }

  function openGame(next: SelectedGame) {
    addNotice = null;
    copiedLink = false;
    if (selectedGame?.id === next.id) {
      return;
    }
    gameStack = [...gameStack, next];
  }

  function popGame() {
    addNotice = null;
    copiedLink = false;
    gameStack = gameStack.slice(0, -1);
  }

  async function addSelectedToProfile() {
    if (!selectedGame || !myProfile?.steam || addingGame || alreadyOnMyWall) {
      return;
    }
    const existingLiked = myWall?.liked ?? [];
    if (existingLiked.length >= 8) {
      addNotice = t("profile.gameOverviewAddFull");
      return;
    }
    addingGame = true;
    addNotice = null;
    try {
      const updatedProfile = await chat.setGameWall({
        favorite: myWall?.favorite?.id
          ? {
              id: myWall.favorite.id,
              name: myWall.favorite.name,
              note: myWall.favorite.note,
              tags: [...myWall.favorite.tags],
            }
          : undefined,
        liked: [
          ...existingLiked.map((entry) => ({ id: entry.id, name: entry.name })),
          { id: selectedGame.id, name: selectedGame.name },
        ],
        hiddenStatsGames: [...(myWall?.hiddenStatsGames ?? [])],
      });
      profiles.keep(updatedProfile);
    } catch (err) {
      if (err instanceof ServerError && err.code === ErrorCode.INVALID_REQUEST) {
        addNotice = t("profile.gameOverviewAddNotOwned");
      } else {
        addNotice = t("profile.gameOverviewAddFailed");
      }
    } finally {
      addingGame = false;
    }
  }

  async function copySteamLink() {
    if (!selectedGame) {
      return;
    }
    try {
      await navigator.clipboard.writeText(`https://store.steampowered.com/app/${selectedGame.id}/`);
      copiedLink = true;
      setTimeout(() => {
        copiedLink = false;
      }, 2000);
    } catch {
      copiedLink = false;
    }
  }

  function onkeydown(event: KeyboardEvent) {
    if (event.key === "Escape" && person) {
      event.preventDefault();
      if (selectedGame) {
        popGame();
      } else if (editing) {
        editing = false;
      } else if (managingStats) {
        managingStats = false;
      } else {
        profiles.closeStats();
      }
    }
  }

  function onpointerdown(event: PointerEvent) {
    if (event.target === event.currentTarget) {
      profiles.closeStats();
    }
  }
</script>

<svelte:window {onkeydown} />

{#if person && user}
  <div class="cs2-dialog" role="presentation" transition:pop {onpointerdown}>
    <div
      class="cs2-dialog__card"
      class:cs2-dialog__card--overview={!!selectedGame}
      transition:pop={{ card: true }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="cs2-dialog-title"
      tabindex="-1"
      {@attach (node) => node.focus({ preventScroll: true })}
    >
      <header class="cs2-dialog__header">
        {#if selectedGame}
          <div class="cs2-dialog__overview-left">
            <button
              type="button"
              class="cs2-dialog__icon-btn"
              aria-label={t("profile.gameOverviewBack")}
              data-tooltip={t("profile.gameOverviewBack")}
              onclick={popGame}
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <polyline points="15 18 9 12 15 6" />
              </svg>
            </button>
            <span class="cs2-dialog__mini-cover">
              <GameCover id={selectedGame.id} name={selectedGame.name} compact />
            </span>
            <h2 id="cs2-dialog-title" class="sr-only">{selectedGame.name}</h2>
            <div class="cs2-dialog__tabs" role="tablist" aria-label={selectedGame.name}>
              <button type="button" class="cs2-dialog__tab cs2-dialog__tab--active" role="tab" aria-selected="true">
                {t("profile.gameOverviewTab")}
              </button>
              {#if visibleStatsIds.includes(selectedGame.id as StatsGameId)}
                <button
                  type="button"
                  class="cs2-dialog__tab"
                  role="tab"
                  aria-selected="false"
                  onclick={() => openStatsFor(selectedGame.id)}
                >
                  {t("profile.gamesTabStats")}
                </button>
              {/if}
            </div>
          </div>

          <div class="cs2-dialog__overview-right">
            {#if canAddToProfile}
              {#if alreadyOnMyWall}
                <span class="cs2-dialog__added-pill">
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2.2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    aria-hidden="true"
                  >
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                  <span>{t("profile.gameOverviewInProfile")}</span>
                </span>
              {:else}
                <button type="button" class="cs2-dialog__add-btn" disabled={addingGame} onclick={addSelectedToProfile}>
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2.2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    aria-hidden="true"
                  >
                    <line x1="12" y1="5" x2="12" y2="19" />
                    <line x1="5" y1="12" x2="19" y2="12" />
                  </svg>
                  <span>{t("profile.gameOverviewAddProfile")}</span>
                </button>
              {/if}
            {/if}

            <button
              type="button"
              class="cs2-dialog__icon-btn"
              aria-label={t("profile.gameOverviewCopyLink")}
              data-tooltip={copiedLink ? t("profile.gameOverviewLinkCopied") : t("profile.gameOverviewCopyLink")}
              onclick={copySteamLink}
            >
              {#if copiedLink}
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2.2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              {:else}
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                  <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
                </svg>
              {/if}
            </button>

            <button
              type="button"
              class="cs2-dialog__close cs2-dialog__close--inline"
              aria-label={t("profile.gamesClose")}
              data-tooltip={t("profile.gamesClose")}
              onclick={() => profiles.closeStats()}
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          </div>
        {:else}
          <div class="cs2-dialog__person">
            <Avatar {user} size="small" />
            <div class="cs2-dialog__identity">
              <h2 id="cs2-dialog-title" class="cs2-dialog__name">{user.username}</h2>
              <span class="cs2-dialog__subtitle">{subtitle}</span>
            </div>
          </div>

          {#if showTabs}
            <span class="cs2-dialog__divider" aria-hidden="true"></span>
            <div class="cs2-dialog__tabs" role="tablist" aria-label={t("profile.gamesTitle")}>
              {#if showWallTab}
                <button
                  type="button"
                  class="cs2-dialog__tab"
                  class:cs2-dialog__tab--active={tab === "wall"}
                  role="tab"
                  aria-selected={tab === "wall"}
                  onclick={() => selectTab("wall")}
                >
                  {t("profile.gamesTabWall")}
                </button>
              {/if}
              {#if showStatsTab}
                <button
                  type="button"
                  class="cs2-dialog__tab"
                  class:cs2-dialog__tab--active={tab === "stats"}
                  role="tab"
                  aria-selected={tab === "stats"}
                  onclick={() => selectTab("stats")}
                >
                  {t("profile.gamesTabStats")}
                </button>
              {/if}
            </div>
          {/if}

          <button
            type="button"
            class="cs2-dialog__close"
            aria-label={t("profile.gamesClose")}
            data-tooltip={t("profile.gamesClose")}
            onclick={() => profiles.closeStats()}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        {/if}
      </header>

      <div class="cs2-dialog__body" class:cs2-dialog__body--flush={!!selectedGame}>
        {#if selectedGame}
          <GameDetailsView game={selectedGame} notice={addNotice} onselect={openGame} />
        {:else if tab === "wall"}
          {#if editing && self}
            <GameWallEditor {wall} oncancel={() => (editing = false)} onsaved={() => (editing = false)} />
          {:else}
            <GameWallView
              {wall}
              username={user.username}
              {self}
              statsGameIds={visibleStatsIds}
              onedit={self ? () => (editing = true) : undefined}
              onselect={openGame}
              onopenstats={openStatsFor}
            />
          {/if}
        {:else}
          <div class="cs2-dialog__stats-panel">
            {#if visibleStatsGames.length > 0 || self}
              <div class="cs2-dialog__stats-bar">
                <div class="cs2-dialog__game-pills" role="tablist" aria-label={t("profile.gamesStatsTitle")}>
                  {#each visibleStatsGames as game (game.id)}
                    <button
                      type="button"
                      class="cs2-dialog__game-pill"
                      class:cs2-dialog__game-pill--active={activeStatsGame?.id === game.id}
                      role="tab"
                      aria-selected={activeStatsGame?.id === game.id}
                      onclick={() => selectStatsGame(game.id)}
                    >
                      <span class="cs2-dialog__game-pill-cover">
                        <GameCover id={game.coverId} name={game.name} compact />
                      </span>
                      <span>{game.shortName}</span>
                    </button>
                  {/each}
                </div>

                {#if self && availableStatsGames.length > 0}
                  <button
                    type="button"
                    class="cs2-dialog__manage-btn"
                    class:cs2-dialog__manage-btn--active={managingStats}
                    onclick={() => (managingStats = !managingStats)}
                  >
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      aria-hidden="true"
                    >
                      <line x1="4" y1="7" x2="20" y2="7" />
                      <line x1="4" y1="17" x2="20" y2="17" />
                      <circle cx="9" cy="7" r="2.2" fill="var(--background-color)" />
                      <circle cx="15" cy="17" r="2.2" fill="var(--background-color)" />
                    </svg>
                    <span>{managingStats ? t("profile.gamesStatsDone") : t("profile.gamesStatsChoose")}</span>
                  </button>
                {/if}
              </div>
            {/if}

            {#if self && managingStats}
              <section class="cs2-dialog__picker" aria-label={t("profile.gamesStatsManageTitle")}>
                <div class="cs2-dialog__picker-head">
                  <h3 class="cs2-dialog__picker-title">{t("profile.gamesStatsManageTitle")}</h3>
                  <p class="cs2-dialog__picker-hint">{t("profile.gamesStatsManageHint")}</p>
                </div>
                <ul class="cs2-dialog__picker-list">
                  {#each availableStatsGames as game (game.id)}
                    {@const enabled = !hiddenStatsSet.has(game.id)}
                    <li class="cs2-dialog__picker-row">
                      <span class="cs2-dialog__picker-cover">
                        <GameCover id={game.coverId} name={game.name} compact />
                      </span>
                      <span class="cs2-dialog__picker-name">{game.name}</span>
                      <button
                        type="button"
                        class="cs2-dialog__switch"
                        class:cs2-dialog__switch--on={enabled}
                        role="switch"
                        aria-checked={enabled}
                        aria-label={game.name}
                        disabled={savingStatsGames}
                        onclick={() => toggleStatsGameVisibility(game.id)}
                      >
                        <span class="cs2-dialog__switch-thumb" aria-hidden="true"></span>
                      </button>
                    </li>
                  {/each}
                </ul>
                {#if statsSaveError}
                  <p class="cs2-dialog__picker-error" role="alert">{statsSaveError}</p>
                {/if}
              </section>
            {/if}

            {#if !activeStatsGame}
              {#if !managingStats}
                <div class="cs2-dialog__empty">
                  <p class="cs2-dialog__empty-text">{t("profile.gamesStatsEmptySelf")}</p>
                  {#if self && availableStatsGames.length > 0}
                    <Button size="small" onclick={() => (managingStats = true)}>
                      {t("profile.gamesStatsChoose")}
                    </Button>
                  {/if}
                </div>
              {/if}
            {:else if activeStatsGame.id === "730"}
              {#if showCs2SubTabs}
                <div class="cs2-dialog__subtabs" role="tablist" aria-label={activeStatsGame.name}>
                  <button
                    type="button"
                    class="cs2-dialog__subtab"
                    class:cs2-dialog__subtab--active={cs2SubTab === "overview"}
                    role="tab"
                    aria-selected={cs2SubTab === "overview"}
                    onclick={() => (cs2SubTab = "overview")}
                  >
                    {t("profile.gamesStatsOverview")}
                  </button>
                  {#if hasWeapons}
                    <button
                      type="button"
                      class="cs2-dialog__subtab"
                      class:cs2-dialog__subtab--active={cs2SubTab === "weapons"}
                      role="tab"
                      aria-selected={cs2SubTab === "weapons"}
                      onclick={() => (cs2SubTab = "weapons")}
                    >
                      {t("profile.cs2TabWeapons")}
                    </button>
                  {/if}
                  {#if hasMaps}
                    <button
                      type="button"
                      class="cs2-dialog__subtab"
                      class:cs2-dialog__subtab--active={cs2SubTab === "maps"}
                      role="tab"
                      aria-selected={cs2SubTab === "maps"}
                      onclick={() => (cs2SubTab = "maps")}
                    >
                      {t("profile.cs2TabMaps")}
                    </button>
                  {/if}
                </div>
              {/if}

              {#if stats && hasMetrics}
                {#if cs2SubTab === "weapons"}
                  <Cs2StatsWeapons weapons={stats.weapons} />
                {:else if cs2SubTab === "maps"}
                  <Cs2StatsMaps maps={stats.maps} />
                {:else}
                  <Cs2StatsOverview
                    {stats}
                    onweapons={hasWeapons ? () => (cs2SubTab = "weapons") : undefined}
                    onmaps={hasMaps ? () => (cs2SubTab = "maps") : undefined}
                  />
                {/if}
              {:else if notice}
                <div class="cs2-dialog__empty">
                  <p class="cs2-dialog__empty-text">{notice}</p>
                </div>
              {/if}
            {/if}
          </div>
        {/if}
      </div>

      {#if showFooter}
        <footer class="cs2-dialog__footer">
          {#if updatedLabel && hasMetrics}
            <span
              class="cs2-dialog__updated"
              class:cs2-dialog__updated--stale={stats?.stale}
              data-tooltip={stats?.stale ? t("profile.cs2Stale") : t("profile.cs2LifetimeNote")}
            >
              {updatedLabel}
            </span>
          {:else}
            <span></span>
          {/if}
          {#if steam?.profileUrl}
            <a
              class="cs2-dialog__steam"
              href={steam.profileUrl}
              target="_blank"
              rel="noreferrer"
              onclick={openExternal}
            >
              <SteamMark />
              <span>{t("profile.cs2OpenSteam")}</span>
            </a>
          {/if}
        </footer>
      {/if}
    </div>
  </div>
{/if}

<style>
  .cs2-dialog {
    position: fixed;
    inset: 32px 0 0;
    z-index: 20;
    display: grid;
    place-items: center;
    background: rgba(0, 0, 0, 0.6);
  }

  .cs2-dialog__card {
    width: min(640px, calc(100vw - 48px));
    height: min(464px, calc(100vh - 80px));
    overflow: hidden;
    display: flex;
    flex-direction: column;
    border: 1px solid var(--border-color);
    border-radius: 12px;
    background: var(--background-color);
    box-shadow: 0 16px 48px rgba(0, 0, 0, 0.6);
    outline: 0;
    transition:
      width ease 0.16s,
      height ease 0.16s;
  }

  .cs2-dialog__card--overview {
    width: min(840px, calc(100vw - 48px));
    height: min(660px, calc(100vh - 64px));
  }

  .cs2-dialog__header {
    min-height: 57px;
    flex: none;
    padding: 12px 20px;
    display: flex;
    align-items: center;
    gap: 14px;
    border-bottom: 1px solid var(--border-color);
  }

  .cs2-dialog__overview-left {
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .cs2-dialog__overview-right {
    margin-left: auto;
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .cs2-dialog__mini-cover {
    width: 22px;
    flex: none;
  }

  .cs2-dialog__icon-btn {
    width: 32px;
    height: 32px;
    padding: 0;
    flex: none;
    display: grid;
    place-items: center;
    border: 1px solid var(--border-color);
    border-radius: 6px;
    background: var(--surface-color);
    color: var(--subtle-color);
    transition: all ease 0.1s;
  }

  .cs2-dialog__icon-btn:hover {
    background: var(--active-color);
    border-color: var(--hover-color);
    color: var(--muted-color);
  }

  .cs2-dialog__icon-btn svg {
    width: 15px;
    height: 15px;
  }

  .cs2-dialog__add-btn {
    height: 32px;
    padding: 0 12px;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    border: 1px solid var(--border-color);
    border-radius: 6px;
    background: var(--surface-color);
    color: var(--muted-color);
    font-size: var(--small-font-size);
    font-weight: 600;
    transition:
      background ease 0.1s,
      border-color ease 0.1s;
  }

  .cs2-dialog__add-btn:hover:not(:disabled) {
    background: var(--active-color);
    border-color: var(--hover-color);
  }

  .cs2-dialog__add-btn:disabled {
    opacity: var(--disabled-opacity);
  }

  .cs2-dialog__add-btn svg {
    width: 14px;
    height: 14px;
    flex: none;
  }

  .cs2-dialog__added-pill {
    height: 32px;
    padding: 0 10px;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    border: 1px solid var(--border-color);
    border-radius: 6px;
    background: transparent;
    color: var(--subtle-color);
    font-size: var(--small-font-size);
    font-weight: 600;
  }

  .cs2-dialog__added-pill svg {
    width: 13px;
    height: 13px;
    color: var(--success-color);
  }

  .cs2-dialog__person {
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .cs2-dialog__identity {
    min-width: 0;
    display: flex;
    flex-direction: column;
    line-height: 1.25;
  }

  .cs2-dialog__name {
    margin: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: var(--font-display);
    font-size: 16px;
    font-weight: 600;
    color: var(--muted-color);
  }

  .cs2-dialog__subtitle {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--small-font-size);
    color: var(--subtle-color);
  }

  .cs2-dialog__divider {
    width: 1px;
    height: 20px;
    flex: none;
    background: var(--border-color);
  }

  .cs2-dialog__tabs {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .cs2-dialog__tab {
    height: 32px;
    padding: 0 12px;
    display: flex;
    align-items: center;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--subtle-color);
    font-size: var(--hint-font-size);
    font-weight: 600;
    transition: all ease 0.1s;
  }

  .cs2-dialog__tab:hover {
    background: var(--surface-color);
    color: var(--muted-color);
  }

  .cs2-dialog__tab--active,
  .cs2-dialog__tab--active:hover {
    background: var(--active-color);
    color: var(--muted-color);
  }

  .cs2-dialog__close {
    margin-left: auto;
    width: 32px;
    height: 32px;
    padding: 0;
    flex: none;
    display: grid;
    place-items: center;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--subtle-color);
    transition: all ease 0.1s;
  }

  .cs2-dialog__close--inline {
    margin-left: 0;
  }

  .cs2-dialog__close:hover {
    background: var(--active-color);
    color: var(--muted-color);
  }

  .cs2-dialog__close svg {
    width: 16px;
    height: 16px;
  }

  .cs2-dialog__body {
    min-height: 0;
    flex: 1 1 auto;
    padding: 20px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    background: linear-gradient(0deg, var(--dark-background-color) 50%, var(--background-color));
  }

  .cs2-dialog__body--flush {
    padding: 0;
  }

  .cs2-dialog__empty {
    margin: auto;
    padding: 24px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    text-align: center;
  }

  .cs2-dialog__stats-panel {
    min-height: 100%;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .cs2-dialog__stats-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .cs2-dialog__game-pills {
    min-width: 0;
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
  }

  .cs2-dialog__game-pill {
    height: 30px;
    padding: 0 10px 0 6px;
    display: inline-flex;
    align-items: center;
    gap: 7px;
    border: 1px solid var(--border-color);
    border-radius: 6px;
    background: var(--dark-background-color);
    color: var(--subtle-color);
    font-size: var(--small-font-size);
    font-weight: 600;
    transition:
      background ease 0.1s,
      border-color ease 0.1s,
      color ease 0.1s;
  }

  .cs2-dialog__game-pill:hover {
    background: var(--surface-color);
    color: var(--muted-color);
  }

  .cs2-dialog__game-pill--active,
  .cs2-dialog__game-pill--active:hover {
    background: var(--surface-color);
    border-color: var(--brand-color);
    color: var(--muted-color);
  }

  .cs2-dialog__game-pill-cover {
    width: 16px;
    flex: none;
    display: block;
  }

  .cs2-dialog__manage-btn {
    height: 30px;
    padding: 0 10px;
    flex: none;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    border: 1px solid var(--border-color);
    border-radius: 6px;
    background: transparent;
    color: var(--subtle-color);
    font-size: var(--small-font-size);
    font-weight: 600;
    transition:
      background ease 0.1s,
      border-color ease 0.1s,
      color ease 0.1s;
  }

  .cs2-dialog__manage-btn:hover,
  .cs2-dialog__manage-btn--active {
    background: var(--surface-color);
    border-color: var(--hover-color);
    color: var(--muted-color);
  }

  .cs2-dialog__manage-btn svg {
    width: 14px;
    height: 14px;
    flex: none;
  }

  .cs2-dialog__picker {
    padding: 12px 14px;
    border: 1px solid var(--border-color);
    border-radius: 8px;
    background: var(--dark-background-color);
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .cs2-dialog__picker-head {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .cs2-dialog__picker-title {
    margin: 0;
    font-size: var(--small-font-size);
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--subtle-color);
  }

  .cs2-dialog__picker-hint {
    margin: 0;
    font-size: var(--small-font-size);
    color: var(--subtle-color);
  }

  .cs2-dialog__picker-list {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .cs2-dialog__picker-row {
    padding: 7px 10px;
    display: flex;
    align-items: center;
    gap: 10px;
    border: 1px solid var(--border-color);
    border-radius: 6px;
    background: var(--background-color);
  }

  .cs2-dialog__picker-cover {
    width: 20px;
    flex: none;
    display: block;
  }

  .cs2-dialog__picker-name {
    min-width: 0;
    flex: 1 1 auto;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--hint-font-size);
    font-weight: 500;
    color: var(--muted-color);
  }

  .cs2-dialog__picker-error {
    margin: 0;
    font-size: var(--small-font-size);
    color: var(--danger-color);
  }

  .cs2-dialog__switch {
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

  .cs2-dialog__switch--on {
    background: var(--brand-color);
    border-color: var(--brand-color);
  }

  .cs2-dialog__switch:disabled {
    opacity: var(--disabled-opacity);
  }

  .cs2-dialog__switch-thumb {
    position: absolute;
    top: 2px;
    left: 2px;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: var(--muted-color);
    transition: transform ease 0.12s;
  }

  .cs2-dialog__switch--on .cs2-dialog__switch-thumb {
    transform: translateX(14px);
    background: var(--on-brand-color);
  }

  .cs2-dialog__subtabs {
    display: flex;
    align-items: center;
    gap: 4px;
    padding-bottom: 8px;
    border-bottom: 1px solid var(--border-color);
  }

  .cs2-dialog__subtab {
    height: 28px;
    padding: 0 10px;
    display: inline-flex;
    align-items: center;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--subtle-color);
    font-size: var(--small-font-size);
    font-weight: 600;
    transition:
      background ease 0.1s,
      color ease 0.1s;
  }

  .cs2-dialog__subtab:hover {
    background: var(--surface-color);
    color: var(--muted-color);
  }

  .cs2-dialog__subtab--active,
  .cs2-dialog__subtab--active:hover {
    background: var(--active-color);
    color: var(--muted-color);
  }

  .cs2-dialog__empty-text {
    margin: 0;
    max-width: 300px;
    font-size: var(--hint-font-size);
    color: var(--subtle-color);
    line-height: 1.5;
  }

  .cs2-dialog__footer {
    flex: none;
    padding: 10px 20px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    border-top: 1px solid var(--border-color);
    background: var(--dark-background-color);
  }

  .cs2-dialog__updated {
    font-size: var(--small-font-size);
    color: var(--subtle-color);
  }

  .cs2-dialog__updated--stale {
    color: var(--warning-color);
  }

  .cs2-dialog__steam {
    height: 30px;
    padding: 0 10px;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    border: 1px solid var(--border-color);
    border-radius: 6px;
    background: transparent;
    color: var(--muted-color);
    font-size: var(--small-font-size);
    font-weight: 600;
    text-decoration: none;
    transition: background ease 0.1s;
  }

  .cs2-dialog__steam:hover {
    background: var(--active-color);
  }

  .cs2-dialog__steam > :global(svg) {
    width: 14px;
    height: 14px;
    flex: none;
  }
</style>
