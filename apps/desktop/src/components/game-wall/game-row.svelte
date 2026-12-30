<script module lang="ts">
  export const collapse = { duration: 220 };
</script>

<script lang="ts">
  import type { Snippet } from "svelte";
  import { slide } from "svelte/transition";
  import GameStats from "./game-stats.svelte";

  let {
    name,
    minutes,
    done,
    total,
    image,
    action,
  }: {
    name: string;
    minutes: bigint;
    done: number;
    total: number;
    image: Snippet;
    action?: Snippet;
  } = $props();
</script>

<li class="game-row" out:slide={collapse}>
  <div class="game-row__image">{@render image()}</div>
  <div class="game-row__info">
    <h3 class="game-row__name">{name}</h3>
    <GameStats {minutes} {done} {total} />
  </div>
  {#if action}
    <div class="game-row__action">{@render action()}</div>
  {/if}
</li>

<style>
  .game-row {
    position: relative;
    padding: 16px 20px;
    display: flex;
    gap: 16px;
  }

  .game-row + :global(.game-row) {
    border-top: 1px solid var(--border-color);
  }

  .game-row__image {
    position: relative;
    width: 104px;
    height: 104px;
    flex: none;
    overflow: hidden;
    border-radius: 10px;
    background: var(--surface-color);
  }

  .game-row__info {
    min-width: 0;
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 7px;
  }

  .game-row__name {
    margin: 0;
    overflow-wrap: anywhere;
    font-family: var(--font-display);
    font-size: 16px;
    font-weight: 600;
    color: var(--muted-color);
    user-select: text;
  }

  .game-row__action {
    position: absolute;
    right: 20px;
    bottom: 16px;
  }
</style>
