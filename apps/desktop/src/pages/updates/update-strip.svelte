<script lang="ts">
  import { t } from "@/i18n";
  import { preferences } from "@/stores/preferences.svelte";
  import { updates } from "@/stores/updates.svelte";

  const notes = $derived(updates.upcoming?.notes[preferences.values.language] ?? null);
  const hasNotes = $derived(Boolean(notes && (notes.features.length > 0 || notes.fixes.length > 0)));
</script>

<div class="update-strip" role="status">
  <svg
    class="update-strip__icon"
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path d="M12 3v12M7 10l5 5 5-5M5 21h14"></path>
  </svg>
  <span class="update-strip__title">{t("updates.available", { version: updates.version })}</span>
  {#if hasNotes}
    <button type="button" class="update-strip__link" onclick={() => updates.openNotes()}>{t("updates.seeNotes")}</button
    >
  {/if}
  <button type="button" class="update-strip__button" onclick={() => updates.install()}>{t("updates.update")}</button>
</div>

<style>
  .update-strip {
    height: 36px;
    flex: none;
    padding: 0 8px 0 14px;
    display: flex;
    align-items: center;
    gap: 10px;
    border-bottom: 1px solid rgba(199, 125, 255, 0.18);
    background: linear-gradient(
      90deg,
      rgba(199, 125, 255, 0.16),
      rgba(199, 125, 255, 0.04) 60%,
      rgba(199, 125, 255, 0.02)
    );
    font-size: var(--hint-font-size);
  }

  .update-strip__icon {
    flex: none;
    color: #ddb8ff;
  }

  .update-strip__title {
    position: relative;
    top: 1px;
    min-width: 0;
    flex: 1 1 auto;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    font-weight: 600;
    color: var(--muted-color);
  }

  .update-strip__link {
    flex: none;
    padding: 0;
    border: 0;
    background: transparent;
    font: inherit;
    font-size: var(--small-font-size);
    font-weight: 600;
    color: #b4b6be;
    cursor: pointer;
    transition: color ease 0.2s;
  }

  .update-strip__link:hover {
    color: var(--muted-color);
  }

  .update-strip__button {
    flex: none;
    height: 26px;
    padding: 0 12px;
    border: 0;
    border-radius: 6px;
    background: var(--muted-color);
    color: var(--on-brand-color);
    font: inherit;
    font-size: var(--small-font-size);
    font-weight: 600;
    cursor: pointer;
    transition: background ease 0.2s;
  }

  .update-strip__button:hover {
    background: #ffffff;
  }
</style>
