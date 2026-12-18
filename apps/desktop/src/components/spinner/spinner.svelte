<script lang="ts">
  let { label }: { label: string } = $props();
</script>

<span class="spinner" role="status" aria-label={label}></span>

<style>
  .spinner {
    width: 32px;
    height: 32px;
    border-radius: 50%;
    border: 3px solid rgba(255, 255, 255, 0.18);
    border-top-color: var(--muted-color);
    animation: spinner-turn 0.8s linear infinite;
    pointer-events: none;
  }

  @keyframes spinner-turn {
    to {
      rotate: 1turn;
    }
  }
</style>
