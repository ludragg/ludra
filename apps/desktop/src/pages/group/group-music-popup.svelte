<script lang="ts">
  import { onDestroy } from "svelte";
  import CallIcon from "@/components/call-icon/call-icon.svelte";
  import { t } from "@/i18n";
  import { formatMusicTime, music } from "@/stores/music.svelte";
  import { preferences } from "@/stores/preferences.svelte";

  let { onclose }: { onclose: () => void } = $props();

  const searchDelayMs = 600;
  const minSearchChars = 3;
  const skeletons = [0, 1, 2, 3];
  const youtubeLinkPattern = /(?:youtube\.com|youtu\.be)/i;
  const videoIdPattern = /^[\w-]{11}$/;

  let input = $state(music.query);
  let debounceTimer: number | undefined;

  onDestroy(() => window.clearTimeout(debounceTimer));

  const current = $derived(music.room?.current ?? null);
  const queue = $derived(music.room?.queue ?? []);
  const listenerCount = $derived(music.room?.listenerCount ?? 0);
  const readyCount = $derived(music.room?.readyCount ?? 0);
  const trimmedInput = $derived(input.trim());
  const isDirectLink = $derived(youtubeLinkPattern.test(trimmedInput) || videoIdPattern.test(trimmedInput));
  const searchingView = $derived(
    music.searching ||
      music.searched ||
      Boolean(music.searchError) ||
      trimmedInput.length >= minSearchChars ||
      isDirectLink,
  );
  const banner = $derived(music.actionError || music.notice);
  const volume = $derived(preferences.values.musicVolume);
  const statusBadge = $derived.by(() => {
    if (music.buffering) {
      if (listenerCount > 0) {
        return t("music.syncingCount", { ready: readyCount, total: listenerCount });
      }
      return t("music.syncing");
    }
    if (music.paused) {
      return t("music.paused");
    }
    return t("music.synced");
  });

  function scheduleSearch(value: string) {
    input = value;
    window.clearTimeout(debounceTimer);
    const trimmed = value.trim();
    if (!trimmed) {
      music.clearSearch();
      return;
    }
    if (youtubeLinkPattern.test(trimmed) || videoIdPattern.test(trimmed)) {
      void music.search(trimmed);
      return;
    }
    if (trimmed.length < minSearchChars) {
      return;
    }
    debounceTimer = window.setTimeout(() => {
      void music.search(trimmed);
    }, searchDelayMs);
  }

  function submitSearch(event: SubmitEvent) {
    event.preventDefault();
    window.clearTimeout(debounceTimer);
    void music.search(input);
  }

  function clearInput() {
    window.clearTimeout(debounceTimer);
    input = "";
    music.clearSearch();
  }

  function formatDuration(seconds: number): string {
    return seconds > 0 ? formatMusicTime(seconds) : t("music.live");
  }

  function onkeydown(event: KeyboardEvent) {
    if (event.key === "Escape") {
      onclose();
    }
  }

  function onpointerdown(event: PointerEvent) {
    if (event.target === event.currentTarget) {
      onclose();
    }
  }
</script>

<svelte:window {onkeydown} />

