<script lang="ts">
  import { maxDirectBytes } from "@/helpers/files";
  import { holdRepeat } from "@/helpers/hold-repeat";
  import { t } from "@/i18n";
  import { preferences } from "@/stores/preferences.svelte";

  const megabyte = 1024 * 1024;
  const smallest = 1;
  const largest = maxDirectBytes / megabyte;

  let draft = $state<string | null>(null);

  const shown = $derived(draft ?? String(Math.round(preferences.values.autoDownloadLimit / megabyte)));
  const outside = $derived(draft !== null && draft !== "" && !within(Number(draft)));

  function within(size: number): boolean {
    return size >= smallest && size <= largest;
  }

  function save(size: number) {
    preferences.set("autoDownloadLimit", size * megabyte);
  }

  function type(event: Event & { currentTarget: HTMLInputElement }) {
    const digits = event.currentTarget.value.replace(/\D/g, "").slice(0, String(largest).length);
    event.currentTarget.value = digits;
    draft = digits;
    if (within(Number(digits))) {
      save(Number(digits));
    }
  }

  function commit() {
    if (draft) {
      save(Math.min(Math.max(Number(draft), smallest), largest));
    }
    draft = null;
  }

  function step(change: number): boolean {
    const size = Math.min(Math.max(Number(shown || smallest) + change, smallest), largest);
    draft = null;
    save(size);
    return size > smallest && size < largest;
  }

  function press(event: KeyboardEvent) {
    if (event.key === "Enter") {
      commit();
    } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      step(event.key === "ArrowUp" ? 1 : -1);
    }
  }
</script>

{#snippet arrow(label: string, path: string, direction: 1 | -1)}
  <button
    type="button"
    class="download-limit__arrow"
    tabindex="-1"
    aria-label={label}
    {@attach holdRepeat((amount) => step(amount * direction))}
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
      <path d={path} />
    </svg>
  </button>
{/snippet}

<div class="download-limit">
  <label class="download-limit__label" for="auto-download-limit">{t("settings.autoDownloadLimit")}</label>
  <div class="download-limit__control" class:download-limit__control--error={outside}>
    <input
      id="auto-download-limit"
      class="download-limit__input"
      inputmode="numeric"
      autocomplete="off"
      spellcheck="false"
      aria-invalid={outside}
      value={shown}
      oninput={type}
      onblur={commit}
      onkeydown={press}
    />
    <span class="download-limit__unit">MB</span>
    <div class="download-limit__arrows">
      {@render arrow(t("settings.increaseLimit"), "M6 15l6-6 6 6", 1)}
      {@render arrow(t("settings.decreaseLimit"), "M6 9l6 6 6-6", -1)}
    </div>
  </div>
</div>

<style>
  .download-limit {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .download-limit__label {
    font-size: var(--hint-font-size);
    line-height: 20px;
    color: var(--body-color);
  }

  .download-limit__control {
    width: 140px;
    height: 40px;
    padding: 0 6px 0 12px;
    display: flex;
    align-items: center;
    gap: 8px;
    border: 1px solid var(--border-color);
    border-radius: 8px;
    background: var(--background-color);
    transition: border-color ease 0.2s;
  }

  .download-limit__control:hover {
    border-color: var(--hover-color);
  }

  .download-limit__control:focus-within {
    border-color: rgba(255, 255, 255, 0.3);
  }

  .download-limit__control--error,
  .download-limit__control--error:hover,
  .download-limit__control--error:focus-within {
    border-color: var(--error-color);
  }

  .download-limit__input {
    min-width: 0;
    flex-grow: 1;
    padding: 0;
    border: 0;
    outline: 0;
    background: transparent;
    color: var(--muted-color);
  }

  .download-limit__arrows {
    flex: none;
    display: flex;
    flex-direction: column;
  }

  .download-limit__arrow {
    width: 22px;
    height: 16px;
    padding: 0;
    display: grid;
    place-items: center;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: var(--subtle-color);
    transition: all ease 0.1s;
  }

  .download-limit__arrow:hover {
    background: var(--active-color);
    color: var(--muted-color);
  }

  .download-limit__arrow svg {
    width: 12px;
  }

  .download-limit__unit {
    flex: none;
    font-size: var(--hint-font-size);
    color: var(--subtle-color);
  }
</style>
