<script lang="ts">
  import { onMount } from "svelte";
  import { Button } from "@/components";
  import GithubMark from "@/components/github-mark/github-mark.svelte";
  import { t } from "@/i18n";
  import { connections } from "@/stores/connections.svelte";
  import SettingsGithubCode from "./settings-github-code.svelte";
  import SettingsGroup from "./settings-group.svelte";

  const current = $derived(connections.current);
  const link = $derived(current?.github);
  const code = $derived(current?.githubCode);
  const unavailable = $derived(!!current && !current.githubAvailable && !link);
  const failed = $derived(!current && connections.loadFailed);

  onMount(() => {
    void connections.load();
  });
</script>

<SettingsGroup title={t("settings.connections")}>
  <div class="settings-github" role="group" aria-label={t("github.label")}>
    <div class="settings-github__header" data-tooltip={t("github.intro")}>
      <span class="settings-github__mark"><GithubMark /></span>
      <span class="settings-github__identity">
        <span class="settings-github__service">GitHub</span>
        <span class="settings-github__account">
          {#if code}
            {t("github.waiting")}
          {:else if link}
            @{link.login}
          {:else if current}
            {t("github.disconnected")}
          {:else}
            &nbsp;
          {/if}
        </span>
      </span>
    </div>

    {#if code}
      <SettingsGithubCode {code} />
    {:else}
      <div class="settings-github__actions">
        {#if link}
          <Button size="small" theme="outline" disabled={connections.busy} onclick={() => connections.disconnect()}>
            {t("github.disconnect")}
          </Button>
        {:else if failed}
          <Button size="small" onclick={() => connections.load()}>{t("github.retry")}</Button>
        {:else}
          <span data-tooltip={t("github.intro")}>
            <Button
              size="small"
              disabled={connections.busy || !current?.githubAvailable}
              onclick={() => connections.connect()}
            >
              {t("github.connect")}
            </Button>
          </span>
        {/if}
      </div>
    {/if}

    {#if connections.problem}
      <span class="settings-github__note settings-github__note--error" role="alert">{t(connections.problem)}</span>
    {:else if failed}
      <span class="settings-github__note settings-github__note--error" role="alert">{t("github.loadFailed")}</span>
    {:else if unavailable}
      <span class="settings-github__note">{t("github.unavailable")}</span>
    {/if}
  </div>
</SettingsGroup>

<style>
  .settings-github {
    margin-top: 6px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .settings-github__header {
    align-self: flex-start;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .settings-github__mark {
    width: 30px;
    height: 30px;
    flex: none;
    display: flex;
    color: var(--muted-color);
  }

  .settings-github__identity {
    min-width: 0;
    display: flex;
    flex-direction: column;
    line-height: 1.35;
  }

  .settings-github__service {
    font-weight: 600;
    color: var(--muted-color);
  }

  .settings-github__account {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--small-font-size);
    color: var(--subtle-color);
  }

  .settings-github__actions {
    display: flex;
    gap: 8px;
  }

  .settings-github__note {
    font-size: var(--small-font-size);
    color: var(--subtle-color);
  }

  .settings-github__note--error {
    color: var(--error-color);
  }
</style>
