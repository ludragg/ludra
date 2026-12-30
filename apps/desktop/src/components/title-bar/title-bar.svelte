<script lang="ts">
  import { getVersion } from "@tauri-apps/api/app";
  import { isTauri } from "@tauri-apps/api/core";
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import { openUrl } from "@tauri-apps/plugin-opener";
  import Logo from "@/components/logo/logo.svelte";
  import { newIssueUrl, repositoryUrl } from "@/helpers/external";
  import { t } from "@/i18n";
  import { closeWindow } from "@/services/desktop";

  const appWindow = isTauri() ? getCurrentWindow() : null;

  let maximized = $state(false);
  let version = $state("");

  $effect(() => {
    if (appWindow) {
      getVersion()
        .then((value) => (version = value))
        .catch(() => undefined);
    }
  });

  $effect(() => {
    if (!appWindow) {
      return;
    }

    const sync = async () => {
      maximized = await appWindow.isMaximized();
    };
    sync();

    const unlisten = appWindow.onResized(sync);
    return () => {
      unlisten.then((stop) => stop());
    };
  });
</script>

<header class="title-bar" data-tauri-drag-region>
  <div class="title-bar__brand" data-tauri-drag-region>
    <Logo size="tiny" />
    <span class="title-bar__name" data-tauri-drag-region>Ludra</span>
    {#if version}
      <span class="title-bar__version" data-tauri-drag-region>v{version}</span>
    {/if}
  </div>

  <div class="title-bar__links">
    <button
      class="title-bar__link"
      aria-label={t("titleBar.reportBug")}
      data-tooltip={t("titleBar.reportBug")}
      onclick={() => openUrl(newIssueUrl).catch(() => undefined)}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.8"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="M8 2l1.9 1.9M16 2l-1.9 1.9M9 7.1V6a3 3 0 0 1 6 0v1.1" />
        <path d="M12 20c-3.3 0-6-2.7-6-6v-3a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v3c0 3.3-2.7 6-6 6zM12 20v-9" />
        <path
          d="M6.5 9.5C4.6 9.3 3 7.6 3 5.5M6 13H2M3 21c0-2.1 1.7-3.9 3.8-4M20.97 5.5c0 2.1-1.6 3.8-3.5 4M22 13h-4M17.2 17c2.1.1 3.8 1.9 3.8 4"
        />
      </svg>
    </button>
    <button
      class="title-bar__link"
      aria-label={t("titleBar.repository")}
      data-tooltip={t("titleBar.repository")}
      onclick={() => openUrl(repositoryUrl).catch(() => undefined)}
    >
      <svg class="title-bar__github" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
        <path
          d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"
        />
      </svg>
    </button>
  </div>

  <div class="title-bar__controls">
    <button class="title-bar__button" aria-label={t("titleBar.minimize")} onclick={() => appWindow?.minimize()}>
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.8"
        stroke-linecap="round"
        aria-hidden="true"
      >
        <path d="M5 12h14" />
      </svg>
    </button>
    <button
      class="title-bar__button"
      aria-label={maximized ? t("titleBar.restore") : t("titleBar.maximize")}
      onclick={() => appWindow?.toggleMaximize()}
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
        {#if maximized}
          <rect x="5" y="8" width="11" height="11" rx="1.5" />
          <path d="M8 8V6.5A1.5 1.5 0 0 1 9.5 5H17.5A1.5 1.5 0 0 1 19 6.5V14.5A1.5 1.5 0 0 1 17.5 16H16" />
        {:else}
          <rect x="5" y="5" width="14" height="14" rx="1.5" />
        {/if}
      </svg>
    </button>
    <button class="title-bar__button title-bar__button--close" aria-label={t("titleBar.close")} onclick={closeWindow}>
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.8"
        stroke-linecap="round"
        aria-hidden="true"
      >
        <path d="M6 6l12 12M18 6L6 18" />
      </svg>
    </button>
  </div>
</header>

<style>
  .title-bar {
    position: relative;
    height: 32px;
    flex: none;
    display: flex;
    align-items: center;
    background: var(--dark-background-color);
    border-bottom: 1px solid var(--border-color);
    user-select: none;
  }

  .title-bar::after {
    content: "";
    position: absolute;
    left: 0;
    right: 0;
    bottom: -1px;
    height: 1px;
    background: linear-gradient(
      90deg,
      transparent,
      color-mix(in srgb, var(--brand-color) 26%, transparent) 22%,
      transparent 70%
    );
    pointer-events: none;
  }

  .title-bar__brand {
    height: 100%;
    padding: 0 12px;
    flex-grow: 1;
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .title-bar__name {
    font-family: var(--font-display);
    font-size: var(--hint-font-size);
    font-weight: 600;
    line-height: 1;
    color: var(--body-color);
    transform: translateY(1px);
  }

  .title-bar__controls {
    height: 100%;
    display: flex;
  }

  .title-bar__button {
    width: 46px;
    height: 100%;
    padding: 0;
    display: grid;
    place-items: center;
    border: 0;
    background: transparent;
    color: var(--subtle-color);
    transition: all ease 0.1s;
  }

  .title-bar__button:hover {
    background: var(--border-color);
    color: var(--muted-color);
  }

  .title-bar__button--close:hover {
    background: var(--error-color);
    color: #ffffff;
  }

  .title-bar__button svg {
    width: 14px;
  }

  .title-bar__links {
    height: 100%;
    margin-right: 6px;
    display: flex;
    align-items: center;
    gap: 2px;
  }

  .title-bar__link {
    height: 24px;
    padding: 0 5px;
    display: flex;
    align-items: center;
    border: 0;
    background: transparent;
    color: var(--subtle-color);
    transition: color ease 0.1s;
  }

  .title-bar__link:hover {
    color: var(--muted-color);
  }

  .title-bar__link:focus-visible {
    outline: none;
    color: var(--muted-color);
  }

  .title-bar__link svg {
    width: 14px;
  }

  .title-bar__link .title-bar__github {
    width: 13px;
    transform: translateY(0.3px);
  }

  .title-bar__version {
    padding: 1px 5px 2px;
    border-radius: 4px;
    background: var(--surface-color);
    border: 1px solid var(--border-color);
    font-size: 10px;
    font-weight: 600;
    line-height: 1;
    color: var(--subtle-color);
    transform: translateY(2px);
  }
</style>
