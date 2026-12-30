<script lang="ts">
  import type { Snippet } from "svelte";
  import Marquee from "@/components/marquee/marquee.svelte";
  import { applyMask } from "@/helpers/mask";
  import { localeTag, t } from "@/i18n";
  import { ErrorCode } from "@/protocol/ludra/v1/server_pb";
  import { ServerError } from "@/services/client";
  import { chat } from "@/stores/chat.svelte";

  let { status }: { status: Snippet } = $props();

  const usernamePattern = /^[a-zA-Z0-9_.]{3,32}$/;
  const renameInterval = 30 * 24 * 60 * 60 * 1000;

  let renaming = $state(false);
  let draft = $state("");
  let error = $state("");
  let saving = $state(false);

  const renameAt = $derived(chat.renamedAt ? chat.renamedAt + renameInterval : 0);
  const locked = $derived(renameAt > Date.now());
  const renameDate = $derived(new Date(renameAt).toLocaleDateString(localeTag()));

  function start() {
    draft = chat.user?.username ?? "";
    error = "";
    renaming = true;
  }

  function type(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    draft = applyMask(input.value, "username");
    input.value = draft;
    error = "";
  }

  async function save(event: SubmitEvent) {
    event.preventDefault();
    const username = draft.trim();
    if (!usernamePattern.test(username)) {
      error = t("register.usernameRule");
      return;
    }
    if (username === chat.user?.username) {
      renaming = false;
      return;
    }

    saving = true;
    try {
      await chat.setUsername(username);
      renaming = false;
    } catch (cause) {
      error = describe(cause);
    } finally {
      saving = false;
    }
  }

  function describe(cause: unknown): string {
    if (!(cause instanceof ServerError)) {
      return t("common.connectionFailed");
    }
    switch (cause.code) {
      case ErrorCode.ALREADY_EXISTS:
        return t("register.usernameTaken");
      case ErrorCode.INVALID_REQUEST:
        return t("register.usernameRule");
      case ErrorCode.FORBIDDEN:
        return t("settings.usernameLocked", { date: renameDate });
      case ErrorCode.TOO_MANY_REQUESTS:
        return t("common.tooManyRequests");
      default:
        return t("settings.usernameFailed");
    }
  }
</script>

{#if renaming}
  <form class="profile-name" onsubmit={save} novalidate>
    <div class="profile-name__row">
      <label for="new-username" class="sr-only">{t("settings.newUsername")}</label>
      <input
        id="new-username"
        class="profile-name__input"
        class:profile-name__input--error={!!error}
        maxlength="32"
        autocomplete="off"
        spellcheck="false"
        aria-invalid={!!error}
        aria-describedby="new-username-hint"
        value={draft}
        oninput={type}
        onkeydown={(event) => event.key === "Escape" && (renaming = false)}
        {@attach (input) => input.select()}
      />
      <button
        type="submit"
        class="profile-name__icon profile-name__icon--save"
        aria-label={t("settings.saveUsername")}
        data-tooltip={t("settings.saveUsername")}
        disabled={saving}
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2.4"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M5 12l5 5L20 7" />
        </svg>
      </button>
      <button
        type="button"
        class="profile-name__icon"
        aria-label={t("settings.cancel")}
        data-tooltip={t("settings.cancel")}
        onclick={() => (renaming = false)}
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
    </div>
    <span
      id="new-username-hint"
      class="profile-name__hint"
      class:profile-name__hint--error={!!error}
      role={error ? "alert" : undefined}
    >
      {error || t("settings.usernameHint")}
    </span>
  </form>
{:else}
  <div class="profile-name">
    <div class="profile-name__row">
      <h2 class="profile-name__text"><Marquee text={chat.user?.username ?? ""} active bounce /></h2>
      <span
        class="profile-name__edit"
        data-tooltip={locked ? t("settings.usernameLocked", { date: renameDate }) : t("settings.changeUsername")}
      >
        <button
          type="button"
          class="profile-name__icon profile-name__icon--edit"
          aria-label={t("settings.changeUsername")}
          disabled={locked}
          onclick={start}
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M4 20h4L19 9l-4-4L4 16z" />
            <path d="m13.5 6.5 4 4" />
          </svg>
        </button>
      </span>
    </div>
    {@render status()}
  </div>
{/if}

<style>
  .profile-name {
    min-width: 0;
    display: flex;
    flex-direction: column;
  }

  .profile-name__row {
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .profile-name__text {
    min-width: 0;
    margin: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: var(--font-display);
    font-size: 20px;
    font-weight: 700;
    line-height: 1.2;
    letter-spacing: -0.02em;
    color: var(--muted-color);
  }

  .profile-name__edit {
    display: flex;
  }

  .profile-name__input {
    min-width: 0;
    height: 30px;
    flex-grow: 1;
    padding: 0 8px;
    border-radius: 8px;
    border: 1px solid rgba(255, 255, 255, 0.3);
    outline: 0;
    background: var(--dark-background-color);
    color: var(--muted-color);
    font-family: var(--font-display);
    font-size: 16px;
    font-weight: 700;
  }

  .profile-name__input--error {
    border-color: var(--error-color);
  }

  .profile-name__icon {
    width: 24px;
    height: 24px;
    padding: 4px;
    flex: none;
    display: grid;
    place-items: center;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--subtle-color);
    transition: all ease 0.1s;
  }

  .profile-name__icon:hover:not(:disabled) {
    background: var(--active-color);
    color: var(--muted-color);
  }

  .profile-name__icon:disabled {
    opacity: var(--disabled-opacity);
    pointer-events: none;
  }

  .profile-name__icon--save:hover:not(:disabled) {
    color: var(--success-color);
  }

  .profile-name__icon--edit:hover:not(:disabled) {
    background: transparent;
    color: var(--success-color);
  }

  .profile-name__icon--edit svg {
    translate: 0 0.5px;
  }

  .profile-name__hint {
    margin-top: 3px;
    font-size: var(--tiny-font-size);
    line-height: 15px;
    color: var(--subtle-color);
  }

  .profile-name__hint--error {
    color: var(--error-color);
  }
</style>
