<script lang="ts">
  import { Button } from "@/components";
  import { noteIcons } from "@/changelog";
  import { openExternal, repositoryUrl } from "@/helpers/external";
  import { formatSize } from "@/helpers/files";
  import { t } from "@/i18n";
  import { preferences } from "@/stores/preferences.svelte";
  import { updates } from "@/stores/updates.svelte";
  import UpdateEmblem from "./update-emblem.svelte";

  const notes = $derived(updates.upcoming?.notes[preferences.values.language] ?? null);
  const highlights = $derived((notes?.features ?? []).filter(({ title }) => title).slice(0, 3));
  const busy = $derived(updates.phase === "downloading" || updates.phase === "installing");
  const lead = $derived(updates.mandatory ? t("updates.requiredLead") : notes?.summary || t("updates.lead"));
  const progress = $derived(updates.phase === "installing" ? 100 : busy ? updates.progress : null);
  const hasNotes = $derived(Boolean(notes && (notes.features.length > 0 || notes.fixes.length > 0)));
  const failure = $derived.by(() => {
    if (updates.phase === "failed") {
      return t("updates.failed");
    }
    return updates.stuck && !busy ? t("updates.notInstalled") : "";
  });
</script>

<div
  class="update-screen"
  class:update-screen--alert={updates.mandatory}
  role="alertdialog"
  aria-modal="true"
  aria-labelledby="update-screen-title"
>
  <div class="update-screen__body">
    <UpdateEmblem {progress} tone={updates.mandatory ? "alert" : "brand"} />

    <section class="update-screen__content">
      <div class="update-screen__heading">
        <span class="update-screen__tag" class:update-screen__tag--alert={updates.mandatory}>
          {updates.mandatory ? t("updates.tagRequired") : t("updates.tagNew")}
        </span>
        <h1 id="update-screen-title" class="update-screen__title">
          {t("updates.title", { version: updates.version })}
        </h1>
        <p class="update-screen__lead">{lead}</p>
      </div>

      {#if highlights.length > 0}
        <ul class="update-screen__highlights" class:update-screen__highlights--alert={updates.mandatory}>
          {#each highlights as item (item.title)}
            <li class="update-screen__highlight">
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d={noteIcons[item.icon]}></path>
              </svg>
              <span class="update-screen__highlight-title">{item.title}</span>
              <span class="update-screen__highlight-text">{item.brief}</span>
            </li>
          {/each}
        </ul>
      {/if}

      {#if busy}
        <div class="update-screen__status" role="status">
          {#if updates.phase === "installing"}
            <span class="update-screen__status-title">{t("updates.installing")}</span>
            <span class="update-screen__status-text">{t("updates.installingHint")}</span>
          {:else}
            <span class="update-screen__status-title">{t("updates.downloading", { progress: updates.progress })}</span>
            <span class="update-screen__status-text">
              {updates.total
                ? t("updates.downloaded", { received: formatSize(updates.received), total: formatSize(updates.total) })
                : t("updates.restarts")}
            </span>
          {/if}
        </div>
      {:else}
        <div class="update-screen__actions">
          <Button onclick={() => updates.install()} {@attach (button) => button.focus()}>
            {updates.phase === "failed" ? t("updates.retry") : t("updates.install")}
          </Button>
          {#if !updates.mandatory}
            <Button theme="outline" onclick={() => updates.skip()}>{t("updates.later")}</Button>
          {/if}
        </div>
      {/if}

      {#if (hasNotes && !busy) || failure}
        <div class="update-screen__links">
          {#if hasNotes && !busy}
            <button type="button" class="update-screen__link" onclick={() => updates.openNotes()}>
              {t("updates.allNotes")}
            </button>
          {/if}
          {#if failure}
            <a
              class="update-screen__link"
              href="{repositoryUrl}/releases"
              target="_blank"
              rel="noreferrer"
              onclick={openExternal}
            >
              {t("updates.manual")}
            </a>
          {/if}
        </div>
      {/if}

      {#if failure}
        <span class="update-screen__error" role="alert">{failure}</span>
      {/if}
    </section>
  </div>
</div>

<style>
  .update-screen {
    position: fixed;
    inset: 32px 0 0;
    z-index: 50;
    overflow-x: hidden;
    overflow-y: auto;
    display: flex;
    background: var(--dark-background-color);
  }

  .update-screen--alert :global(::selection) {
    background: rgba(246, 116, 107, 0.35);
  }

  .update-screen__body {
    position: relative;
    margin: auto;
    padding: 24px 32px 40px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 28px;
  }

  .update-screen__content {
    position: relative;
    width: min(860px, calc(100vw - 64px));
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 24px;
    text-align: center;
  }

  .update-screen__heading {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
  }

  .update-screen__tag {
    font-size: var(--small-font-size);
    font-weight: 700;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: #ddb8ff;
  }

  .update-screen__tag--alert {
    color: #f0a3a3;
  }

  .update-screen__title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 44px;
    line-height: 1.05;
    font-weight: 700;
    color: var(--muted-color);
  }

  .update-screen__lead {
    margin: 0;
    max-width: 540px;
    font-size: 15px;
    color: #b4b6be;
  }

  .update-screen__highlights {
    margin: 0;
    padding: 0;
    list-style: none;
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(0, 260px));
    justify-content: center;
    gap: 12px;
    width: 100%;
    text-align: left;
  }

  .update-screen__highlight {
    padding: 14px 16px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    border-radius: 10px;
    border: 1px solid rgba(255, 255, 255, 0.07);
    background: rgba(18, 18, 18, 0.8);
    color: #ddb8ff;
  }

  .update-screen__highlights--alert .update-screen__highlight {
    color: #f0a3a3;
  }

  .update-screen__highlight-title {
    font-weight: 600;
    color: var(--muted-color);
  }

  .update-screen__highlight-text {
    font-size: var(--hint-font-size);
    line-height: 1.45;
    color: var(--subtle-color);
  }

  .update-screen__actions {
    display: flex;
    gap: 10px;
  }

  .update-screen__actions :global(.button--primary) {
    min-width: 220px;
  }

  .update-screen__status {
    min-height: 40px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    font-variant-numeric: tabular-nums;
  }

  .update-screen__status-title {
    font-weight: 600;
    color: var(--muted-color);
  }

  .update-screen__status-text {
    font-size: var(--small-font-size);
    color: var(--subtle-color);
  }

  .update-screen__error {
    margin-top: -12px;
    font-size: var(--small-font-size);
    color: #f6746b;
  }

  .update-screen__links {
    margin-top: -10px;
    display: flex;
    gap: 16px;
  }

  .update-screen__link {
    padding: 0;
    border: 0;
    background: transparent;
    font: inherit;
    font-size: var(--hint-font-size);
    color: var(--subtle-color);
    text-decoration: none;
    cursor: pointer;
    transition: color ease 0.2s;
  }

  .update-screen__link:hover {
    color: var(--muted-color);
  }

  @media (max-height: 680px) {
    .update-screen__body {
      padding: 16px 32px 24px;
      gap: 18px;
    }

    .update-screen__content {
      gap: 16px;
    }

    .update-screen__links {
      margin-top: -6px;
    }

    .update-screen__error {
      margin-top: -8px;
    }

    .update-screen__title {
      font-size: 34px;
    }

    .update-screen__highlight {
      padding: 10px 14px;
      flex-direction: row;
      align-items: center;
      gap: 10px;
    }

    .update-screen__highlight-text {
      display: none;
    }
  }
</style>
