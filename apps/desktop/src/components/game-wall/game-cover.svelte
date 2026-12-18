<script lang="ts">
  import { gameCoverUrl } from "@/services/server";

  let { id, name, compact = false }: { id: string; name: string; compact?: boolean } = $props();

  let failed = $state(false);

  const remote = $derived(/^[1-9][0-9]{0,9}$/.test(id));
  const src = $derived(remote ? gameCoverUrl(id) : null);

  $effect(() => {
    void id;
    failed = false;
  });
</script>

<span class="game-cover" class:game-cover--compact={compact}>
  {#if src && !failed}
    <img class="game-cover__img" {src} alt={name} loading="lazy" draggable="false" onerror={() => (failed = true)} />
  {:else}
    <span class="game-cover__fallback">
      <svg
        class="game-cover__mark"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.8"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <line x1="6" y1="11" x2="10" y2="11" />
        <line x1="8" y1="9" x2="8" y2="13" />
        <line x1="15" y1="12" x2="15.01" y2="12" />
        <line x1="18" y1="10" x2="18.01" y2="10" />
        <path
          d="M17.32 5H6.68a4 4 0 0 0-3.978 3.59c-.006.052-.01.101-.017.152C2.604 9.416 2 14.456 2 16a3 3 0 0 0 3 3c1 0 1.5-.5 2-1l1.414-1.414A2 2 0 0 1 9.828 16h4.344a2 2 0 0 1 1.414.586L17 18c.5.5 1 1 2 1a3 3 0 0 0 3-3c0-1.545-.604-6.584-.685-7.258-.007-.05-.011-.1-.017-.151A4 4 0 0 0 17.32 5z"
        />
      </svg>
      {#if !compact}
        <span class="game-cover__title">{name}</span>
      {/if}
    </span>
  {/if}
</span>

<style>
  .game-cover {
    position: relative;
    width: 100%;
    aspect-ratio: 2 / 3;
    display: block;
    overflow: hidden;
    border: 1px solid var(--border-color);
    border-radius: 8px;
    background: var(--surface-color);
  }

  .game-cover--compact {
    border-radius: 4px;
  }

  .game-cover__img {
    width: 100%;
    height: 100%;
    display: block;
    object-fit: cover;
  }

  .game-cover__fallback {
    position: absolute;
    inset: 0;
    padding: 8px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    text-align: center;
    background: linear-gradient(180deg, var(--surface-color) 0%, var(--dark-background-color) 100%);
    color: var(--subtle-color);
  }

  .game-cover--compact .game-cover__fallback {
    padding: 2px;
  }

  .game-cover__mark {
    width: 22px;
    height: 22px;
    flex: none;
    opacity: 0.7;
  }

  .game-cover--compact .game-cover__mark {
    width: 14px;
    height: 14px;
  }

  .game-cover__title {
    display: -webkit-box;
    overflow: hidden;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    font-family: var(--font-display);
    font-size: var(--tiny-font-size);
    font-weight: 600;
    line-height: 1.25;
    color: var(--muted-color);
  }
</style>
