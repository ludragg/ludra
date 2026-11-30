<script lang="ts">
  import { onDestroy } from "svelte";
  import { Button } from "@/components";
  import { openExternal } from "@/helpers/external";
  import { t } from "@/i18n";
  import type { GitHubCode } from "@/protocol/ludra/v1/server_pb";
  import { connections } from "@/stores/connections.svelte";

  let { code }: { code: GitHubCode } = $props();

  let copied = $state(false);
  let timer = 0;

  const copyLabel = $derived(t(copied ? "github.copied" : "github.copyCode"));

  async function copy() {
    await navigator.clipboard.writeText(code.userCode);
    copied = true;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => (copied = false), 2000);
  }

  onDestroy(() => window.clearTimeout(timer));
</script>

<span class="github-code__text">{t("github.enterCode")}</span>
<div class="github-code__box">
  <span class="github-code__value">{code.userCode}</span>
  <button type="button" class="github-code__copy" aria-label={copyLabel} data-tooltip={copyLabel} onclick={copy}>
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      {#if copied}
        <path d="M5 12l5 5L20 7" />
      {:else}
        <rect x="9" y="9" width="12" height="12" rx="2" />
        <path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1" />
      {/if}
    </svg>
  </button>
</div>
<div class="github-code__actions">
  <a class="github-code__open" href={code.verificationUrl} target="_blank" rel="noreferrer" onclick={openExternal}>
    {t("github.open")}
  </a>
  <Button size="small" theme="outline" disabled={connections.busy} onclick={() => connections.cancel()}>
    {t("github.cancel")}
  </Button>
</div>

<style>
  .github-code__text {
    font-size: var(--hint-font-size);
  }

  .github-code__box {
    position: relative;
    width: 240px;
    height: 52px;
    padding: 0 12px;
    display: flex;
    align-items: center;
    border: 1px dashed rgba(255, 255, 255, 0.16);
    border-radius: 8px;
  }

  .github-code__value {
    font-family: var(--font-display);
    font-size: 22px;
    font-weight: 700;
    letter-spacing: 0.06em;
    color: var(--muted-color);
    user-select: all;
  }

  .github-code__copy {
    position: absolute;
    right: 8px;
    width: 30px;
    height: 30px;
    padding: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--subtle-color);
  }

  .github-code__copy:hover {
    background: var(--active-color);
    color: var(--muted-color);
  }

  .github-code__copy svg {
    width: 16px;
  }

  .github-code__actions {
    display: flex;
    gap: 8px;
  }

  .github-code__open {
    min-height: 36px;
    padding: 0 12px;
    display: inline-flex;
    align-items: center;
    border-radius: 6px;
    background: var(--muted-color);
    color: var(--on-brand-color);
    font-size: var(--hint-font-size);
    font-weight: 600;
    text-decoration: none;
    transition: background ease 0.2s;
  }

  .github-code__open:hover {
    background: #dadbe1;
  }
</style>
