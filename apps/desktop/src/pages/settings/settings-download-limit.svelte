<script lang="ts">
  import { maxDirectBytes } from "@/helpers/files";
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
</script>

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
      onkeydown={(event) => event.key === "Enter" && commit()}
    />
    <span class="download-limit__unit">MB</span>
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
    color: var(--body-color);
  }

  .download-limit__control {
    width: 140px;
    height: 40px;
    padding: 0 12px;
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

  .download-limit__unit {
    flex: none;
    font-size: var(--hint-font-size);
    color: var(--subtle-color);
  }
</style>
