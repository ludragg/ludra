<script lang="ts">
  import { cubicOut } from "svelte/easing";
  import { fly } from "svelte/transition";
  import Button from "@/components/button/button.svelte";
  import SteamMark from "@/components/steam-mark/steam-mark.svelte";
  import { openExternal } from "@/helpers/external";
  import { pop } from "@/helpers/pop";
  import { t, type Key } from "@/i18n";
  import { ErrorCode } from "@/protocol/ludra/v1/server_pb";
  import { ServerError } from "@/services/client";
  import { chat } from "@/stores/chat.svelte";
  import { profiles } from "@/stores/profiles.svelte";
  import GameArtPicker from "./game-art-picker.svelte";
  import GameEditor from "./game-editor.svelte";
  import GameLibrary from "./game-library.svelte";
  import GameList from "./game-list.svelte";
  import { draftFrom, maxGames, type Draft } from "./games";

  type View = "list" | "library" | "art";

  const slide = 220;
  const saveProblems: Partial<Record<ErrorCode, Key>> = {
    [ErrorCode.TOO_MANY_REQUESTS]: "common.tooManyRequests",
    [ErrorCode.FORBIDDEN]: "games.notLinked",
    [ErrorCode.NOT_FOUND]: "games.libraryClosed",
    [ErrorCode.INVALID_REQUEST]: "games.notOwned",
    [ErrorCode.UNAVAILABLE]: "games.photoFailed",
  };

  let drafts = $state<Draft[] | null>(null);
  let view = $state<View>("list");
  let forward = $state(true);
  let picked = $state<Draft | null>(null);
  let saving = $state(false);
  let failure = $state<string | null>(null);

  const person = $derived(profiles.gamesFor);
  const profile = $derived(person ? profiles.loaded[person.id] : undefined);
  const self = $derived(!!person && person.id === chat.user?.id);
  const games = $derived(profile?.games ?? []);

  const heading = $derived.by(() => {
    if (view === "art") {
      return t("games.photoOf", { name: picked?.name ?? "" });
    }
    if (view === "library") {
      return t("games.add");
    }
    return self ? t("games.mine") : t("games.of", { name: person?.username ?? "" });
  });

  $effect(() => {
    void person;
    drafts = null;
    view = "list";
    picked = null;
    failure = null;
  });

  $effect(() => {
    if (self && profile && !drafts) {
      drafts = profile.games.map(draftFrom);
    }
  });

  function show(next: View) {
    forward = next !== "list";
    view = next;
  }

  async function save() {
    if (!drafts || saving) {
      return;
    }
    saving = true;
    failure = null;
    try {
      profiles.keep(await chat.setGames(drafts.map(({ id, art }) => ({ id, art }))));
      profiles.closeGames();
    } catch (cause) {
      failure = t((cause instanceof ServerError && saveProblems[cause.code]) || "games.saveFailed");
    } finally {
      saving = false;
    }
  }

  function onkeydown(event: KeyboardEvent) {
    if (person && event.key === "Escape") {
      event.preventDefault();
      if (view === "list") {
        profiles.closeGames();
      } else {
        show("list");
      }
    }
  }

  function onpointerdown(event: PointerEvent) {
    if (event.target === event.currentTarget) {
      profiles.closeGames();
    }
  }
</script>

<svelte:window {onkeydown} />

