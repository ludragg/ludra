<script lang="ts">
  import { Button } from "@/components";
  import { t } from "@/i18n";
  import { chat } from "@/stores/chat.svelte";
  import SettingsGroup from "./settings-group.svelte";

  let loggingOut = $state(false);

  async function logout() {
    if (loggingOut) return;
    loggingOut = true;
    try {
      await chat.logout();
    } finally {
      loggingOut = false;
    }
  }
</script>

<SettingsGroup title={t("settings.session")}>
  <div class="settings-session">
    <span class="settings-session__hint">{t("settings.logoutHint")}</span>
    <div class="settings-session__actions">
      <Button size="small" theme="danger" disabled={loggingOut} onclick={logout}>
        <svg
          class="settings-session__icon"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
          <path d="M16 17l5-5-5-5" />
          <path d="M21 12H9" />
        </svg>
        {t("settings.logout")}
      </Button>
    </div>
  </div>
</SettingsGroup>

<style>
  .settings-session {
    margin-top: 6px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .settings-session__hint {
    font-size: var(--small-font-size);
    color: var(--subtle-color);
  }

  .settings-session__actions {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .settings-session__icon {
    width: 15px;
    height: 15px;
    margin-right: 2px;
    flex: none;
  }
</style>
