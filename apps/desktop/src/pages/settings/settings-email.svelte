<script lang="ts">
  import { Button } from "@/components";
  import EyeButton from "@/components/eye-button/eye-button.svelte";
  import { maskEmail, validEmail } from "@/helpers/email";
  import { t } from "@/i18n";
  import { ErrorCode } from "@/protocol/ludra/v1/server_pb";
  import { ServerError } from "@/services/client";
  import { chat } from "@/stores/chat.svelte";
  import SettingsGroup from "./settings-group.svelte";

  const codeLength = 6;

  let step = $state<"idle" | "form" | "sent">("idle");
  let shown = $state(false);
  let email = $state("");
  let password = $state("");
  let code = $state("");
  let error = $state("");
  let busy = $state(false);

  function start() {
    reset("form");
  }

  function reset(next: typeof step) {
    step = next;
    email = "";
    password = "";
    code = "";
    error = "";
  }

  function submit(event: SubmitEvent) {
    event.preventDefault();
    if (busy) {
      return;
    }
    if (step === "form") {
      void send();
    } else if (step === "sent" && code.length === codeLength) {
      void run(async () => {
        await chat.confirmEmailChange(code);
        shown = false;
        reset("idle");
      });
    }
  }

  async function send() {
    const address = email.trim();
    if (!validEmail(address)) {
      error = t("common.invalidEmail");
      return;
    }
    if (!password) {
      error = t("login.passwordRequired");
      return;
    }
    await run(async () => {
      await chat.requestEmailChange(address, password);
      reset("sent");
    });
  }

  async function run(action: () => Promise<void>) {
    error = "";
    busy = true;
    try {
      await action();
    } catch (cause) {
      error = describe(cause);
    } finally {
      busy = false;
    }
  }

  function describe(cause: unknown): string {
    if (!(cause instanceof ServerError)) {
      return t("common.connectionFailed");
    }
    switch (cause.code) {
      case ErrorCode.INVALID_CREDENTIALS:
        return t("settings.wrongPassword");
      case ErrorCode.ALREADY_EXISTS:
        return t("register.emailTaken");
      case ErrorCode.INVALID_REQUEST:
        return t(cause.message === "new email must be different" ? "settings.sameEmail" : "common.invalidEmail");
      case ErrorCode.INVALID_CODE:
        return t("common.invalidCode");
      case ErrorCode.TOO_MANY_REQUESTS:
        return t(
          cause.message === "wait before requesting a new code" ? "settings.emailCooldown" : "common.tooManyRequests",
        );
      default:
        return t("settings.emailFailed");
    }
  }

  function typeCode(event: Event & { currentTarget: HTMLInputElement }) {
    code = event.currentTarget.value.replace(/\D/g, "").slice(0, codeLength);
    event.currentTarget.value = code;
    error = "";
  }
</script>

{#if chat.user}
  <SettingsGroup title={t("settings.profile")}>
    <form class="settings-email" onsubmit={submit} novalidate>
      <div class="settings-email__account">
        <span class="settings-email__name">{chat.user.username}</span>
        <span class="settings-email__address">
          <span class="settings-email__text">{shown ? chat.email : maskEmail(chat.email)}</span>
          <EyeButton {shown} show="settings.showEmail" hide="settings.hideEmail" ontoggle={() => (shown = !shown)} />
        </span>
      </div>

      {#if step === "form"}
        <div class="settings-email__fields">
          <input
            class="settings-email__input"
            type="email"
            maxlength="254"
            autocomplete="off"
            spellcheck="false"
            aria-label={t("settings.newEmail")}
            placeholder={t("settings.newEmail")}
            bind:value={email}
            oninput={() => (error = "")}
            {@attach (input) => input.focus()}
          />
          <input
            class="settings-email__input"
            type="password"
            maxlength="128"
            autocomplete="off"
            aria-label={t("settings.currentPassword")}
            placeholder={t("settings.currentPassword")}
            bind:value={password}
            oninput={() => (error = "")}
          />
        </div>
      {:else if step === "sent"}
        <span class="settings-email__sent">{t("settings.emailSent")}</span>
      {/if}

      <div class="settings-email__row">
        <span class="settings-email__action">
          {#if step === "idle"}
            <Button size="small" onclick={start}>{t("settings.changeEmail")}</Button>
          {:else if step === "form"}
            <Button type="submit" size="small" disabled={busy}>{t("settings.sendCode")}</Button>
          {:else}
            <Button type="submit" size="small" disabled={busy || code.length !== codeLength}>
              {t("settings.confirmEmail")}
            </Button>
          {/if}
        </span>
        {#key step}
          <input
            class="settings-email__input settings-email__input--code"
            inputmode="numeric"
            autocomplete="off"
            aria-label={t("settings.emailCodeLabel")}
            placeholder={t("settings.emailCode")}
            disabled={step !== "sent"}
            value={code}
            oninput={typeCode}
            {@attach (input) => {
              if (step === "sent") {
                input.focus();
              }
            }}
          />
        {/key}
        {#if step !== "idle"}
          <button
            type="button"
            class="settings-email__cancel"
            aria-label={t("settings.cancel")}
            data-tooltip={t("settings.cancel")}
            disabled={busy}
            onclick={() => reset("idle")}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2.4"
              stroke-linecap="round"
              aria-hidden="true"
            >
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        {/if}
      </div>

      {#if error}
        <span class="settings-email__error" role="alert">{error}</span>
      {/if}
    </form>
  </SettingsGroup>
{/if}

<style>
  .settings-email {
    margin-top: 6px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .settings-email__account {
    display: flex;
    flex-direction: column;
    line-height: 1.35;
  }

  .settings-email__name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 600;
    color: var(--muted-color);
  }

  .settings-email__address {
    min-width: 0;
    margin: -2px 0;
    display: flex;
    align-items: center;
    gap: 2px;
    font-size: var(--hint-font-size);
    color: var(--subtle-color);
  }

  .settings-email__text {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .settings-email__fields {
    max-width: 300px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .settings-email__input {
    height: 36px;
    padding: 0 12px;
    border: 1px solid rgba(255, 255, 255, 0.14);
    border-radius: 6px;
    outline: 0;
    background: var(--background-color);
    color: var(--muted-color);
    font-size: var(--hint-font-size);
  }

  .settings-email__input:focus {
    border-color: rgba(255, 255, 255, 0.4);
  }

  .settings-email__input:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .settings-email__input--code {
    width: 120px;
  }

  .settings-email__sent {
    font-size: var(--small-font-size);
    color: var(--subtle-color);
  }

  .settings-email__row {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .settings-email__action {
    width: 118px;
    flex: none;
    display: flex;
    flex-direction: column;
  }

  .settings-email__cancel {
    width: 30px;
    height: 30px;
    padding: 7px;
    flex: none;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--subtle-color);
  }

  .settings-email__cancel:hover:not(:disabled) {
    background: var(--active-color);
    color: var(--muted-color);
  }

  .settings-email__cancel svg {
    width: 16px;
    display: block;
  }

  .settings-email__error {
    font-size: var(--small-font-size);
    color: var(--error-color);
  }
</style>
