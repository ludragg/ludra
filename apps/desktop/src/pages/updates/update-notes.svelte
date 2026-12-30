<script lang="ts">
  import { Button } from "@/components";
  import { noteIcons, type Release } from "@/changelog";
  import { t } from "@/i18n";
  import { preferences } from "@/stores/preferences.svelte";
  import { updates } from "@/stores/updates.svelte";

  let { release, installed }: { release: Release; installed: boolean } = $props();

  const notes = $derived(release.notes[preferences.values.language] ?? release.notes.pt);
  const features = $derived(notes.features.filter(({ title }) => title));
  const others = $derived(notes.features.filter(({ title }) => !title));
  const alert = $derived(!installed && updates.mandatory);

  function close() {
    if (installed) {
      updates.dismissNotes();
    } else {
      updates.closeNotes();
    }
  }

  function onkeydown(event: KeyboardEvent) {
    if (event.key === "Escape") {
      close();
    }
  }
</script>

<svelte:window {onkeydown} />

<div
  class="update-notes"
  class:update-notes--alert={alert}
  role="dialog"
  aria-modal="true"
  aria-labelledby="update-notes-title"
>
  <div class="update-notes__scroll">
    <article class="update-notes__article">
      <header class="update-notes__header">
        <h1 id="update-notes-title" class="update-notes__title">
          {t("updates.notesTitle", { version: release.version })}
        </h1>
        {#if notes.summary}
          <p class="update-notes__summary">{notes.summary}</p>
        {/if}
      </header>

      {#if features.length > 0 || others.length > 0}
        <section class="update-notes__section">
          <h2 class="update-notes__heading">{t("updates.features")}</h2>
          {#each features as item (item.title)}
            <div class="update-notes__feature">
              <span class="update-notes__icon">
                <svg
                  width="20"
                  height="20"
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
              </span>
              <div class="update-notes__feature-body">
                <h3 class="update-notes__feature-title">{item.title}</h3>
                {#if item.text}
                  <p class="update-notes__text">{item.text}</p>
                {/if}
              </div>
            </div>
          {/each}
          {#if others.length > 0}
            <ul class="update-notes__list">
              {#each others as item (item.text)}
                <li class="update-notes__row"><span class="update-notes__text">{item.text}</span></li>
              {/each}
            </ul>
          {/if}
        </section>
      {/if}

      {#if notes.fixes.length > 0}
        <section class="update-notes__section">
          <h2 class="update-notes__heading">{t("updates.fixes")}</h2>
          <ul class="update-notes__list">
            {#each notes.fixes as item (item.title + item.text)}
              <li class="update-notes__row">
                <svg
                  class="update-notes__check"
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2.2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <path d="M5 12l5 5L20 7"></path>
                </svg>
                <span class="update-notes__fix">
                  {#if item.title}
                    <span class="update-notes__fix-title">{item.title}</span>
                  {/if}
                  {#if item.text}
                    <span class="update-notes__text">{item.text}</span>
                  {/if}
                </span>
              </li>
            {/each}
          </ul>
        </section>
      {/if}
    </article>
  </div>

  <footer class="update-notes__footer">
    <div class="update-notes__actions">
      {#if installed}
        <Button onclick={close} {@attach (button) => button.focus()}>{t("updates.close")}</Button>
      {:else}
        <Button theme="outline" onclick={close}>
          <svg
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
            <path d="M15 18l-6-6 6-6"></path>
          </svg>
          {t("updates.back")}
        </Button>
        <Button onclick={() => updates.install()} {@attach (button) => button.focus()}>{t("updates.install")}</Button>
      {/if}
    </div>
  </footer>
</div>

<style>
  .update-notes {
    --notes-glow: 199, 125, 255;
    --notes-accent: #ddb8ff;
    position: fixed;
    inset: 32px 0 0;
    z-index: 50;
    display: flex;
    flex-direction: column;
    background: var(--dark-background-color);
  }

  .update-notes--alert {
    --notes-glow: 246, 116, 107;
    --notes-accent: #f0a3a3;
  }

  .update-notes--alert :global(::selection) {
    background: rgba(246, 116, 107, 0.35);
  }

  .update-notes__scroll {
    min-height: 0;
    flex-grow: 1;
    overflow-y: auto;
    scrollbar-gutter: stable;
    background: radial-gradient(
      ellipse 900px 420px at 50% -120px,
      rgba(var(--notes-glow), 0.12),
      rgba(var(--notes-glow), 0) 70%
    );
  }

  .update-notes__article {
    max-width: 680px;
    margin: 0 auto;
    padding: 56px 24px 40px;
    display: flex;
    flex-direction: column;
    gap: 40px;
  }

  .update-notes__header {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .update-notes__title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 40px;
    line-height: 1.05;
    font-weight: 700;
    color: var(--muted-color);
  }

  .update-notes__summary {
    margin: 0;
    font-size: 15px;
    color: #b4b6be;
  }

  .update-notes__section {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .update-notes__heading {
    margin: 0;
    font-family: var(--font-display);
    font-size: 18px;
    font-weight: 600;
    color: var(--muted-color);
  }

  .update-notes__feature {
    padding: 18px;
    display: flex;
    gap: 16px;
    border-radius: 12px;
    border: 1px solid rgba(255, 255, 255, 0.06);
    background: rgba(255, 255, 255, 0.03);
  }

  .update-notes__icon {
    flex: none;
    width: 40px;
    height: 40px;
    display: grid;
    place-items: center;
    border-radius: 10px;
    background: rgba(var(--notes-glow), 0.12);
    color: var(--notes-accent);
  }

  .update-notes__feature-body {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .update-notes__feature-title {
    margin: 0;
    font-size: 15px;
    font-weight: 600;
    color: var(--muted-color);
  }

  .update-notes__text {
    margin: 0;
    color: #a6a8b0;
  }

  .update-notes__list {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
  }

  .update-notes__row {
    padding: 12px 0;
    display: flex;
    gap: 12px;
    border-top: 1px solid rgba(255, 255, 255, 0.06);
  }

  .update-notes__check {
    flex: none;
    margin-top: 3px;
    color: var(--subtle-color);
  }

  .update-notes__fix {
    display: flex;
    flex-direction: column;
  }

  .update-notes__fix-title {
    font-weight: 600;
    color: var(--muted-color);
  }

  .update-notes__footer {
    flex: none;
    padding: 14px 24px;
    border-top: 1px solid rgba(255, 255, 255, 0.06);
  }

  .update-notes__actions {
    max-width: 632px;
    margin: 0 auto;
    display: flex;
    justify-content: flex-end;
    gap: 10px;
  }
</style>