{#if person}
  <div class="game-wall" role="presentation" transition:pop {onpointerdown}>
    <div class="game-wall__card" transition:pop={{ card: true }} role="dialog" aria-modal="true" aria-label={heading}>
      <header class="game-wall__header">
        <div class="game-wall__heading">
          {#if view !== "list"}
            <button type="button" class="game-wall__button" aria-label={t("games.back")} onclick={() => show("list")}>
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="M15 18l-6-6 6-6" />
              </svg>
            </button>
          {/if}
          <h2 class="game-wall__title">{heading}</h2>
        </div>
        <div class="game-wall__actions">
          {#if profile?.steam?.profileUrl}
            <a
              class="game-wall__visit"
              href={profile.steam.profileUrl}
              target="_blank"
              rel="noreferrer"
              onclick={openExternal}
            >
              <SteamMark />
              {t("games.visitSteam")}
            </a>
          {/if}
          <button
            type="button"
            class="game-wall__button"
            aria-label={t("games.close")}
            onclick={() => profiles.closeGames()}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              aria-hidden="true"
            >
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>
        </div>
      </header>

      <div class="game-wall__body" class:game-wall__body--own={self}>
        {#if view === "list"}
          <div
            class="game-wall__view"
            in:fly={{ x: forward ? "100%" : "-100%", duration: slide, easing: cubicOut, opacity: 1 }}
            out:fly={{ x: forward ? "-100%" : "100%", duration: slide, easing: cubicOut, opacity: 1 }}
          >
            <div class="game-wall__scroll">
              {#if !profile}
                <p class="game-wall__notice">
                  {t(profiles.failed === person.id ? "profile.loadFailed" : "games.loading")}
                </p>
              {:else if self && drafts}
                <GameEditor
                  bind:drafts
                  full={drafts.length >= maxGames}
                  onadd={() => show("library")}
                  onphoto={(draft) => {
                    picked = draft;
                    show("art");
                  }}
                />
              {:else if games.length === 0}
                <p class="game-wall__notice">{t("games.empty")}</p>
              {:else}
                <GameList {games} />
              {/if}
            </div>
            {#if self && drafts}
              <footer class="game-wall__footer">
                {#if failure}
                  <span class="game-wall__error" role="alert">{failure}</span>
                {/if}
                <Button size="small" theme="outline" disabled={saving} onclick={() => profiles.closeGames()}>
                  {t("common.cancel")}
                </Button>
                <Button size="small" disabled={saving} onclick={save}>{t("games.save")}</Button>
              </footer>
            {/if}
          </div>
        {/if}
        {#if view !== "list"}
          <div
            class="game-wall__view"
            in:fly={{ x: "100%", duration: slide, easing: cubicOut, opacity: 1 }}
            out:fly={{ x: "100%", duration: slide, easing: cubicOut, opacity: 1 }}
          >
            {#if view === "art" && picked}
              <GameArtPicker draft={picked} onpick={() => show("list")} />
            {:else if drafts}
              <GameLibrary
                chosen={drafts.map((draft) => draft.id)}
                onadd={(draft) => {
                  drafts?.push(draft);
                  show("list");
                }}
              />
            {/if}
          </div>
        {/if}
      </div>
    </div>
  </div>
{/if}

<style>
  .game-wall {
    position: fixed;
    inset: 32px 0 0;
    z-index: 10;
    padding: 16px;
    display: grid;
    grid-template-rows: minmax(0, 1fr);
    place-items: center;
    background: rgba(0, 0, 0, 0.6);
  }

  .game-wall__card {
    width: min(560px, 100%);
    max-height: 100%;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    border: 1px solid var(--border-color);
    border-radius: 12px;
    background: var(--background-color);
    box-shadow: 0 16px 48px rgba(0, 0, 0, 0.6);
  }

  .game-wall__header {
    height: 56px;
    flex: none;
    padding: 0 12px 0 20px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    border-bottom: 1px solid var(--border-color);
  }

  .game-wall__heading {
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .game-wall__title {
    margin: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: var(--font-display);
    font-size: 17px;
    font-weight: 600;
    color: var(--muted-color);
  }

  .game-wall__actions {
    flex: none;
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .game-wall__visit {
    height: 30px;
    padding: 0 12px;
    display: flex;
    align-items: center;
    gap: 7px;
    border-radius: 8px;
    background: var(--surface-color);
    color: var(--body-color);
    font-size: var(--small-font-size);
    font-weight: 600;
    text-decoration: none;
  }

  .game-wall__visit:hover {
    background: var(--hover-color);
  }

  .game-wall__visit :global(svg) {
    width: 16px;
    height: 16px;
  }

  .game-wall__button {
    width: 30px;
    height: 30px;
    flex: none;
    padding: 0;
    display: grid;
    place-items: center;
    border: 0;
    border-radius: 8px;
    background: var(--surface-color);
    color: var(--body-color);
  }

  .game-wall__button:hover {
    background: var(--hover-color);
  }

  .game-wall__button svg {
    width: 16px;
    height: 16px;
  }

  .game-wall__body {
    min-height: 0;
    display: grid;
    grid-template: minmax(0, 1fr) / minmax(0, 1fr);
    overflow: clip;
  }

  .game-wall__body--own {
    height: 479px;
  }

  .game-wall__view {
    grid-area: 1 / 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }

  .game-wall__scroll {
    min-height: 0;
    flex: 1;
    overflow-y: auto;
  }

  .game-wall__notice {
    margin: 0;
    padding: 32px 20px;
    text-align: center;
    color: var(--subtle-color);
  }

  .game-wall__footer {
    flex: none;
    padding: 14px 20px;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
    border-top: 1px solid var(--border-color);
  }

  .game-wall__error {
    margin-right: auto;
    font-size: var(--small-font-size);
    color: var(--error-color);
  }
</style>
