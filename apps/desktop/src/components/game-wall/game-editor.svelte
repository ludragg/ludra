<script lang="ts">
  import { t } from "@/i18n";
  import { slide } from "svelte/transition";
  import GameImage from "./game-image.svelte";
  import GameRow, { collapse } from "./game-row.svelte";
  import type { Draft } from "./games";

  let {
    drafts = $bindable(),
    full,
    onadd,
    onphoto,
  }: {
    drafts: Draft[];
    full: boolean;
    onadd: () => void;
    onphoto: (draft: Draft) => void;
  } = $props();
</script>

{#if drafts.some((draft) => draft.achievementsHidden)}
  <p class="game-editor__note game-editor__note--warning">{t("games.achievementsHidden")}</p>
{/if}

<ul class="game-editor__list">
  {#each drafts as draft, index (draft.id)}
    <GameRow
      name={draft.name}
      minutes={draft.playtimeMinutes}
      done={draft.achievementsDone}
      total={draft.achievementsTotal}
    >
      {#snippet image()}
        <button
          type="button"
          class="game-editor__image"
          aria-label={t("games.changePhoto", { name: draft.name })}
          data-tooltip={t("games.changePhoto", { name: draft.name })}
          onclick={() => onphoto(draft)}
        >
          <GameImage src={draft.preview} />
          <span class="game-editor__pencil">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />
            </svg>
          </span>
        </button>
      {/snippet}
      {#snippet action()}
        <button
          type="button"
          class="game-editor__remove"
          aria-label={t("games.remove", { name: draft.name })}
          data-tooltip={t("games.remove", { name: draft.name })}
          onclick={() => drafts.splice(index, 1)}
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v5M14 11v5" />
          </svg>
        </button>
      {/snippet}
    </GameRow>
  {/each}
</ul>

{#if !full}
  <button type="button" class="game-editor__add" in:slide={collapse} onclick={onadd}>+ {t("games.add")}</button>
{/if}

<style>
  .game-editor__list {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .game-editor__note {
    margin: 0;
    padding: 12px 20px 0;
    font-size: var(--hint-font-size);
    color: var(--subtle-color);
  }

  .game-editor__note--warning {
    color: var(--notice-color);
  }

  .game-editor__image {
    position: relative;
    width: 100%;
    height: 100%;
    padding: 0;
    display: block;
    border: 0;
    background: transparent;
  }

  .game-editor__pencil {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    background: rgba(0, 0, 0, 0.45);
    color: #86efac;
    opacity: 0;
  }

  .game-editor__image:hover .game-editor__pencil,
  .game-editor__image:focus-visible .game-editor__pencil {
    opacity: 1;
  }

  .game-editor__pencil svg {
    width: 15px;
    height: 15px;
  }

  .game-editor__remove {
    width: 26px;
    height: 26px;
    padding: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    border: 0;
    border-radius: 7px;
    background: var(--surface-color);
    color: var(--body-color);
  }

  .game-editor__remove:hover {
    background: var(--hover-color);
  }

  .game-editor__remove svg {
    width: 14px;
    height: 14px;
    display: block;
  }

  .game-editor__add {
    display: block;
    width: calc(100% - 40px);
    height: 56px;
    margin: 16px 20px;
    border: 1px dashed var(--hover-color);
    border-radius: 10px;
    background: transparent;
    color: var(--subtle-color);
    font-weight: 600;
  }

  .game-editor__add:hover {
    background: var(--surface-color);
    color: var(--muted-color);
  }
</style>
