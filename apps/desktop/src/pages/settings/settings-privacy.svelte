<script lang="ts">
  import { Select } from "@/components";
  import { t } from "@/i18n";
  import { Visibility } from "@/protocol/ludra/v1/models_pb";
  import { ErrorCode } from "@/protocol/ludra/v1/server_pb";
  import { ServerError } from "@/services/client";
  import { chat } from "@/stores/chat.svelte";
  import SettingsGroup from "./settings-group.svelte";

  let error = $state("");

  const options = $derived(
    [
      { visibility: Visibility.PUBLIC, label: t("privacy.public") },
      { visibility: Visibility.PRIVATE, label: t("privacy.private") },
      { visibility: Visibility.FRIENDS, label: t("privacy.friends") },
    ].map(({ visibility, label }) => ({ value: String(visibility), label })),
  );

  async function choose(value: string) {
    error = "";
    try {
      await chat.setConnectionsVisibility(Number(value) as Visibility);
    } catch (cause) {
      error =
        cause instanceof ServerError && cause.code === ErrorCode.TOO_MANY_REQUESTS
          ? t("common.tooManyRequests")
          : t("settings.privacyFailed");
    }
  }
</script>

<SettingsGroup title={t("settings.privacy")}>
  <div class="settings-privacy">
    <Select
      id="connections-visibility"
      label={t("privacy.connections")}
      {options}
      value={String(chat.connectionsVisibility || Visibility.PUBLIC)}
      onchange={choose}
    />
    {#if error}
      <span class="settings-privacy__error" role="alert">{error}</span>
    {/if}
  </div>
</SettingsGroup>

<style>
  .settings-privacy {
    width: 220px;
    margin-top: 6px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .settings-privacy__error {
    font-size: var(--small-font-size);
    color: var(--error-color);
  }
</style>
