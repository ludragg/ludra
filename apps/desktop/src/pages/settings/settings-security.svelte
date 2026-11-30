<script lang="ts">
  import { Button, Checkbox, TextField } from "@/components";
  import { validPassword } from "@/helpers/password";
  import { t } from "@/i18n";
  import { ErrorCode } from "@/protocol/ludra/v1/server_pb";
  import { ServerError } from "@/services/client";
  import { chat } from "@/stores/chat.svelte";
  import SettingsGroup from "./settings-group.svelte";

  type PasswordField = "current" | "next";

  let currentPassword = $state("");
  let nextPassword = $state("");
  let passwordErrors = $state<Partial<Record<PasswordField, string>>>({});
  let passwordSaved = $state(false);
  let savingPassword = $state(false);

  let confirmingDisable = $state(false);
  let disablePassword = $state("");
  let twoFactorError = $state("");
  let changingTwoFactor = $state(false);

  async function savePassword(event: SubmitEvent) {
    event.preventDefault();
    passwordSaved = false;
    passwordErrors = {};

    if (!currentPassword) {
      passwordErrors = { current: t("login.passwordRequired") };
      return;
    }
    if (!validPassword(nextPassword)) {
      passwordErrors = { next: t("common.passwordRule") };
      return;
    }
    if (nextPassword === currentPassword) {
      passwordErrors = { next: t("settings.samePassword") };
      return;
    }

    savingPassword = true;
    try {
      await chat.changePassword(currentPassword, nextPassword);
      currentPassword = "";
      nextPassword = "";
      passwordSaved = true;
    } catch (cause) {
      passwordErrors = describePassword(cause);
    } finally {
      savingPassword = false;
    }
  }

  function describePassword(cause: unknown): Partial<Record<PasswordField, string>> {
    if (!(cause instanceof ServerError)) {
      return { next: t("common.connectionFailed") };
    }
    switch (cause.code) {
      case ErrorCode.INVALID_CREDENTIALS:
        return { current: t("settings.wrongPassword") };
      case ErrorCode.INVALID_REQUEST:
        return {
          next:
            cause.message === "new password must be different"
              ? t("settings.samePassword")
              : t("common.passwordLength"),
        };
      case ErrorCode.TOO_MANY_REQUESTS:
        return { next: t("common.tooManyRequests") };
      default:
        return { next: t("settings.passwordFailed") };
    }
  }

  async function toggleTwoFactor(enabled: boolean) {
    twoFactorError = "";
    if (!enabled) {
      confirmingDisable = true;
      return;
    }

    changingTwoFactor = true;
    try {
      await chat.setTwoFactor(true);
    } catch {
      twoFactorError = t("settings.twoFactorFailed");
    } finally {
      changingTwoFactor = false;
    }
  }

  async function disableTwoFactor(event: SubmitEvent) {
    event.preventDefault();
    if (!disablePassword) {
      twoFactorError = t("login.passwordRequired");
      return;
    }

    changingTwoFactor = true;
    try {
      await chat.setTwoFactor(false, disablePassword);
      cancelDisable();
    } catch (cause) {
      if (cause instanceof ServerError && cause.code === ErrorCode.INVALID_CREDENTIALS) {
        twoFactorError = t("settings.wrongPassword");
      } else if (cause instanceof ServerError && cause.code === ErrorCode.TOO_MANY_REQUESTS) {
        twoFactorError = t("common.tooManyRequests");
      } else {
        twoFactorError = t("settings.twoFactorFailed");
      }
    } finally {
      changingTwoFactor = false;
    }
  }

  function cancelDisable() {
    confirmingDisable = false;
    disablePassword = "";
    twoFactorError = "";
  }
</script>

{#if chat.user}
  <SettingsGroup title={t("settings.security")}>
    <div class="settings-security">
      <form class="settings-security__section" onsubmit={savePassword} novalidate>
        <h3 class="settings-security__title">{t("settings.changePassword")}</h3>
        <TextField
          id="current-password"
          mask="none"
          type="password"
          label={t("settings.currentPassword")}
          placeholder={t("settings.currentPassword")}
          hideLabel
          maxlength={128}
          error={passwordErrors.current}
          bind:value={currentPassword}
          oninput={() => {
            delete passwordErrors.current;
            passwordSaved = false;
          }}
        />
        <TextField
          id="new-password"
          type="password"
          label={t("settings.newPassword")}
          placeholder={t("settings.newPassword")}
          hideLabel
          maxlength={128}
          hint={t("common.passwordHint")}
          strength
          error={passwordErrors.next}
          bind:value={nextPassword}
          oninput={() => {
            delete passwordErrors.next;
            passwordSaved = false;
          }}
        />
        <div class="settings-security__row">
          <Button type="submit" size="small" disabled={savingPassword}>
            {savingPassword ? t("settings.saving") : t("settings.savePassword")}
          </Button>
          {#if passwordSaved}
            <span class="settings-security__message settings-security__message--success">
              {t("settings.passwordSaved")}
            </span>
          {/if}
        </div>
      </form>

      <div class="settings-security__section settings-security__section--tight">
        <Checkbox
          label={t("settings.twoFactor")}
          checked={chat.twoFactor}
          disabled={changingTwoFactor || confirmingDisable}
          onchange={toggleTwoFactor}
        />
        {#if confirmingDisable}
          <form class="settings-security__confirm" onsubmit={disableTwoFactor} novalidate>
            <TextField
              id="disable-two-factor"
              mask="none"
              type="password"
              label={t("settings.disableTwoFactor")}
              maxlength={128}
              focus
              error={twoFactorError}
              bind:value={disablePassword}
              oninput={() => (twoFactorError = "")}
            />
            <div class="settings-security__row">
              <Button type="submit" size="small" disabled={changingTwoFactor}>{t("settings.disable")}</Button>
              <Button size="small" theme="outline" onclick={cancelDisable}>{t("settings.cancel")}</Button>
            </div>
          </form>
        {:else if twoFactorError}
          <span class="settings-security__message settings-security__message--error" role="alert">{twoFactorError}</span
          >
        {/if}
      </div>
    </div>
  </SettingsGroup>
{/if}

<style>
  .settings-security {
    margin-top: 6px;
    display: flex;
    flex-direction: column;
    gap: 24px;
  }

  .settings-security__section {
    margin-top: 6px;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .settings-security .settings-security__section {
    margin-top: 0;
  }

  .settings-security__section--tight {
    gap: 8px;
  }

  .settings-security__title {
    margin: 0;
    font-size: var(--hint-font-size);
    font-weight: 400;
    color: var(--body-color);
  }

  .settings-security__row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 12px;
  }

  .settings-security__confirm {
    padding-left: 32px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .settings-security__message {
    font-size: var(--small-font-size);
    color: var(--subtle-color);
  }

  .settings-security__message--success {
    font-size: var(--hint-font-size);
    color: var(--success-color);
  }

  .settings-security__message--error {
    color: var(--error-color);
  }
</style>
