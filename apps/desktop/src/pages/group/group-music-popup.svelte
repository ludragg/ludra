<script lang="ts">
  import { onDestroy } from "svelte";
  import CallIcon from "@/components/call-icon/call-icon.svelte";
  import { t } from "@/i18n";
  import { formatMusicTime, music } from "@/stores/music.svelte";
  import { preferences } from "@/stores/preferences.svelte";

  let { onclose }: { onclose: () => void } = $props();

  const addedFeedbackMs = 1600;
  const skeletons = [0, 1, 2, 3];
  const youtubeLinkPattern = /(?:youtube\.com|youtu\.be)/i;
  const videoIdPattern = /^[\w-]{11}$/;

  let input = $state(music.query);
  let addedIds = $state<Record<string, boolean>>({});
  let queuePulse = $state(false);
  let queuePulseTimer: number | undefined;
  const addedTimers = new Map<string, number>();

  onDestroy(() => {
    window.clearTimeout(queuePulseTimer);
    for (const timer of addedTimers.values()) {
      window.clearTimeout(timer);
    }
    addedTimers.clear();
  });

  const current = $derived(music.room?.current ?? null);
  const queue = $derived(music.room?.queue ?? []);
  const listenerCount = $derived(music.room?.listenerCount ?? 0);
  const readyCount = $derived(music.room?.readyCount ?? 0);
  const trimmedInput = $derived(input.trim());
  const isDirectLink = $derived(youtubeLinkPattern.test(trimmedInput) || videoIdPattern.test(trimmedInput));
  const searchingView = $derived(music.searching || music.searched || Boolean(music.searchError));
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

  function handleInput(value: string) {
    input = value;
    const trimmed = value.trim();
    if (!trimmed) {
      music.clearSearch();
      return;
    }
    if (youtubeLinkPattern.test(trimmed) || videoIdPattern.test(trimmed)) {
      void music.search(trimmed);
    }
  }

  function submitSearch(event: SubmitEvent) {
    event.preventDefault();
    if (!trimmedInput) {
      music.clearSearch();
      return;
    }
    void music.search(trimmedInput);
  }

  function clearInput() {
    input = "";
    music.clearSearch();
  }

  async function addTrack(videoId: string) {
    const clearAfter = isDirectLink;
    const ok = await music.add(videoId);
    if (!ok) {
      return;
    }
    if (clearAfter) {
      clearInput();
      return;
    }
    window.clearTimeout(addedTimers.get(videoId));
    addedIds = { ...addedIds, [videoId]: true };
    addedTimers.set(
      videoId,
      window.setTimeout(() => {
        addedTimers.delete(videoId);
        const next = { ...addedIds };
        delete next[videoId];
        addedIds = next;
      }, addedFeedbackMs),
    );
    queuePulse = false;
    window.clearTimeout(queuePulseTimer);
    requestAnimationFrame(() => {
      queuePulse = true;
      queuePulseTimer = window.setTimeout(() => {
        queuePulse = false;
      }, 450);
    });
  }

  function formatDuration(seconds: number): string {
    return seconds > 0 ? formatMusicTime(seconds) : t("music.live");
  }

  function onkeydown(event: KeyboardEvent) {
    if (event.key !== "Escape" || event.defaultPrevented || document.querySelector('[aria-modal="true"]')) {
      return;
    }
    if (input || searchingView) {
      clearInput();
      return;
    }
    onclose();
  }
</script>

<svelte:window {onkeydown} />

