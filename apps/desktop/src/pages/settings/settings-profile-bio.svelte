<script lang="ts">
  import { t } from "@/i18n";
  import { ErrorCode } from "@/protocol/ludra/v1/server_pb";
  import { ServerError } from "@/services/client";
  import { chat } from "@/stores/chat.svelte";
  import { profiles } from "@/stores/profiles.svelte";

  let { bio }: { bio: string } = $props();

  const limit = 100;

  let editing = $state(false);
  let draft = $state("");
  let error = $state("");
  let saving = $state(false);

  function start() {
    draft = bio;
    error = "";
    editing = true;
  }

  async function save() {
    if (saving) {
      return;
    }
    saving = true;
    error = "";
    try {
      profiles.keep(await chat.setBio(draft));
      editing = false;
    } catch (cause) {
      error =
        cause instanceof ServerError && cause.code === ErrorCode.TOO_MANY_REQUESTS
          ? t("common.tooManyRequests")
          : t("profile.bioFailed");
    } finally {
      saving = false;
    }
  }

  function submit(event: SubmitEvent) {
    event.preventDefault();
    void save();
  }

  function onkeydown(event: KeyboardEvent) {
    if (event.key === "Escape") {
      event.preventDefault();
      editing = false;
    } else if (event.key === "Enter" && !event.isComposing) {
      event.preventDefault();
      void save();
    }
  }
</script>

{#if editing}
  <form class="profile-bio" onsubmit={submit}>
    <textarea
      class="profile-bio__input"
      rows="3"
      maxlength={limit}
      aria-label={t("profile.bio")}
      placeholder={t("profile.bioPlaceholder")}
      bind:value={draft}
      {onkeydown}
      {@attach (input) => input.focus()}></textarea>
    <div class="profile-bio__actions">
      <span class="profile-bio__count" class:profile-bio__count--error={!!error} role={error ? "alert" : undefined}>
        {error || t("profile.bioCount", { count: draft.length, max: limit })}
      </span>
      <button
        type="submit"
        class="profile-bio__icon profile-bio__icon--save"
        aria-label={t("profile.saveBio")}
        data-tooltip={t("profile.saveBio")}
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
        class="profile-bio__icon"
        aria-label={t("settings.cancel")}
        data-tooltip={t("settings.cancel")}
        onclick={() => (editing = false)}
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
  </form>
{:else}
  <button type="button" class="profile-bio__view" aria-label={t("profile.editBio")} onclick={start}>
    <span class="profile-bio__text" class:profile-bio__text--empty={!bio}>{bio || t("profile.bioPlaceholder")}</span>
    <span class="profile-bio__mark" aria-hidden="true">
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path d="M4 20h4L19 9l-4-4L4 16z" />
        <path d="m13.5 6.5 4 4" />
      </svg>
    </span>
  </button>
{/if}

<style>
  .profile-bio {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .profile-bio__view {
    position: relative;
    width: 100%;
    padding: 5px 7px;
    display: block;
    border: 1px dashed rgba(255, 255, 255, 0.16);
    border-radius: 8px;
    background: transparent;
    font-size: var(--small-font-size);
    line-height: 16px;
    text-align: left;
    cursor: text;
    transition: all ease 0.1s;
  }

  .profile-bio__view:hover {
    border-color: color-mix(in srgb, var(--brand-color) 60%, transparent);
    background: var(--surface-color);
  }

  .profile-bio__text {
    display: block;
    overflow-wrap: anywhere;
  }

  .profile-bio__text--empty {
    color: var(--subtle-color);
  }

  .profile-bio__mark {
    position: absolute;
    right: -7px;
    bottom: -8px;
    width: 20px;
    height: 20px;
    padding: 4px;
    display: flex;
    border: 1px solid rgba(255, 255, 255, 0.16);
    border-radius: 6px;
    background: #1a1a1a;
    color: var(--subtle-color);
  }

  .profile-bio__input {
    width: 100%;
    height: 58px;
    padding: 4px 7px;
    resize: none;
    border: 1px solid rgba(255, 255, 255, 0.3);
    border-radius: 8px;
    outline: 0;
    background: var(--dark-background-color);
    color: var(--muted-color);
    font: inherit;
    font-size: var(--small-font-size);
    line-height: 16px;
  }

  .profile-bio__actions {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .profile-bio__count {
    min-width: 0;
    flex-grow: 1;
    font-size: var(--tiny-font-size);
    line-height: 13px;
    color: var(--subtle-color);
  }

  .profile-bio__count--error {
    color: var(--error-color);
  }

  .profile-bio__icon {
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

  .profile-bio__icon:hover:not(:disabled) {
    background: var(--active-color);
    color: var(--muted-color);
  }

  .profile-bio__icon--save:hover:not(:disabled) {
    color: var(--success-color);
  }

  .profile-bio__icon:disabled {
    opacity: var(--disabled-opacity);
  }
</style>
