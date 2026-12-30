<script lang="ts">
  import Spinner from "@/components/spinner/spinner.svelte";
  import { t } from "@/i18n";
  import { gameArtUrl } from "@/services/server";
  import { chat } from "@/stores/chat.svelte";
  import type { Draft } from "./games";

  let { draft, onpick }: { draft: Draft; onpick: () => void } = $props();

  let options = $state.raw<string[] | null>(null);
  let failed = $state(false);
  let broken = $state<string[]>([]);
  const visible = $derived(options?.filter((art) => !broken.includes(art)) ?? []);

  $effect(() => {
    chat.gameArt(draft.id).then(
      (art) => (options = art),
      () => (failed = true),
    );
  });

  function pick(art: string) {
    draft.art = art;
    draft.preview = gameArtUrl(draft.id, art);
    onpick();
  }
</script>

<div class="game-art">
  {#if failed}
    <p class="game-art__notice">{t("games.artFailed")}</p>
  {:else if !options}
    <div class="game-art__notice"><Spinner label={t("games.loading")} /></div>
  {:else if visible.length === 0}
    <p class="game-art__notice">{t("games.noArt")}</p>
  {:else}
    <div class="game-art__grid">
      {#each visible as art, index (art)}
        <button
          type="button"
          class="game-art__option"
          class:game-art__option--selected={draft.art === art}
          aria-label={t("games.photoOption", { index: index + 1 })}
          aria-pressed={draft.art === art}
          onclick={() => pick(art)}
        >
          <img
            src={gameArtUrl(draft.id, art)}
            alt=""
            loading="lazy"
            draggable="false"
            onerror={() => broken.push(art)}
          />
        </button>
      {/each}
    </div>
  {/if}
</div>

<style>
  .game-art {
    min-height: 0;
    flex: 1;
    padding: 16px 20px;
    display: flex;
    flex-direction: column;
    gap: 14px;
    overflow-y: auto;
  }

  .game-art__grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 10px;
  }

  .game-art__option {
    aspect-ratio: 1;
    padding: 0;
    overflow: hidden;
    border: 2px solid transparent;
    border-radius: 10px;
    background: var(--surface-color);
  }

  .game-art__option--selected {
    border-color: var(--brand-color);
  }

  .game-art__option img {
    width: 100%;
    height: 100%;
    display: block;
    object-fit: cover;
  }

  .game-art__notice {
    margin: 0;
    padding: 24px 0;
    display: grid;
    place-items: center;
    color: var(--subtle-color);
  }
</style>
