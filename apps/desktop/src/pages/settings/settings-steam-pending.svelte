<script lang="ts">
  import { Button } from "@/components";
  import { openExternal } from "@/helpers/external";
  import { t } from "@/i18n";
  import type { SteamPending } from "@/protocol/ludra/v1/server_pb";
  import { connections } from "@/stores/connections.svelte";

  let { pending }: { pending: SteamPending } = $props();
</script>

<span class="steam-pending__text">{t("steam.finishInBrowser")}</span>
<div class="steam-pending__actions">
  <a class="steam-pending__open" href={pending.authUrl} target="_blank" rel="noreferrer" onclick={openExternal}>
    {t("steam.open")}
  </a>
  <Button size="small" theme="outline" disabled={connections.steamBusy} onclick={() => connections.cancelSteam()}>
    {t("steam.cancel")}
  </Button>
</div>

<style>
  .steam-pending__text {
    font-size: var(--hint-font-size);
  }

  .steam-pending__actions {
    display: flex;
    gap: 8px;
  }

  .steam-pending__open {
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

  .steam-pending__open:hover {
    background: #dadbe1;
  }
</style>
