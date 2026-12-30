<script lang="ts">
  let { text }: { text: string } = $props();
</script>

<button type="button" class="hint" aria-label={text} data-tooltip={text}>
  <svg viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-linecap="round" aria-hidden="true">
    <circle cx="7" cy="7" r="6.5" />
    <path d="M5.25 5.3a1.75 1.75 0 1 1 2.6 1.53c-.55.32-.85.62-.85 1.22" stroke-width="1.3" />
    <path d="M7 10.15h.01" stroke-width="1.7" />
  </svg>
</button>

<style>
  .hint {
    width: 14px;
    height: 14px;
    padding: 0;
    flex: none;
    display: flex;
    border: 0;
    border-radius: 50%;
    background: transparent;
    color: var(--subtle-color);
    cursor: help;
  }

  .hint:hover {
    color: var(--muted-color);
  }
</style>
