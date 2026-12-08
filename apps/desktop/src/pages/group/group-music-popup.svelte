<script lang="ts">
  import { cubicIn, quartOut } from "svelte/easing";
  import type { TransitionConfig } from "svelte/transition";
  import CallIcon from "@/components/call-icon/call-icon.svelte";
  import { t } from "@/i18n";
  import { music } from "@/stores/music.svelte";
  import GroupMusicNow from "./group-music-now.svelte";
  import GroupMusicQueue from "./group-music-queue.svelte";
  import GroupMusicSearch from "./group-music-search.svelte";

  type Origin = { x: number; y: number };

  let { origin = null, onclose }: { origin?: Origin | null; onclose: () => void } = $props();

  const youtubeLinkPattern = /(?:youtube\.com|youtu\.be)/i;
  const videoIdPattern = /^[\w-]{11}$/;

  let input = $state(music.query);

  function reducedMotion(): boolean {
    return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  function backdropFade(_node: HTMLElement, params: { duration: number }): TransitionConfig {
    if (reducedMotion()) {
      return { duration: 0 };
    }
    return {
      duration: params.duration,
      easing: quartOut,
      css: (t) => `background-color: rgba(0, 0, 0, ${(0.55 * Math.max(0, Math.min(1, t))).toFixed(3)});`,
    };
  }

  function macWindow(
    node: HTMLElement,
    params: { origin: Origin | null; duration: number; easing: (t: number) => number },
  ): TransitionConfig {
    if (reducedMotion()) {
      return { duration: 0 };
    }
    const backdrop = node.parentElement;
    const base = backdrop ? backdrop.getBoundingClientRect() : { left: 0, top: 32 };
    const nodeLeft = base.left + node.offsetLeft;
    const nodeTop = base.top + node.offsetTop;
    const ox = params.origin ? params.origin.x - nodeLeft : node.offsetWidth / 2;
    const oy = params.origin ? params.origin.y - nodeTop : node.offsetHeight;
    return {
      duration: params.duration,
      easing: params.easing,
      css: (t) => {
        const p = Math.max(0, Math.min(1, t));
        const scaleX = 0.08 + 0.92 * Math.pow(p, 0.78);
        const scaleY = 0.06 + 0.94 * Math.pow(p, 1.18);
        const radius = 10 + 22 * (1 - p);
        const opacity = Math.min(1, p * 5.5);
        return `transform-origin: ${ox.toFixed(1)}px ${oy.toFixed(1)}px; transform: scale(${scaleX.toFixed(3)}, ${scaleY.toFixed(3)}); border-radius: ${radius.toFixed(1)}px; opacity: ${opacity.toFixed(3)};`;
      },
    };
  }

  const current = $derived(music.room?.current ?? null);
  const queue = $derived(music.room?.queue ?? []);
  const listenerCount = $derived(music.room?.listenerCount ?? 0);
  const trimmedInput = $derived(input.trim());
  const isDirectLink = $derived(youtubeLinkPattern.test(trimmedInput) || videoIdPattern.test(trimmedInput));
  const searchingView = $derived(music.searching || music.searched || Boolean(music.searchError));
  const banner = $derived(music.actionError || music.notice);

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

  function onpointerdown(event: PointerEvent) {
    if (event.target === event.currentTarget) {
      onclose();
    }
  }

  function onkeydown(event: KeyboardEvent) {
    if (event.key !== "Escape" || event.defaultPrevented) {
      return;
    }
    event.preventDefault();
    if (input || searchingView) {
      clearInput();
      return;
    }
    onclose();
  }
</script>

<svelte:window {onkeydown} />

<div
  class="group-music-popup__backdrop"
  role="presentation"
  transition:backdropFade|global={{ duration: 280 }}
  {onpointerdown}
>
  <div
    class="group-music-popup"
    role="dialog"
    aria-modal="true"
    aria-labelledby="group-music-popup-title"
    in:macWindow|global={{ origin, duration: 380, easing: quartOut }}
    out:macWindow|global={{ origin, duration: 280, easing: cubicIn }}
  >
    <header class="group-music-popup__header">
      <h2 id="group-music-popup-title" class="group-music-popup__title">{t("music.title")}</h2>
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

    <div class="group-music-popup__scroll">
      <div class="group-music-popup__top">
        <form class="group-music-popup__search" onsubmit={submitSearch}>
          <input
            class="group-music-popup__input"
            type="search"
            value={input}
            placeholder={t("music.searchPlaceholder")}
            aria-label={t("music.searchPlaceholder")}
            oninput={(event) => handleInput(event.currentTarget.value)}
          />
          {#if input}
            <button
              type="button"
              class="group-music-popup__clear"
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
            class="group-music-popup__search-btn"
            class:group-music-popup__search-btn--ready={Boolean(trimmedInput)}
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
      </div>

      {#if searchingView}
        <GroupMusicSearch
          {current}
          queueLength={queue.length}
          {isDirectLink}
          onretry={() => void music.search(input)}
          onclear={clearInput}
        />
      {:else if current}
        <GroupMusicNow {current} />
        <GroupMusicQueue {queue} />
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
</div>

<style>
  .group-music-popup__backdrop {
    position: fixed;
    inset: 32px 0 0;
    z-index: 20;
    display: grid;
    place-items: center;
    padding: 16px;
    background: rgba(0, 0, 0, 0.55);
  }

  .group-music-popup {
    width: min(440px, calc(100vw - 32px));
    max-height: min(520px, calc(100vh - 64px));
    display: flex;
    flex-direction: column;
    border: 1px solid var(--border-color);
    border-radius: 10px;
    background: var(--background-color);
    overflow: hidden;
    will-change: transform, opacity;
  }

  .group-music-popup__header {
    padding: 12px 14px 10px;
    border-bottom: 1px solid var(--border-color);
    display: flex;
    align-items: center;
    gap: 8px;
    flex: none;
    min-width: 0;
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
    white-space: nowrap;
  }

  .group-music-popup__listen {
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

  .group-music-popup__listen--off {
    color: var(--subtle-color);
  }

  .group-music-popup__switch {
    width: 30px;
    height: 17px;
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
    width: 13px;
    height: 13px;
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
    left: 15px;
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
  .group-music-popup__search-btn svg {
    width: 100%;
    height: 100%;
    display: block;
  }

  .group-music-popup__scroll {
    min-height: 0;
    flex: 1;
    overflow-y: auto;
    padding: 12px 14px 14px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .group-music-popup__top {
    display: flex;
    flex-direction: column;
    gap: 8px;
    flex: none;
  }

  .group-music-popup__search {
    height: 36px;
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

  .group-music-popup__search:focus-within {
    border-color: var(--brand-color);
  }

  .group-music-popup__input {
    min-width: 0;
    flex: 1;
    border: 0;
    background: transparent;
    color: var(--muted-color);
    font-size: var(--small-font-size);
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

  .group-music-popup__search-btn {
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

  .group-music-popup__search-btn--ready {
    color: var(--brand-color);
  }

  .group-music-popup__search-btn--ready:hover {
    background: color-mix(in srgb, var(--brand-color) 16%, transparent);
  }

  .group-music-popup__banner {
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

  .group-music-popup__banner-icon {
    width: 14px;
    height: 14px;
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

  .group-music-popup__empty {
    flex: 1;
    padding: 24px 16px;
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
</style>
