<script lang="ts">
  import { chat } from "@/stores/chat.svelte";
  import SettingsBadges from "./settings-badges.svelte";
  import SettingsConnections from "./settings-connections.svelte";
  import SettingsEmail from "./settings-email.svelte";
  import SettingsPrivacy from "./settings-privacy.svelte";
  import SettingsProfile from "./settings-profile.svelte";
  import SettingsSecurity from "./settings-security.svelte";
  import SettingsSession from "./settings-session.svelte";
</script>

{#if chat.user}
  <div class="settings-account">
    <div class="settings-account__main">
      <div class="settings-account__top">
        <div class="settings-account__intro">
          <SettingsEmail />
          <SettingsConnections />
        </div>
        <div class="settings-account__card">
          <SettingsProfile />
        </div>
      </div>
      <div class="settings-account__security">
        <SettingsSecurity />
      </div>
      <div class="settings-account__privacy">
        <SettingsPrivacy />
      </div>
      <div class="settings-account__session">
        <SettingsSession />
      </div>
    </div>
    <div class="settings-account__badges">
      <SettingsBadges />
    </div>
  </div>
{/if}

<style>
  .settings-account {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: 28px;
  }

  .settings-account__main {
    min-width: 0;
    flex: 0 1 608px;
    display: flex;
    flex-direction: column;
    container-type: inline-size;
  }

  .settings-account__top {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: 28px;
  }

  .settings-account__intro {
    min-width: 0;
    flex: 1 1 290px;
    display: flex;
    flex-direction: column;
    gap: 32px;
  }

  .settings-account__card {
    width: 280px;
    flex: none;
  }

  .settings-account__security {
    margin-top: 32px;
  }

  @container (min-width: 598px) {
    .settings-account__card {
      margin-bottom: -56px;
    }

    .settings-account__security {
      margin-top: 28px;
    }
  }

  .settings-account__privacy {
    margin-top: 32px;
  }

  .settings-account__session {
    margin-top: 32px;
  }

  .settings-account__badges {
    width: 180px;
    flex: none;
  }
</style>