<div class="group-music-popup__backdrop" role="presentation" {onpointerdown}>
  <div class="group-music-popup" role="dialog" aria-modal="true" aria-label={t("music.title")}>
    <header class="group-music-popup__header">
      <h2 class="group-music-popup__title">{t("music.title")}</h2>
      {#if listenerCount > 0}
        <span class="group-music-popup__listeners">{t("music.listeners", { count: listenerCount })}</span>
      {/if}
      <button
        type="button"
        class="group-music-popup__listen"
        class:group-music-popup__listen--off={!music.listening}
        role="switch"
        aria-checked={music.listening}
        onclick={() => music.setListening(!music.listening)}
      >
        <span>{t("music.listen")}</span>
        <span class="group-music-popup__switch" class:group-music-popup__switch--on={music.listening} aria-hidden="true"
        ></span>
      </button>
      <button
        type="button"
        class="group-music-popup__close"
        aria-label={t("music.close")}
        data-tooltip={t("music.close")}
        onclick={onclose}
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          aria-hidden="true"
        >
          <path d="M18 6 6 18M6 6l12 12" />
        </svg>
      </button>
    </header>

    <form class="group-music-popup__search" onsubmit={submitSearch}>
      <svg
        class="group-music-popup__search-icon"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <circle cx="11" cy="11" r="8" />
        <path d="m21 21-4.3-4.3" />
      </svg>
      <input
        class="group-music-popup__input"
        type="search"
        value={input}
        placeholder={t("music.searchPlaceholder")}
        aria-label={t("music.searchPlaceholder")}
        oninput={(event) => scheduleSearch(event.currentTarget.value)}
      />
      {#if input}
        <button type="button" class="group-music-popup__clear" aria-label={t("music.clearSearch")} onclick={clearInput}>
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            aria-hidden="true"
          >
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
      {/if}
    </form>

    {#if banner}
      <div class="group-music-popup__banner" role="status">
        <svg
          class="group-music-popup__banner-icon"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
          <path d="M12 9v4M12 17h.01" />
        </svg>
        <span class="group-music-popup__banner-text">{banner}</span>
        {#if music.notice && !music.actionError}
          <button
            type="button"
            class="group-music-popup__banner-close"
            aria-label={t("music.dismissNotice")}
            onclick={() => music.dismissNotice()}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              aria-hidden="true"
            >
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        {/if}
      </div>
    {/if}

    {#if searchingView}
      <div class="group-music-popup__body">
        {#if music.searching}
          <div class="group-music-popup__list" aria-busy="true">
            {#each skeletons as item (item)}
              <div class="group-music-popup__skeleton-row">
                <span class="group-music-popup__skeleton group-music-popup__skeleton--thumb"></span>
                <div class="group-music-popup__skeleton-lines">
                  <span class="group-music-popup__skeleton group-music-popup__skeleton--title"></span>
                  <span class="group-music-popup__skeleton group-music-popup__skeleton--sub"></span>
                </div>
              </div>
            {/each}
          </div>
        {:else if music.searchError}
          <div class="group-music-popup__error">
            <p class="group-music-popup__error-title">{music.searchError}</p>
            <p class="group-music-popup__error-hint">{t("music.searchHint")}</p>
            <button type="button" class="group-music-popup__retry" onclick={() => music.search(input)}>
              {t("music.retry")}
            </button>
          </div>
        {:else if music.results.length === 0 && music.searched}
          <div class="group-music-popup__empty">
            <p class="group-music-popup__empty-desc">{t("music.noResults")}</p>
          </div>
        {:else if music.results.length > 0}
          <div class="group-music-popup__section-label">
            <span>{t("music.results")}</span>
          </div>
          <div class="group-music-popup__list">
            {#each music.results as item (item.videoId)}
              {@const thumb = music.thumbs[item.videoId] ?? ""}
              {@const isPlaying = current?.videoId === item.videoId}
              {#if item.unplayable || isPlaying}
                <div class="group-music-popup__row" class:group-music-popup__row--disabled={item.unplayable}>
                  <span class="group-music-popup__thumb">
                    {#if thumb}
                      <img src={thumb} alt="" class="group-music-popup__thumb-img" />
                    {:else}
                      <span class="group-music-popup__thumb-icon">
                        <CallIcon name="music" />
                      </span>
                    {/if}
                  </span>
                  <div class="group-music-popup__meta">
                    <span class="group-music-popup__track-title">{item.title}</span>
                    <span class="group-music-popup__track-sub">{item.author}</span>
                  </div>
                  <span class="group-music-popup__dur">{formatDuration(item.durationSeconds)}</span>
                  {#if item.unplayable}
                    <span class="group-music-popup__pill group-music-popup__pill--blocked">
                      {t("music.unplayable")}
                    </span>
                  {:else}
                    <span class="group-music-popup__pill group-music-popup__pill--playing">
                      {t("music.playingNow")}
                    </span>
                  {/if}
                </div>
              {:else}
                <button
                  type="button"
                  class="group-music-popup__row group-music-popup__row--action"
                  disabled={music.addingId === item.videoId}
                  onclick={() => music.add(item.videoId)}
                >
                  <span class="group-music-popup__thumb">
                    {#if thumb}
                      <img src={thumb} alt="" class="group-music-popup__thumb-img" />
                    {:else}
                      <span class="group-music-popup__thumb-icon">
                        <CallIcon name="music" />
                      </span>
                    {/if}
                  </span>
                  <span class="group-music-popup__meta">
                    <span class="group-music-popup__track-title">{item.title}</span>
                    <span class="group-music-popup__track-sub">{item.author}</span>
                  </span>
                  <span class="group-music-popup__dur">{formatDuration(item.durationSeconds)}</span>
                  <span class="group-music-popup__add" aria-hidden="true">
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2.2"
                      stroke-linecap="round"
                    >
                      <path d="M12 5v14M5 12h14" />
                    </svg>
                  </span>
                </button>
              {/if}
            {/each}
          </div>
        {/if}
      </div>

      {#if current}
        {@const miniThumb = music.thumbs[current.videoId] ?? ""}
        <div class="group-music-popup__dock">
          <span class="group-music-popup__dock-cover">
            {#if miniThumb}
              <img src={miniThumb} alt="" class="group-music-popup__thumb-img" />
            {:else}
              <span class="group-music-popup__thumb-icon">
                <CallIcon name="music" />
              </span>
            {/if}
          </span>
          <div class="group-music-popup__dock-info">
            <span class="group-music-popup__dock-title">{current.title}</span>
            <span class="group-music-popup__dock-time">
              {music.buffering
                ? t("music.syncing")
                : `${formatMusicTime(music.positionMs / 1000)}${current.durationSeconds > 0 ? ` / ${formatMusicTime(current.durationSeconds)}` : ""}`}
            </span>
          </div>
          <button
            type="button"
            class="group-music-popup__icon-btn"
            aria-label={music.playing ? t("music.pause") : t("music.play")}
            data-tooltip={music.playing ? t("music.pause") : t("music.play")}
            onclick={() => music.togglePlay()}
          >
            {#if music.playing}
              <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <rect x="6" y="4" width="4" height="16" rx="1" />
                <rect x="14" y="4" width="4" height="16" rx="1" />
              </svg>
            {:else}
              <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M8 5v14l11-7z" />
              </svg>
            {/if}
          </button>
          <button
            type="button"
            class="group-music-popup__icon-btn"
            aria-label={t("music.skip")}
            data-tooltip={t("music.skip")}
            onclick={() => music.skip()}
          >
            <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M5 4l10 8-10 8V4zm12 0h2v16h-2V4z" />
            </svg>
          </button>
        </div>
      {/if}
    {:else if current}
      {@const nowThumb = music.thumbs[current.videoId] ?? ""}
      <div class="group-music-popup__now">
        <div class="group-music-popup__now-top">
          <span class="group-music-popup__cover">
            {#if nowThumb}
              <img src={nowThumb} alt="" class="group-music-popup__thumb-img" />
            {:else}
              <span class="group-music-popup__cover-icon">
                <CallIcon name="music" />
              </span>
            {/if}
          </span>
          <div class="group-music-popup__now-info">
            <span class="group-music-popup__now-title">{current.title}</span>
            <span class="group-music-popup__now-sub">
              {current.addedByName
                ? `${current.author} · ${t("music.addedBy", { name: current.addedByName })}`
                : current.author}
            </span>
          </div>
          <span class="group-music-popup__sync-badge" class:group-music-popup__sync-badge--paused={music.paused}>
            {statusBadge}
          </span>
        </div>

        <div class="group-music-popup__progress-row">
          <span>{formatMusicTime(music.positionMs / 1000)}</span>
          <div class="group-music-popup__progress-track">
            <div class="group-music-popup__progress-fill" style:width="{music.progress}%"></div>
          </div>
          <span>{formatDuration(current.durationSeconds)}</span>
        </div>

        <div class="group-music-popup__controls">
          <button
            type="button"
            class="group-music-popup__ctrl group-music-popup__ctrl--primary"
            onclick={() => music.togglePlay()}
          >
            {#if music.playing}
              <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <rect x="6" y="4" width="4" height="16" rx="1" />
                <rect x="14" y="4" width="4" height="16" rx="1" />
              </svg>
              <span>{t("music.pause")}</span>
            {:else}
              <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M8 5v14l11-7z" />
              </svg>
              <span>{t("music.play")}</span>
            {/if}
          </button>
          <button type="button" class="group-music-popup__ctrl" onclick={() => music.skip()}>
            <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M5 4l10 8-10 8V4zm12 0h2v16h-2V4z" />
            </svg>
            <span>{t("music.skip")}</span>
          </button>
          <div class="group-music-popup__volume">
            <svg
              class="group-music-popup__volume-icon"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M11 5 6 9H2v6h4l5 4V5z" />
              {#if volume > 0}
                <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
              {/if}
              {#if volume > 50}
                <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
              {/if}
            </svg>
            <input
              class="group-music-popup__slider"
              type="range"
              min="0"
              max="100"
              value={volume}
              aria-label={t("music.volume")}
              style:--fill="{volume}%"
              oninput={(event) => music.setVolume(Number(event.currentTarget.value))}
            />
            <span class="group-music-popup__volume-value">{volume}%</span>
          </div>
        </div>
      </div>

      <div class="group-music-popup__body">
        <div class="group-music-popup__section-label">
          <span>{t("music.queue")}</span>
          <span>{t("music.queueCount", { count: queue.length })}</span>
        </div>
        {#if queue.length > 0}
          <div class="group-music-popup__list">
            {#each queue as item, index (item.itemId)}
              {@const itemThumb = music.thumbs[item.videoId] ?? ""}
              <div class="group-music-popup__row">
                <span class="group-music-popup__index">{index + 1}</span>
                <span class="group-music-popup__thumb group-music-popup__thumb--sm">
                  {#if itemThumb}
                    <img src={itemThumb} alt="" class="group-music-popup__thumb-img" />
                  {:else}
                    <span class="group-music-popup__thumb-icon">
                      <CallIcon name="music" />
                    </span>
                  {/if}
                </span>
                <div class="group-music-popup__meta">
                  <span class="group-music-popup__track-title">{item.title}</span>
                  <span class="group-music-popup__track-sub">
                    {item.addedByName
                      ? `${item.author} · ${t("music.addedBy", { name: item.addedByName })}`
                      : item.author}
                  </span>
                </div>
                <span class="group-music-popup__dur">{formatDuration(item.durationSeconds)}</span>
                <button
                  type="button"
                  class="group-music-popup__remove"
                  aria-label={t("music.remove")}
                  data-tooltip={t("music.remove")}
                  onclick={() => music.remove(item.itemId)}
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    aria-hidden="true"
                  >
                    <path d="M18 6 6 18M6 6l12 12" />
                  </svg>
                </button>
              </div>
            {/each}
          </div>
        {:else}
          <div class="group-music-popup__queue-empty">
            <span>{t("music.emptyBody")}</span>
          </div>
        {/if}
      </div>
    {:else}
      <div class="group-music-popup__empty">
        <span class="group-music-popup__empty-icon">
          <CallIcon name="music" />
        </span>
        <p class="group-music-popup__empty-title">{t("music.emptyTitle")}</p>
        <p class="group-music-popup__empty-desc">{t("music.emptyBody")}</p>
        <p class="group-music-popup__privacy">{t("music.privacyHint")}</p>
      </div>
    {/if}
  </div>
</div>

<style>
  .group-music-popup__backdrop {
    position: fixed;
    inset: 32px 0 0;
    z-index: 20;
    display: grid;
    place-items: center;
    background: rgba(0, 0, 0, 0.55);
  }

  .group-music-popup {
    width: min(440px, calc(100vw - 32px));
    max-height: min(560px, calc(100vh - 72px));
    padding: 14px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    border: 1px solid rgba(255, 255, 255, 0.14);
    border-radius: 10px;
    background: var(--dark-background-color);
    box-shadow: 0 16px 48px rgba(0, 0, 0, 0.6);
  }

  .group-music-popup__header {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .group-music-popup__title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 16px;
    font-weight: 700;
    color: var(--muted-color);
  }

  .group-music-popup__listeners {
    font-size: var(--tiny-font-size);
    color: var(--subtle-color);
    background: var(--surface-color);
    border: 1px solid var(--border-color);
    border-radius: 999px;
    padding: 2px 8px;
  }

  .group-music-popup__listen {
    margin-left: auto;
    padding: 0;
    border: 0;
    background: transparent;
    display: inline-flex;
    align-items: center;
    gap: 7px;
    font-size: var(--small-font-size);
    font-weight: 600;
    color: var(--muted-color);
  }

  .group-music-popup__listen--off {
    color: var(--subtle-color);
  }

  .group-music-popup__switch {
    width: 32px;
    height: 18px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.14);
    position: relative;
    flex: none;
    transition: background ease 0.15s;
  }

  .group-music-popup__switch::after {
    content: "";
    position: absolute;
    top: 2px;
    left: 2px;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: var(--muted-color);
    transition:
      left ease 0.15s,
      background ease 0.15s;
  }

  .group-music-popup__switch--on {
    background: var(--brand-color);
  }

  .group-music-popup__switch--on::after {
    left: 16px;
    background: var(--on-brand-color);
  }

  .group-music-popup__close {
    width: 26px;
    height: 26px;
    padding: 5px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--subtle-color);
    display: grid;
    place-items: center;
    flex: none;
    transition:
      background ease 0.1s,
      color ease 0.1s;
  }

  .group-music-popup__close:hover {
    background: var(--active-color);
    color: var(--muted-color);
  }

  .group-music-popup__close svg,
  .group-music-popup__clear svg,
  .group-music-popup__banner-close svg,
  .group-music-popup__add svg,
  .group-music-popup__remove svg,
  .group-music-popup__icon-btn svg {
    width: 100%;
    height: 100%;
    display: block;
  }

  .group-music-popup__search {
    height: 36px;
    padding: 0 10px;
    display: flex;
    align-items: center;
    gap: 8px;
    border: 1px solid var(--border-color);
    border-radius: 6px;
    background: var(--background-color);
    color: var(--subtle-color);
    transition: border-color ease 0.1s;
  }

  .group-music-popup__search:focus-within {
    border-color: rgba(255, 255, 255, 0.28);
  }

  .group-music-popup__search-icon {
    width: 15px;
    height: 15px;
    flex: none;
  }

  .group-music-popup__input {
    min-width: 0;
    flex: 1;
    border: 0;
    background: transparent;
    color: var(--muted-color);
    font-size: var(--hint-font-size);
    outline: none;
  }

  .group-music-popup__input::-webkit-search-cancel-button {
    display: none;
  }

  .group-music-popup__clear {
    width: 20px;
    height: 20px;
    padding: 3px;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: var(--subtle-color);
    display: grid;
    place-items: center;
    flex: none;
  }

  .group-music-popup__clear:hover {
    color: var(--muted-color);
  }

  .group-music-popup__banner {
    padding: 8px 10px;
    border-radius: 6px;
    background: rgba(255, 193, 7, 0.09);
    border: 1px solid rgba(255, 193, 7, 0.25);
    color: #ffd54f;
    font-size: var(--small-font-size);
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .group-music-popup__banner-icon {
    width: 15px;
    height: 15px;
    flex: none;
  }

  .group-music-popup__banner-text {
    min-width: 0;
    flex: 1;
  }

  .group-music-popup__banner-close {
    width: 20px;
    height: 20px;
    padding: 3px;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: inherit;
    flex: none;
  }

  .group-music-popup__now {
    padding: 10px;
    border-radius: 8px;
    background: var(--background-color);
    border: 1px solid var(--border-color);
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .group-music-popup__now-top {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .group-music-popup__cover {
    width: 48px;
    height: 48px;
    border-radius: 6px;
    overflow: hidden;
    flex: none;
    background: rgba(199, 125, 255, 0.14);
    display: grid;
    place-items: center;
  }

  .group-music-popup__cover-icon {
    width: 22px;
    height: 22px;
    color: var(--brand-color);
  }

  .group-music-popup__now-info {
    min-width: 0;
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .group-music-popup__now-title {
    font-size: var(--hint-font-size);
    font-weight: 600;
    color: var(--muted-color);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .group-music-popup__now-sub {
    font-size: var(--small-font-size);
    color: var(--subtle-color);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .group-music-popup__sync-badge {
    align-self: flex-start;
    font-size: 10px;
    font-weight: 600;
    letter-spacing: 0.03em;
    color: var(--brand-color);
    background: rgba(199, 125, 255, 0.14);
    border-radius: 4px;
    padding: 2px 6px;
    flex: none;
    white-space: nowrap;
  }

  .group-music-popup__sync-badge--paused {
    color: var(--subtle-color);
    background: var(--surface-color);
  }

  .group-music-popup__progress-row {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: var(--tiny-font-size);
    color: var(--subtle-color);
    font-variant-numeric: tabular-nums;
  }

  .group-music-popup__progress-track {
    flex: 1;
    height: 4px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.1);
    overflow: hidden;
  }

  .group-music-popup__progress-fill {
    height: 100%;
    border-radius: 999px;
    background: var(--brand-color);
    transition: width 0.2s linear;
  }

  .group-music-popup__controls {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .group-music-popup__ctrl {
    height: 30px;
    padding: 0 11px;
    border-radius: 6px;
    border: 1px solid var(--border-color);
    background: var(--surface-color);
    color: var(--muted-color);
    font-size: var(--small-font-size);
    font-weight: 600;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    transition: background ease 0.1s;
  }

  .group-music-popup__ctrl:hover {
    background: var(--active-color);
  }

  .group-music-popup__ctrl svg {
    width: 13px;
    height: 13px;
    display: block;
  }

  .group-music-popup__ctrl--primary {
    border-color: var(--brand-color);
    background: var(--brand-color);
    color: var(--on-brand-color);
  }

  .group-music-popup__ctrl--primary:hover {
    background: var(--neon-color);
  }

  .group-music-popup__volume {
    margin-left: auto;
    display: flex;
    align-items: center;
    gap: 7px;
    color: var(--subtle-color);
    font-size: var(--tiny-font-size);
    font-variant-numeric: tabular-nums;
  }

  .group-music-popup__volume-icon {
    width: 15px;
    height: 15px;
    flex: none;
  }

  .group-music-popup__slider {
    width: 72px;
    height: 4px;
    appearance: none;
    border-radius: 999px;
    background: linear-gradient(to right, var(--brand-color) var(--fill), rgba(255, 255, 255, 0.14) var(--fill));
    cursor: pointer;
  }

  .group-music-popup__slider::-webkit-slider-thumb {
    width: 12px;
    height: 12px;
    appearance: none;
    border-radius: 50%;
    background: var(--muted-color);
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.6);
  }

  .group-music-popup__volume-value {
    width: 28px;
    text-align: right;
  }

  .group-music-popup__body {
    min-height: 0;
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 8px;
    overflow: hidden;
  }

  .group-music-popup__section-label {
    font-size: var(--tiny-font-size);
    font-weight: 600;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: var(--subtle-color);
    display: flex;
    justify-content: space-between;
    align-items: center;
  }

  .group-music-popup__list {
    min-height: 0;
    flex: 1;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding-right: 2px;
  }

  .group-music-popup__row {
    width: 100%;
    padding: 7px 8px;
    border-radius: 6px;
    display: flex;
    align-items: center;
    gap: 10px;
    border: 1px solid transparent;
    background: transparent;
    text-align: left;
    transition:
      background ease 0.1s,
      border-color ease 0.1s;
  }

  .group-music-popup__row--action:disabled {
    opacity: 0.6;
  }

  .group-music-popup__row--action:hover:not(:disabled) .group-music-popup__add {
    background: rgba(199, 125, 255, 0.26);
  }

  .group-music-popup__row:hover:not(.group-music-popup__row--disabled) {
    background: var(--surface-color);
    border-color: rgba(199, 125, 255, 0.25);
  }

  .group-music-popup__row--disabled {
    opacity: 0.55;
  }

  .group-music-popup__index {
    width: 16px;
    text-align: center;
    font-size: var(--small-font-size);
    color: var(--subtle-color);
    font-variant-numeric: tabular-nums;
    flex: none;
  }

  .group-music-popup__thumb {
    width: 48px;
    height: 28px;
    border-radius: 4px;
    overflow: hidden;
    flex: none;
    background: var(--surface-color);
    display: grid;
    place-items: center;
  }

  .group-music-popup__thumb--sm {
    width: 34px;
    height: 34px;
  }

  .group-music-popup__thumb-img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .group-music-popup__thumb-icon {
    width: 14px;
    height: 14px;
    color: var(--subtle-color);
  }

  .group-music-popup__meta {
    min-width: 0;
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .group-music-popup__track-title {
    font-size: var(--hint-font-size);
    font-weight: 600;
    color: var(--muted-color);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .group-music-popup__track-sub {
    font-size: var(--tiny-font-size);
    color: var(--subtle-color);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .group-music-popup__dur {
    font-size: var(--small-font-size);
    color: var(--subtle-color);
    font-variant-numeric: tabular-nums;
    flex: none;
  }

  .group-music-popup__add {
    width: 26px;
    height: 26px;
    padding: 5px;
    border-radius: 6px;
    border: 1px solid rgba(199, 125, 255, 0.38);
    background: rgba(199, 125, 255, 0.14);
    color: var(--brand-color);
    display: grid;
    place-items: center;
    flex: none;
    transition: background ease 0.1s;
  }

  .group-music-popup__remove {
    width: 26px;
    height: 26px;
    padding: 5px;
    border-radius: 6px;
    border: 0;
    background: transparent;
    color: var(--subtle-color);
    display: grid;
    place-items: center;
    flex: none;
    transition:
      background ease 0.1s,
      color ease 0.1s;
  }

  .group-music-popup__remove:hover {
    background: var(--active-color);
    color: var(--muted-color);
  }

  .group-music-popup__pill {
    font-size: 10px;
    font-weight: 600;
    padding: 2px 7px;
    border-radius: 4px;
    white-space: nowrap;
    flex: none;
  }

  .group-music-popup__pill--playing {
    color: var(--brand-color);
    background: rgba(199, 125, 255, 0.14);
  }

  .group-music-popup__pill--blocked {
    color: var(--warning-color);
    background: rgba(255, 193, 7, 0.12);
    border: 1px solid rgba(255, 193, 7, 0.25);
  }

  .group-music-popup__dock {
    padding: 8px 10px;
    border-radius: 8px;
    background: var(--background-color);
    border: 1px solid var(--border-color);
    display: flex;
    align-items: center;
    gap: 9px;
  }

  .group-music-popup__dock-cover {
    width: 30px;
    height: 30px;
    border-radius: 4px;
    overflow: hidden;
    flex: none;
    background: rgba(199, 125, 255, 0.14);
    display: grid;
    place-items: center;
  }

  .group-music-popup__dock-info {
    min-width: 0;
    flex: 1;
    display: flex;
    flex-direction: column;
  }

  .group-music-popup__dock-title {
    font-size: var(--small-font-size);
    font-weight: 600;
    color: var(--muted-color);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .group-music-popup__dock-time {
    font-size: var(--tiny-font-size);
    color: var(--subtle-color);
    font-variant-numeric: tabular-nums;
  }

  .group-music-popup__icon-btn {
    width: 26px;
    height: 26px;
    padding: 6px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--subtle-color);
    display: grid;
    place-items: center;
    flex: none;
  }

  .group-music-popup__icon-btn:hover {
    background: var(--active-color);
    color: var(--muted-color);
  }

  .group-music-popup__empty {
    padding: 28px 14px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    text-align: center;
    gap: 10px;
  }

  .group-music-popup__empty-icon {
    width: 44px;
    height: 44px;
    padding: 11px;
    border-radius: 50%;
    background: var(--surface-color);
    border: 1px solid var(--border-color);
    color: var(--subtle-color);
    display: grid;
    place-items: center;
  }

  .group-music-popup__empty-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 15px;
    font-weight: 600;
    color: var(--muted-color);
  }

  .group-music-popup__empty-desc {
    margin: 0;
    font-size: var(--small-font-size);
    color: var(--subtle-color);
    max-width: 280px;
  }

  .group-music-popup__privacy {
    margin: 4px 0 0;
    padding: 6px 10px;
    border-radius: 6px;
    background: var(--surface-color);
    border: 1px solid var(--border-color);
    font-size: var(--tiny-font-size);
    color: var(--subtle-color);
  }

  .group-music-popup__queue-empty {
    padding: 16px 8px;
    text-align: center;
    font-size: var(--small-font-size);
    color: var(--subtle-color);
  }

  .group-music-popup__skeleton-row {
    padding: 7px 8px;
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .group-music-popup__skeleton-lines {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .group-music-popup__skeleton {
    display: block;
    border-radius: 4px;
    background: rgba(255, 255, 255, 0.08);
    animation: group-music-popup-pulse 1.2s ease-in-out infinite;
  }

  .group-music-popup__skeleton--thumb {
    width: 48px;
    height: 28px;
    flex: none;
  }

  .group-music-popup__skeleton--title {
    height: 12px;
    width: 72%;
  }

  .group-music-popup__skeleton--sub {
    height: 10px;
    width: 45%;
  }

  @keyframes group-music-popup-pulse {
    0%,
    100% {
      opacity: 0.45;
    }
    50% {
      opacity: 0.9;
    }
  }

  .group-music-popup__error {
    padding: 20px 14px;
    border-radius: 8px;
    background: rgba(225, 29, 72, 0.07);
    border: 1px solid rgba(225, 29, 72, 0.22);
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 10px;
  }

  .group-music-popup__error-title {
    margin: 0;
    font-size: var(--hint-font-size);
    font-weight: 600;
    color: #f6746b;
  }

  .group-music-popup__error-hint {
    margin: 0;
    font-size: var(--small-font-size);
    color: var(--subtle-color);
  }

  .group-music-popup__retry {
    height: 30px;
    padding: 0 12px;
    border-radius: 6px;
    border: 1px solid rgba(255, 255, 255, 0.14);
    background: transparent;
    color: var(--muted-color);
    font-size: var(--small-font-size);
    font-weight: 600;
  }

  .group-music-popup__retry:hover {
    background: var(--active-color);
  }
</style>
