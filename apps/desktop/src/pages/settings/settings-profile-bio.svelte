<script lang="ts">
  import { t } from "@/i18n";
  import { ErrorCode } from "@/protocol/ludra/v1/server_pb";
  import { ServerError } from "@/services/client";
  import { chat } from "@/stores/chat.svelte";
  import { profiles } from "@/stores/profiles.svelte";

  let { bio }: { bio: string } = $props();

  const limit = 300;

  let editing = $state(false);
  let draft = $state("");
  let error = $state("");
  let saving = $state(false);

  function start() {
    draft = bio;
    error = "";
    editing = true;
  }

  function overflows(input: HTMLTextAreaElement): boolean {
    return input.scrollHeight > input.clientHeight;
  }

  function fit(event: Event) {
    const input = event.currentTarget as HTMLTextAreaElement;
    const { inputType = "", isComposing } = event as InputEvent;
    if (isComposing) {
      return;
    }
    if (!inputType.startsWith("delete") && overflows(input)) {
      trim(input, draft);
    }
    draft = input.value;
  }

  function trim(input: HTMLTextAreaElement, before: string) {
    const value = input.value;
    let start = 0;
    while (start < before.length && value[start] === before[start]) {
      start++;
    }
    const shortest = Math.min(before.length, value.length) - start;
    let end = 0;
    while (end < shortest && value[value.length - 1 - end] === before[before.length - 1 - end]) {
      end++;
    }
    const head = value.slice(0, start);
    const tail = value.slice(value.length - end);
    const added = Array.from(value.slice(start, value.length - end));
    while (added.length > 0 && overflows(input)) {
      added.pop();
      input.value = head + added.join("") + tail;
    }
    if (overflows(input)) {
      input.value = before;
    }
    const caret = head.length + added.join("").length;
    input.setSelectionRange(caret, caret);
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
    <div class="profile-bio__actions">
      {#if error}
        <span class="profile-bio__error" role="alert">{error}</span>
      {/if}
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
    <textarea
      class="profile-bio__input"
      class:profile-bio__input--changed={draft !== bio}
      rows="3"
      maxlength={limit}
      aria-label={t("profile.bio")}
      placeholder={t("profile.bioPlaceholder")}
      value={draft}
      oninput={fit}
      oncompositionend={fit}
      {onkeydown}
      {@attach (input) => input.focus()}></textarea>
  </form>
{:else}
  <button type="button" class="profile-bio__view" aria-label={t("profile.editBio")} onclick={start}>
    <span class="profile-bio__text" class:profile-bio__text--empty={!bio}>{bio || t("profile.bioPlaceholder")}</span>
  </button>
{/if}

<style>
  .profile-bio {
    position: relative;
    margin: 0 -8px;
    display: flex;
    flex-direction: column;
  }

  .profile-bio__view {
    width: calc(100% + 16px);
    margin: 0 -8px;
    min-height: 26px;
    padding: 4px 7px;
    display: flex;
    align-items: flex-start;
    border: 1px solid rgba(255, 255, 255, 0.3);
    border-radius: 8px;
    background: var(--dark-background-color);
    color: var(--muted-color);
    font-size: var(--small-font-size);
    line-height: 16px;
    text-align: left;
    cursor: text;
    transition: border-color ease 0.1s;
  }

  .profile-bio__view:hover {
    border-color: color-mix(in srgb, var(--brand-color) 60%, transparent);
  }

  .profile-bio__text {
    min-width: 0;
    display: -webkit-box;
    overflow: hidden;
    overflow-wrap: anywhere;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 3;
    line-clamp: 3;
  }

  .profile-bio__text--empty {
    color: var(--subtle-color);
  }

  .profile-bio__input {
    width: 100%;
    min-height: 26px;
    max-height: 58px;
    field-sizing: content;
    padding: 4px 7px;
    overflow: hidden;
    overflow-wrap: anywhere;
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

  .profile-bio__input--changed {
    border-color: var(--brand-color);
  }

  .profile-bio__actions {
    position: absolute;
    right: 0;
    bottom: calc(100% + 1px);
    left: 86px;
    display: flex;
    justify-content: flex-end;
    align-items: center;
    gap: 2px;
  }

  .profile-bio__error {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--tiny-font-size);
    color: var(--error-color);
  }

  .profile-bio__icon {
    width: 20px;
    height: 20px;
    padding: 3px;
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
