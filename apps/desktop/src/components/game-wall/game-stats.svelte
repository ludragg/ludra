<script lang="ts">
  import { t } from "@/i18n";
  import { playtime } from "./games";

  let { minutes, done, total }: { minutes: bigint; done: number; total: number } = $props();

  const played = $derived(playtime(minutes));
</script>

{#if played || total > 0}
  <div class="game-stats">
    <div class="game-stats__row">
      {#if played}
        <span class="game-stats__item">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="9" />
            <path d="M12 7v5l3 2" />
          </svg>
          {played}
        </span>
      {/if}
      {#if total > 0}
        <span class="game-stats__item">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H4v1a4 4 0 0 0 4 4M16 6h4v1a4 4 0 0 1-4 4M12 13v4M8 20h8" />
          </svg>
          {t("games.achievements", { done, total })}
        </span>
      {/if}
    </div>
    {#if total > 0}
      <div class="game-stats__track">
        <div class="game-stats__fill" style:width="{(done / total) * 100}%"></div>
      </div>
    {/if}
  </div>
{/if}

<style>
  .game-stats {
    display: flex;
    flex-direction: column;
    gap: 7px;
  }

  .game-stats__row {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 16px;
    font-size: var(--small-font-size);
    color: var(--subtle-color);
  }

  .game-stats__item {
    display: flex;
    align-items: center;
    gap: 5px;
  }

  .game-stats__item svg {
    width: 14px;
    height: 14px;
    flex: none;
  }

  .game-stats__track {
    height: 3px;
    overflow: hidden;
    border-radius: 2px;
    background: var(--border-color);
  }

  .game-stats__fill {
    height: 100%;
    background: var(--brand-color);
  }
</style>
