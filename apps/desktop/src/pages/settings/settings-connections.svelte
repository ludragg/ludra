<script lang="ts">
  import { onMount } from "svelte";
  import { Button } from "@/components";
  import GithubMark from "@/components/github-mark/github-mark.svelte";
  import SteamMark from "@/components/steam-mark/steam-mark.svelte";
  import { t } from "@/i18n";
  import { SteamStatsStatus } from "@/protocol/ludra/v1/models_pb";
  import { chat } from "@/stores/chat.svelte";
  import { connections } from "@/stores/connections.svelte";
  import { profiles } from "@/stores/profiles.svelte";
  import SettingsGithubCode from "./settings-github-code.svelte";
  import SettingsGroup from "./settings-group.svelte";
  import SettingsSteamPending from "./settings-steam-pending.svelte";

  const current = $derived(connections.current);
  const link = $derived(current?.github);
  const code = $derived(current?.githubCode);
  const unavailable = $derived(!!current && !current.githubAvailable && !link);
  const steamLink = $derived(current?.steam);
  const steamPending = $derived(current?.steamPending);
  const steamUnavailable = $derived(!!current && !current.steamAvailable && !steamLink);
  const failed = $derived(!current && connections.loadFailed);

  const steamHint = $derived.by(() => {
    if (!steamLink) {
      return null;
    }
    switch (steamLink.statsStatus) {
      case SteamStatsStatus.PRIVATE:
        return "steam.statsPrivateHint" as const;
      case SteamStatsStatus.NO_GAME:
      case SteamStatsStatus.NO_STATS:
        return "steam.statsEmptyHint" as const;
      default:
        return null;
    }
  });

  onMount(() => {
    void connections.load();
  });
</script>

<SettingsGroup title={t("settings.connections")}>
  <div class="settings-connections">
    <div class="settings-connection" role="group" aria-label={t("github.label")}>
      <div class="settings-connection__header" data-tooltip={t("github.intro")}>
        <span class="settings-connection__mark"><GithubMark /></span>
        <span class="settings-connection__identity">
          <span class="settings-connection__service">GitHub</span>
          <span class="settings-connection__account">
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
        <div class="settings-connection__actions">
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
        <span class="settings-connection__note settings-connection__note--error" role="alert">
          {t(connections.problem)}
        </span>
      {:else if failed}
        <span class="settings-connection__note settings-connection__note--error" role="alert">
          {t("github.loadFailed")}
        </span>
      {:else if unavailable}
        <span class="settings-connection__note">{t("github.unavailable")}</span>
      {/if}
    </div>

    <div class="settings-connection settings-connection--spaced" role="group" aria-label={t("steam.label")}>
      <div class="settings-connection__header" data-tooltip={t("steam.intro")}>
        <span class="settings-connection__mark"><SteamMark /></span>
        <span class="settings-connection__identity">
          <span class="settings-connection__service">Steam</span>
          <span class="settings-connection__account">
            {#if steamPending}
              {t("steam.waiting")}
            {:else if steamLink}
              {steamLink.personaName}
            {:else if current}
              {t("steam.disconnected")}
            {:else}
              &nbsp;
            {/if}
          </span>
        </span>
      </div>

      {#if steamPending}
        <SettingsSteamPending pending={steamPending} />
      {:else}
        <div class="settings-connection__actions">
          {#if steamLink}
            {#if chat.user}
              <Button size="small" theme="outline" onclick={() => profiles.openGames(chat.user!, "wall", false)}>
                {t("profile.editGameWall")}
              </Button>
            {/if}
            <Button
              size="small"
              theme="outline"
              disabled={connections.steamBusy}
              onclick={() => connections.disconnectSteam()}
            >
              {t("steam.disconnect")}
            </Button>
          {:else if failed}
            <Button size="small" onclick={() => connections.load()}>{t("steam.retry")}</Button>
          {:else}
            <span data-tooltip={t("steam.intro")}>
              <Button
                size="small"
                disabled={connections.steamBusy || !current?.steamAvailable}
                onclick={() => connections.connectSteam()}
              >
                {t("steam.connect")}
              </Button>
            </span>
          {/if}
        </div>
      {/if}

      {#if connections.steamProblem}
        <span class="settings-connection__note settings-connection__note--error" role="alert">
          {t(connections.steamProblem)}
        </span>
      {:else if failed}
        <span class="settings-connection__note settings-connection__note--error" role="alert">
          {t("steam.loadFailed")}
        </span>
      {:else if steamUnavailable}
        <span class="settings-connection__note">{t("steam.unavailable")}</span>
      {:else if steamHint}
        <span class="settings-connection__note">{t(steamHint)}</span>
      {/if}
    </div>
  </div>
</SettingsGroup>

<style>
  .settings-connections {
    margin-top: 6px;
    display: flex;
    flex-direction: column;
    gap: 18px;
  }

  .settings-connection {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .settings-connection--spaced {
    padding-top: 16px;
    border-top: 1px solid var(--border-color);
  }

  .settings-connection__header {
    align-self: flex-start;
    min-width: 0;
    max-width: 100%;
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .settings-connection__mark {
    width: 30px;
    height: 30px;
    flex: none;
    display: flex;
    color: var(--muted-color);
  }

  .settings-connection__identity {
    min-width: 0;
    display: flex;
    flex-direction: column;
    line-height: 1.35;
  }

  .settings-connection__service {
    font-weight: 600;
    color: var(--muted-color);
  }

  .settings-connection__account {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--small-font-size);
    color: var(--subtle-color);
  }

  .settings-connection__actions {
    display: flex;
    gap: 8px;
  }

  .settings-connection__note {
    font-size: var(--small-font-size);
    color: var(--subtle-color);
  }

  .settings-connection__note--error {
    color: var(--error-color);
  }
</style>
