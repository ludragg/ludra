<script lang="ts">
  let { src }: { src: string } = $props();

  let broken = $state<string | null>(null);
</script>

{#if src && broken !== src}
  <img class="game-image" {src} alt="" loading="lazy" draggable="false" onerror={() => (broken = src)} />
{:else}
  <span class="game-image game-image--empty">
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.6"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path
        d="M7 7h10a5 5 0 0 1 5 5v2.5a2.5 2.5 0 0 1-4.6 1.4L16 14H8l-1.4 1.9A2.5 2.5 0 0 1 2 14.5V12a5 5 0 0 1 5-5z"
      />
      <path d="M8 9.5v3M6.5 11h3M15.5 11h.01M17.5 11h.01" />
    </svg>
  </span>
{/if}

<style>
  .game-image {
    width: 100%;
    height: 100%;
    display: block;
    object-fit: cover;
  }

  .game-image--empty {
    display: grid;
    place-items: center;
    background: var(--surface-color);
    color: var(--subtle-color);
  }

  .game-image--empty svg {
    width: 40%;
    height: 40%;
  }
</style>