<aside class="group-music-panel" aria-label={t("music.title")}>
  <header class="group-music-panel__header">
    <h2 class="group-music-panel__title">{t("music.title")}</h2>
    {#if listenerCount > 0}
      <span class="group-music-panel__listeners">{t("music.listeners", { count: listenerCount })}</span>
    {/if}
    <button
      type="button"
      class="group-music-panel__listen"
      class:group-music-panel__listen--off={!music.listening}
      role="switch"
      aria-checked={music.listening}
      onclick={() => music.setListening(!music.listening)}
    >
      <span>{t("music.listen")}</span>
      <span class="group-music-panel__switch" class:group-music-panel__switch--on={music.listening} aria-hidden="true"
      ></span>
    </button>
    <button
      type="button"
      class="group-music-panel__close"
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

  <div class="group-music-panel__scroll">
    <div class="group-music-panel__top">
      <form class="group-music-panel__search" onsubmit={submitSearch}>
        <input
          class="group-music-panel__input"
          type="search"
          value={input}
          placeholder={t("music.searchPlaceholder")}
          aria-label={t("music.searchPlaceholder")}
          oninput={(event) => handleInput(event.currentTarget.value)}
        />
        {#if input}
          <button
            type="button"
            class="group-music-panel__clear"
            aria-label={t("music.clearSearch")}
            onclick={clearInput}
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
        <button
          type="submit"
          class="group-music-panel__search-btn"
          class:group-music-panel__search-btn--ready={Boolean(trimmedInput)}
          disabled={!trimmedInput}
          aria-label={t("music.searchSubmit")}
          data-tooltip={t("music.searchSubmit")}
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
            <circle cx="11" cy="11" r="8" />
            <path d="m21 21-4.3-4.3" />
          </svg>
        </button>
      </form>

      {#if banner}
        <div class="group-music-panel__banner" role="status">
          <svg
            class="group-music-panel__banner-icon"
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
          <span class="group-music-panel__banner-text">{banner}</span>
          {#if music.notice && !music.actionError}
            <button
              type="button"
              class="group-music-panel__banner-close"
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
    </div>

    {#if searchingView}
      <div class="group-music-panel__body">
        {#if music.searching}
          <div class="group-music-panel__list" aria-busy="true">
            {#each skeletons as item (item)}
              <div class="group-music-panel__skeleton-row">
                <span class="group-music-panel__skeleton group-music-panel__skeleton--thumb"></span>
                <div class="group-music-panel__skeleton-lines">
                  <span class="group-music-panel__skeleton group-music-panel__skeleton--title"></span>
                  <span class="group-music-panel__skeleton group-music-panel__skeleton--sub"></span>
                </div>
              </div>
            {/each}
          </div>
        {:else if music.searchError}
          <div class="group-music-panel__error">
            <p class="group-music-panel__error-title">{music.searchError}</p>
            <p class="group-music-panel__error-hint">{t("music.searchHint")}</p>
            <button type="button" class="group-music-panel__retry" onclick={() => music.search(input)}>
              {t("music.retry")}
            </button>
          </div>
        {:else if music.results.length === 0 && music.searched}
          <div class="group-music-panel__empty">
            <p class="group-music-panel__empty-desc">{t("music.noResults")}</p>
          </div>
        {:else if music.results.length > 0}
          <div class="group-music-panel__section-label">
            <span>{t("music.results")}</span>
            {#if current}
              <button
                type="button"
                class="group-music-panel__back"
                class:group-music-panel__back--pulse={queuePulse}
                onclick={clearInput}
              >
                {queue.length > 0 ? `${t("music.backToQueue")} (${queue.length})` : t("music.backToQueue")}
              </button>
            {/if}
          </div>
          <div class="group-music-panel__list">
            {#each music.results as item (item.videoId)}
              {@const thumb = music.thumbs[item.videoId] ?? ""}
              {@const isPlaying = current?.videoId === item.videoId}
              {@const isAdding = music.addingId === item.videoId}
              {@const isAdded = Boolean(addedIds[item.videoId])}
              {#if item.unplayable || isPlaying}
                <div class="group-music-panel__row" class:group-music-panel__row--disabled={item.unplayable}>
                  <span class="group-music-panel__thumb">
                    {#if thumb}
                      <img src={thumb} alt="" class="group-music-panel__thumb-img" />
                    {:else}
                      <span class="group-music-panel__thumb-icon">
                        <CallIcon name="music" />
                      </span>
                    {/if}
                  </span>
                  <div class="group-music-panel__meta">
                    <span class="group-music-panel__track-title" data-tooltip={item.title}>{item.title}</span>
                    <span class="group-music-panel__track-sub">{item.author}</span>
                  </div>
                  {#if item.unplayable}
                    <span class="group-music-panel__pill group-music-panel__pill--blocked">
                      {t("music.unplayable")}
                    </span>
                  {:else}
                    <span class="group-music-panel__pill group-music-panel__pill--playing">
                      {t("music.playingNow")}
                    </span>
                  {/if}
                </div>
              {:else}
                <button
                  type="button"
                  class="group-music-panel__row group-music-panel__row--action"
                  class:group-music-panel__row--added={isAdded}
                  disabled={isAdding}
                  onclick={() => void addTrack(item.videoId)}
                >
                  <span class="group-music-panel__thumb">
                    {#if thumb}
                      <img src={thumb} alt="" class="group-music-panel__thumb-img" />
                    {:else}
                      <span class="group-music-panel__thumb-icon">
                        <CallIcon name="music" />
                      </span>
                    {/if}
                  </span>
                  <span class="group-music-panel__meta">
                    <span class="group-music-panel__track-title" data-tooltip={item.title}>{item.title}</span>
                    <span class="group-music-panel__track-sub">{item.author}</span>
                  </span>
                  {#if isAdded}
                    <span class="group-music-panel__added-label">{t("music.added")}</span>
                  {:else}
                    <span class="group-music-panel__dur">{formatDuration(item.durationSeconds)}</span>
                  {/if}
                  <span
                    class="group-music-panel__add"
                    class:group-music-panel__add--adding={isAdding}
                    class:group-music-panel__add--added={isAdded}
                    aria-hidden="true"
                  >
                    {#if isAdding}
                      <svg
                        class="group-music-panel__spinner"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2.4"
                      >
                        <path d="M21 12a9 9 0 1 1-6.2-8.56" stroke-linecap="round" />
                      </svg>
                    {:else if isAdded}
                      <svg
                        class="group-music-panel__check"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2.6"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                      >
                        <path d="M5 13l4 4L19 7" />
                      </svg>
                    {:else}
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2.2"
                        stroke-linecap="round"
                      >
                        <path d="M12 5v14M5 12h14" />
                      </svg>
                    {/if}
                  </span>
                </button>
              {/if}
            {/each}
          </div>
        {/if}
      </div>
    {:else if current}
      {@const nowThumb = music.thumbs[current.videoId] ?? ""}
      <section class="group-music-panel__now" aria-label={t("music.nowPlaying")}>
        <div class="group-music-panel__now-head">
          <span class="group-music-panel__now-label">{t("music.nowPlaying")}</span>
          <span class="group-music-panel__sync-badge" class:group-music-panel__sync-badge--paused={music.paused}>
            {statusBadge}
          </span>
        </div>

        <div class="group-music-panel__now-top">
          <span class="group-music-panel__cover">
            {#if nowThumb}
              <img src={nowThumb} alt="" class="group-music-panel__thumb-img" />
            {:else}
              <span class="group-music-panel__cover-icon">
                <CallIcon name="music" />
              </span>
            {/if}
          </span>
          <div class="group-music-panel__now-info">
            <strong class="group-music-panel__now-title" data-tooltip={current.title}>{current.title}</strong>
            <span class="group-music-panel__now-sub">
              {current.addedByName
                ? `${current.author} · ${t("music.addedBy", { name: current.addedByName })}`
                : current.author}
            </span>
          </div>
        </div>

        <div class="group-music-panel__progress-row">
          <span>{formatMusicTime(music.positionMs / 1000)}</span>
          <div class="group-music-panel__progress-track">
            <div class="group-music-panel__progress-fill" style:width="{music.progress}%"></div>
          </div>
          <span>{formatDuration(current.durationSeconds)}</span>
        </div>

        <div class="group-music-panel__controls">
          <button
            type="button"
            class="group-music-panel__ctrl group-music-panel__ctrl--primary"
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
          <button type="button" class="group-music-panel__ctrl" onclick={() => music.skip()}>
            <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M5 4l10 8-10 8V4zm12 0h2v16h-2V4z" />
            </svg>
            <span>{t("music.skip")}</span>
          </button>
        </div>

        {#if !music.listening}
          <button type="button" class="group-music-panel__listen-cta" onclick={() => music.setListening(true)}>
            {t("music.listenPrompt")}
          </button>
        {/if}

        <div class="group-music-panel__volume">
          <svg
            class="group-music-panel__volume-icon"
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
            class="group-music-panel__slider"
            type="range"
            min="0"
            max="100"
            value={volume}
            aria-label={t("music.volume")}
            style:--fill="{volume}%"
            oninput={(event) => music.setVolume(Number(event.currentTarget.value))}
          />
          <span class="group-music-panel__volume-value">{volume}%</span>
        </div>
      </section>

      <section class="group-music-panel__body" aria-label={t("music.queue")}>
        <div class="group-music-panel__section-label">
          <span>{t("music.queue")}</span>
          <span>{t("music.queueCount", { count: queue.length })}</span>
        </div>
        {#if queue.length > 0}
          <div class="group-music-panel__list">
            {#each queue as item, index (item.itemId)}
              {@const itemThumb = music.thumbs[item.videoId] ?? ""}
              <div class="group-music-panel__row group-music-panel__row--queued">
                <span class="group-music-panel__index">{index + 1}</span>
                <span class="group-music-panel__thumb group-music-panel__thumb--sm">
                  {#if itemThumb}
                    <img src={itemThumb} alt="" class="group-music-panel__thumb-img" />
                  {:else}
                    <span class="group-music-panel__thumb-icon">
                      <CallIcon name="music" />
                    </span>
                  {/if}
                </span>
                <div class="group-music-panel__meta">
                  <span class="group-music-panel__track-title" data-tooltip={item.title}>{item.title}</span>
                  <span class="group-music-panel__track-sub">
                    {item.addedByName
                      ? `${item.author} · ${t("music.addedBy", { name: item.addedByName })}`
                      : item.author}
                  </span>
                </div>
                <span class="group-music-panel__dur">{formatDuration(item.durationSeconds)}</span>
                <button
                  type="button"
                  class="group-music-panel__remove"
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
          <div class="group-music-panel__queue-empty">
            <span>{t("music.queueEmpty")}</span>
          </div>
        {/if}
      </section>
    {:else}
      <div class="group-music-panel__empty">
        <span class="group-music-panel__empty-icon">
          <CallIcon name="music" />
        </span>
        <p class="group-music-panel__empty-title">{t("music.emptyTitle")}</p>
        <p class="group-music-panel__empty-desc">{t("music.emptyBody")}</p>
        <p class="group-music-panel__privacy">{t("music.privacyHint")}</p>
      </div>
    {/if}
  </div>

  {#if searchingView && current}
    {@const miniThumb = music.thumbs[current.videoId] ?? ""}
    <div class="group-music-panel__dock">
      <button type="button" class="group-music-panel__dock-main" onclick={clearInput}>
        <span class="group-music-panel__dock-cover">
          {#if miniThumb}
            <img src={miniThumb} alt="" class="group-music-panel__thumb-img" />
          {:else}
            <span class="group-music-panel__thumb-icon">
              <CallIcon name="music" />
            </span>
          {/if}
        </span>
        <span class="group-music-panel__dock-info">
          <span class="group-music-panel__dock-title">{current.title}</span>
          <span class="group-music-panel__dock-time">
            {music.buffering
              ? t("music.syncing")
              : `${formatMusicTime(music.positionMs / 1000)}${current.durationSeconds > 0 ? ` / ${formatMusicTime(current.durationSeconds)}` : ""}`}
          </span>
        </span>
      </button>
      <button
        type="button"
        class="group-music-panel__icon-btn"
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
        class="group-music-panel__icon-btn"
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
</aside>

<style>
  .group-music-panel {
    width: 320px;
    flex: none;
    min-height: 0;
    display: flex;
    flex-direction: column;
    background: var(--background-color);
    border-left: 1px solid var(--border-color);
    overflow: hidden;
  }

  .group-music-panel__header {
    padding: 12px 12px 10px;
    border-bottom: 1px solid var(--border-color);
    display: flex;
    align-items: center;
    gap: 8px;
    flex: none;
  }

  .group-music-panel__title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 15px;
    font-weight: 700;
    color: var(--muted-color);
  }

  .group-music-panel__listeners {
    font-size: var(--tiny-font-size);
    color: var(--subtle-color);
    background: var(--surface-color);
    border: 1px solid var(--border-color);
    border-radius: 999px;
    padding: 2px 7px;
    white-space: nowrap;
  }

  .group-music-panel__listen {
    margin-left: auto;
    padding: 0;
    border: 0;
    background: transparent;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: var(--small-font-size);
    font-weight: 600;
    color: var(--muted-color);
    flex: none;
  }

  .group-music-panel__listen--off {
    color: var(--subtle-color);
  }

  .group-music-panel__switch {
    width: 30px;
    height: 17px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.14);
    position: relative;
    flex: none;
    transition: background ease 0.15s;
  }

  .group-music-panel__switch::after {
    content: "";
    position: absolute;
    top: 2px;
    left: 2px;
    width: 13px;
    height: 13px;
    border-radius: 50%;
    background: var(--muted-color);
    transition:
      left ease 0.15s,
      background ease 0.15s;
  }

  .group-music-panel__switch--on {
    background: var(--brand-color);
  }

  .group-music-panel__switch--on::after {
    left: 15px;
    background: var(--on-brand-color);
  }

  .group-music-panel__close {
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

  .group-music-panel__close:hover {
    background: var(--active-color);
    color: var(--muted-color);
  }

  .group-music-panel__close svg,
  .group-music-panel__clear svg,
  .group-music-panel__banner-close svg,
  .group-music-panel__add svg,
  .group-music-panel__remove svg,
  .group-music-panel__icon-btn svg {
    width: 100%;
    height: 100%;
    display: block;
  }

  .group-music-panel__scroll {
    min-height: 0;
    flex: 1;
    overflow-y: auto;
    padding: 10px 12px 12px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .group-music-panel__top {
    display: flex;
    flex-direction: column;
    gap: 8px;
    flex: none;
  }

  .group-music-panel__search {
    height: 34px;
    padding: 0 6px 0 10px;
    display: flex;
    align-items: center;
    gap: 4px;
    border: 1px solid var(--border-color);
    border-radius: 6px;
    background: var(--dark-background-color);
    color: var(--subtle-color);
    transition: border-color ease 0.1s;
  }

  .group-music-panel__search:focus-within {
    border-color: var(--brand-color);
  }

  .group-music-panel__search-btn {
    width: 24px;
    height: 24px;
    padding: 4px;
    border: 0;
    border-radius: 5px;
    background: transparent;
    color: var(--subtle-color);
    display: grid;
    place-items: center;
    flex: none;
    transition:
      background ease 0.1s,
      color ease 0.1s;
  }

  .group-music-panel__search-btn svg {
    width: 100%;
    height: 100%;
    display: block;
  }

  .group-music-panel__search-btn--ready {
    color: var(--brand-color);
  }

  .group-music-panel__search-btn--ready:hover {
    background: color-mix(in srgb, var(--brand-color) 16%, transparent);
  }

  .group-music-panel__input {
    min-width: 0;
    flex: 1;
    border: 0;
    background: transparent;
    color: var(--muted-color);
    font-size: var(--small-font-size);
    outline: none;
  }

  .group-music-panel__input::-webkit-search-cancel-button {
    display: none;
  }

  .group-music-panel__clear {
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

  .group-music-panel__clear:hover {
    color: var(--muted-color);
  }

  .group-music-panel__banner {
    padding: 8px 10px;
    border-radius: 6px;
    background: rgba(255, 193, 7, 0.09);
    border: 1px solid rgba(255, 193, 7, 0.25);
    color: #ffd54f;
    font-size: var(--tiny-font-size);
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .group-music-panel__banner-icon {
    width: 14px;
    height: 14px;
    flex: none;
  }

  .group-music-panel__banner-text {
    min-width: 0;
    flex: 1;
  }

  .group-music-panel__banner-close {
    width: 20px;
    height: 20px;
    padding: 3px;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: inherit;
    flex: none;
  }

  .group-music-panel__now {
    padding: 12px;
    border-radius: 8px;
    background: var(--dark-background-color);
    border: 1px solid var(--border-color);
    display: flex;
    flex-direction: column;
    gap: 10px;
    flex: none;
  }

  .group-music-panel__now-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .group-music-panel__now-label {
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--subtle-color);
  }

  .group-music-panel__sync-badge {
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

  .group-music-panel__sync-badge--paused {
    color: var(--subtle-color);
    background: var(--surface-color);
  }

  .group-music-panel__now-top {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .group-music-panel__cover {
    width: 52px;
    height: 52px;
    border-radius: 6px;
    overflow: hidden;
    flex: none;
    background: rgba(199, 125, 255, 0.14);
    display: grid;
    place-items: center;
  }

  .group-music-panel__cover-icon {
    width: 22px;
    height: 22px;
    color: var(--brand-color);
  }

  .group-music-panel__now-info {
    min-width: 0;
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .group-music-panel__now-title {
    font-size: var(--hint-font-size);
    font-weight: 600;
    line-height: 1.25;
    color: var(--muted-color);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .group-music-panel__now-sub {
    font-size: var(--tiny-font-size);
    color: var(--subtle-color);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .group-music-panel__progress-row {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: var(--tiny-font-size);
    color: var(--subtle-color);
    font-variant-numeric: tabular-nums;
  }

  .group-music-panel__progress-track {
    flex: 1;
    height: 4px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.1);
    overflow: hidden;
  }

  .group-music-panel__progress-fill {
    height: 100%;
    border-radius: 999px;
    background: var(--brand-color);
    transition: width 0.2s linear;
  }

  .group-music-panel__controls {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .group-music-panel__ctrl {
    flex: 1;
    height: 32px;
    padding: 0 10px;
    border-radius: 6px;
    border: 1px solid var(--border-color);
    background: var(--surface-color);
    color: var(--muted-color);
    font-size: var(--small-font-size);
    font-weight: 600;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    transition: background ease 0.1s;
  }

  .group-music-panel__ctrl:hover {
    background: var(--active-color);
  }

  .group-music-panel__ctrl svg {
    width: 13px;
    height: 13px;
    display: block;
    flex: none;
  }

  .group-music-panel__ctrl--primary {
    border-color: var(--brand-color);
    background: var(--brand-color);
    color: var(--on-brand-color);
  }

  .group-music-panel__ctrl--primary:hover {
    background: var(--neon-color);
  }

  .group-music-panel__listen-cta {
    padding: 7px 9px;
    border-radius: 6px;
    border: 1px solid rgba(199, 125, 255, 0.35);
    background: rgba(199, 125, 255, 0.12);
    color: var(--brand-color);
    font-size: var(--tiny-font-size);
    font-weight: 600;
    text-align: center;
    line-height: 1.35;
    transition: background ease 0.1s;
  }

  .group-music-panel__listen-cta:hover {
    background: rgba(199, 125, 255, 0.22);
  }

  .group-music-panel__volume {
    display: flex;
    align-items: center;
    gap: 8px;
    color: var(--subtle-color);
    font-size: var(--tiny-font-size);
    font-variant-numeric: tabular-nums;
  }

  .group-music-panel__volume-icon {
    width: 14px;
    height: 14px;
    flex: none;
  }

  .group-music-panel__slider {
    min-width: 0;
    flex: 1;
    height: 4px;
    appearance: none;
    border-radius: 999px;
    background: linear-gradient(to right, var(--brand-color) var(--fill), rgba(255, 255, 255, 0.14) var(--fill));
    cursor: pointer;
  }

  .group-music-panel__slider::-webkit-slider-thumb {
    width: 12px;
    height: 12px;
    appearance: none;
    border-radius: 50%;
    background: var(--muted-color);
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.6);
  }

  .group-music-panel__volume-value {
    width: 28px;
    text-align: right;
    flex: none;
  }

  .group-music-panel__body {
    display: flex;
    flex-direction: column;
    gap: 8px;
    flex: none;
  }

  .group-music-panel__section-label {
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--subtle-color);
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex: none;
  }

  .group-music-panel__back {
    border: 0;
    padding: 0;
    background: transparent;
    color: var(--brand-color);
    font-size: var(--tiny-font-size);
    font-weight: 600;
    text-transform: none;
    letter-spacing: 0;
  }

  .group-music-panel__back:hover {
    text-decoration: underline;
  }

  .group-music-panel__list {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .group-music-panel__row {
    width: 100%;
    padding: 6px 8px;
    border-radius: 6px;
    display: flex;
    align-items: center;
    gap: 8px;
    border: 1px solid transparent;
    background: transparent;
    text-align: left;
    transition:
      background ease 0.1s,
      border-color ease 0.1s;
  }

  .group-music-panel__row--queued {
    background: var(--surface-color);
  }

  .group-music-panel__row--action:disabled {
    opacity: 0.6;
  }

  .group-music-panel__row--action:hover:not(:disabled) .group-music-panel__add {
    background: rgba(199, 125, 255, 0.26);
  }

  .group-music-panel__row:hover:not(.group-music-panel__row--disabled) {
    background: var(--surface-color);
    border-color: rgba(199, 125, 255, 0.25);
  }

  .group-music-panel__row--disabled {
    opacity: 0.55;
  }

  .group-music-panel__index {
    width: 14px;
    text-align: center;
    font-size: var(--tiny-font-size);
    color: var(--subtle-color);
    font-variant-numeric: tabular-nums;
    flex: none;
  }

  .group-music-panel__thumb {
    width: 44px;
    height: 26px;
    border-radius: 4px;
    overflow: hidden;
    flex: none;
    background: var(--dark-background-color);
    display: grid;
    place-items: center;
  }

  .group-music-panel__thumb--sm {
    width: 32px;
    height: 32px;
  }

  .group-music-panel__thumb-img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .group-music-panel__thumb-icon {
    width: 14px;
    height: 14px;
    color: var(--subtle-color);
  }

  .group-music-panel__meta {
    min-width: 0;
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .group-music-panel__track-title {
    font-size: var(--small-font-size);
    font-weight: 600;
    color: var(--muted-color);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .group-music-panel__track-sub {
    font-size: var(--tiny-font-size);
    color: var(--subtle-color);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .group-music-panel__dur {
    font-size: var(--tiny-font-size);
    color: var(--subtle-color);
    font-variant-numeric: tabular-nums;
    flex: none;
  }

  .group-music-panel__add {
    width: 24px;
    height: 24px;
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

  .group-music-panel__remove {
    width: 24px;
    height: 24px;
    padding: 5px;
    border-radius: 5px;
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

  .group-music-panel__remove:hover {
    background: var(--active-color);
    color: var(--muted-color);
  }

  .group-music-panel__pill {
    font-size: 10px;
    font-weight: 600;
    padding: 2px 6px;
    border-radius: 4px;
    white-space: nowrap;
    flex: none;
  }

  .group-music-panel__pill--playing {
    color: var(--brand-color);
    background: rgba(199, 125, 255, 0.14);
  }

  .group-music-panel__pill--blocked {
    color: var(--warning-color);
    background: rgba(255, 193, 7, 0.12);
    border: 1px solid rgba(255, 193, 7, 0.25);
  }

  .group-music-panel__dock {
    margin: 8px 12px 12px;
    padding: 7px 8px;
    border-radius: 8px;
    background: var(--dark-background-color);
    border: 1px solid var(--border-color);
    display: flex;
    align-items: center;
    gap: 6px;
    flex: none;
  }

  .group-music-panel__dock-main {
    min-width: 0;
    flex: 1;
    padding: 0;
    border: 0;
    background: transparent;
    display: flex;
    align-items: center;
    gap: 8px;
    text-align: left;
  }

  .group-music-panel__dock-cover {
    width: 30px;
    height: 30px;
    border-radius: 4px;
    overflow: hidden;
    flex: none;
    background: rgba(199, 125, 255, 0.14);
    display: grid;
    place-items: center;
  }

  .group-music-panel__dock-info {
    min-width: 0;
    flex: 1;
    display: flex;
    flex-direction: column;
  }

  .group-music-panel__dock-title {
    font-size: var(--small-font-size);
    font-weight: 600;
    color: var(--muted-color);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .group-music-panel__dock-time {
    font-size: var(--tiny-font-size);
    color: var(--subtle-color);
    font-variant-numeric: tabular-nums;
  }

  .group-music-panel__icon-btn {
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

  .group-music-panel__icon-btn:hover {
    background: var(--active-color);
    color: var(--muted-color);
  }

  .group-music-panel__empty {
    flex: 1;
    padding: 24px 16px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    text-align: center;
    gap: 10px;
  }

  .group-music-panel__empty-icon {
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

  .group-music-panel__empty-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 15px;
    font-weight: 600;
    color: var(--muted-color);
  }

  .group-music-panel__empty-desc {
    margin: 0;
    font-size: var(--small-font-size);
    color: var(--subtle-color);
    max-width: 248px;
  }

  .group-music-panel__privacy {
    margin: 4px 0 0;
    padding: 6px 10px;
    border-radius: 6px;
    background: var(--surface-color);
    border: 1px solid var(--border-color);
    font-size: var(--tiny-font-size);
    color: var(--subtle-color);
  }

  .group-music-panel__queue-empty {
    padding: 14px 12px;
    border-radius: 8px;
    background: var(--surface-color);
    border: 1px dashed var(--border-color);
    text-align: center;
    font-size: var(--small-font-size);
    color: var(--subtle-color);
    line-height: 1.45;
  }

  .group-music-panel__skeleton-row {
    padding: 6px 8px;
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .group-music-panel__skeleton-lines {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .group-music-panel__skeleton {
    display: block;
    border-radius: 4px;
    background: rgba(255, 255, 255, 0.08);
    animation: group-music-panel-pulse 1.2s ease-in-out infinite;
  }

  .group-music-panel__skeleton--thumb {
    width: 44px;
    height: 26px;
    flex: none;
  }

  .group-music-panel__skeleton--title {
    height: 12px;
    width: 72%;
  }

  .group-music-panel__skeleton--sub {
    height: 10px;
    width: 45%;
  }

  @keyframes group-music-panel-pulse {
    0%,
    100% {
      opacity: 0.45;
    }
    50% {
      opacity: 0.9;
    }
  }

  .group-music-panel__error {
    padding: 16px 12px;
    border-radius: 8px;
    background: rgba(225, 29, 72, 0.07);
    border: 1px solid rgba(225, 29, 72, 0.22);
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 8px;
  }

  .group-music-panel__error-title {
    margin: 0;
    font-size: var(--small-font-size);
    font-weight: 600;
    color: #f6746b;
  }

  .group-music-panel__error-hint {
    margin: 0;
    font-size: var(--tiny-font-size);
    color: var(--subtle-color);
  }

  .group-music-panel__retry {
    height: 30px;
    padding: 0 12px;
    border-radius: 6px;
    border: 1px solid rgba(255, 255, 255, 0.14);
    background: transparent;
    color: var(--muted-color);
    font-size: var(--small-font-size);
    font-weight: 600;
  }

  .group-music-panel__retry:hover {
    background: var(--active-color);
  }

  .group-music-panel__back--pulse {
    display: inline-block;
    color: var(--neon-color);
    animation: group-music-panel-queue-bump 0.28s ease-out;
  }

  .group-music-panel__row--added,
  .group-music-panel__row--added:hover:not(.group-music-panel__row--disabled) {
    background: color-mix(in srgb, var(--brand-color) 10%, transparent);
    border-color: color-mix(in srgb, var(--brand-color) 36%, transparent);
    box-shadow: inset 2px 0 0 var(--brand-color);
    animation: group-music-panel-row-added 0.3s ease-out;
  }

  .group-music-panel__added-label {
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.02em;
    color: var(--brand-color);
    white-space: nowrap;
    flex: none;
    animation: group-music-panel-fade-in 0.16s ease-out;
  }

  .group-music-panel__add--adding {
    border-color: color-mix(in srgb, var(--brand-color) 55%, transparent);
    background: color-mix(in srgb, var(--brand-color) 20%, transparent);
  }

  .group-music-panel__add--added,
  .group-music-panel__row--action:hover:not(:disabled) .group-music-panel__add--added {
    border-color: var(--brand-color);
    background: var(--brand-color);
    color: var(--on-brand-color);
    animation: group-music-panel-check-ring 0.38s ease-out;
  }

  .group-music-panel__spinner {
    animation: group-music-panel-spin 0.7s linear infinite;
  }

  .group-music-panel__check path {
    stroke-dasharray: 24;
    stroke-dashoffset: 24;
    animation: group-music-panel-check-draw 0.2s ease-out 0.04s forwards;
  }

  @keyframes group-music-panel-check-ring {
    0% {
      transform: scale(0.9);
      box-shadow: 0 0 0 0 color-mix(in srgb, var(--brand-color) 55%, transparent);
    }
    45% {
      transform: scale(1.04);
    }
    100% {
      transform: scale(1);
      box-shadow: 0 0 0 6px transparent;
    }
  }

  @keyframes group-music-panel-check-draw {
    to {
      stroke-dashoffset: 0;
    }
  }

  @keyframes group-music-panel-fade-in {
    from {
      opacity: 0;
      translate: 3px 0;
    }
    to {
      opacity: 1;
      translate: 0 0;
    }
  }

  @keyframes group-music-panel-row-added {
    0% {
      background: color-mix(in srgb, var(--brand-color) 20%, transparent);
    }
    100% {
      background: color-mix(in srgb, var(--brand-color) 10%, transparent);
    }
  }

  @keyframes group-music-panel-queue-bump {
    0% {
      opacity: 0.7;
      translate: 0 -1px;
      text-shadow: 0 0 8px color-mix(in srgb, var(--neon-color) 55%, transparent);
    }
    100% {
      opacity: 1;
      translate: 0 0;
      text-shadow: none;
    }
  }

  @keyframes group-music-panel-spin {
    to {
      transform: rotate(360deg);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .group-music-panel__back--pulse,
    .group-music-panel__row--added,
    .group-music-panel__added-label,
    .group-music-panel__add--added,
    .group-music-panel__spinner {
      animation: none;
    }

    .group-music-panel__check path {
      animation: none;
      stroke-dashoffset: 0;
    }
  }
</style>
