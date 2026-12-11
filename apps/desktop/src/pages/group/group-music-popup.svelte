<script lang="ts">
  import { untrack } from "svelte";
  import { cubicOut } from "svelte/easing";
  import { fly, type TransitionConfig } from "svelte/transition";
  import CallIcon from "@/components/call-icon/call-icon.svelte";
  import { t } from "@/i18n";
  import { music } from "@/stores/music.svelte";
  import GroupMusicNow from "./group-music-now.svelte";
  import GroupMusicQueue from "./group-music-queue.svelte";
  import GroupMusicSearch from "./group-music-search.svelte";

  let {
    anchor = null,
    bar = null,
    onclose,
  }: {
    anchor?: HTMLElement | null;
    bar?: HTMLElement | null;
    onclose: () => void;
  } = $props();

  const youtubeLinkPattern = /(?:youtube\.com|youtu\.be)/i;
  const videoIdPattern = /^[\w-]{11}$/;
  const gap = 12;
  const margin = 12;
  const titleBar = 32;
  const preferredWidth = 420;
  const preferredMaxHeight = 480;
  const minimumSpaceBelow = 220;
  const menuWidth = 172;

  type InputMenu = { x: number; y: number; start: number; end: number };

  let input = $state(music.query);
  let popup = $state<HTMLElement | null>(null);
  let searchInput = $state<HTMLInputElement | null>(null);
  let inputMenu = $state<InputMenu | null>(null);
  let inputMenuEl = $state<HTMLElement | null>(null);
  let viewport = $state({ width: window.innerWidth, height: window.innerHeight });
  let anchorRect = $state<DOMRect | null>(untrack(() => anchor?.getBoundingClientRect() ?? null));

  function measure() {
    viewport = { width: window.innerWidth, height: window.innerHeight };
    anchorRect = anchor?.getBoundingClientRect() ?? null;
  }

  $effect(() => {
    void [anchor, music.active];
    measure();
    const container = anchor?.closest(".group-call") ?? anchor;
    if (!container || typeof ResizeObserver === "undefined") {
      return;
    }
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    return () => observer.disconnect();
  });

  $effect(() => {
    const dismiss = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) {
        return;
      }
      if (inputMenu && !inputMenuEl?.contains(target)) {
        inputMenu = null;
      }
      if (
        popup?.contains(target) ||
        anchor?.contains(target) ||
        bar?.contains(target) ||
        inputMenuEl?.contains(target)
      ) {
        return;
      }
      inputMenu = null;
      onclose();
    };
    window.addEventListener("pointerdown", dismiss, true);
    return () => window.removeEventListener("pointerdown", dismiss, true);
  });

  const placement = $derived.by(() => {
    const width = Math.min(preferredWidth, viewport.width - margin * 2);
    if (!anchorRect) {
      return {
        side: "below" as const,
        width,
        left: Math.round((viewport.width - width) / 2),
        top: titleBar + margin + 48,
        bottom: null as number | null,
        maxHeight: Math.min(preferredMaxHeight, Math.max(180, viewport.height - titleBar - margin * 2 - 48)),
        arrowX: Math.round(width / 2),
      };
    }
    const centerX = (anchorRect.left + anchorRect.right) / 2;
    const left = Math.round(Math.max(margin, Math.min(centerX - width / 2, viewport.width - width - margin)));
    const arrowX = Math.round(Math.max(20, Math.min(centerX - left, width - 20)));
    const spaceBelow = viewport.height - (anchorRect.bottom + gap) - margin;
    const spaceAbove = anchorRect.top - gap - (titleBar + margin);
    if (spaceBelow < minimumSpaceBelow && spaceAbove > spaceBelow) {
      return {
        side: "above" as const,
        width,
        left,
        top: null as number | null,
        bottom: Math.round(viewport.height - (anchorRect.top - gap)),
        maxHeight: Math.min(preferredMaxHeight, Math.max(180, spaceAbove)),
        arrowX,
      };
    }
    return {
      side: "below" as const,
      width,
      left,
      top: Math.round(anchorRect.bottom + gap),
      bottom: null as number | null,
      maxHeight: Math.min(preferredMaxHeight, Math.max(180, spaceBelow)),
      arrowX,
    };
  });

  const springZeta = 0.72;
  const springOmega = 9.2;
  const springOmegaD = springOmega * Math.sqrt(1 - springZeta * springZeta);
  const springK = springZeta / Math.sqrt(1 - springZeta * springZeta);
  const springEnd =
    1 - Math.exp(-springZeta * springOmega) * (Math.cos(springOmegaD) + springK * Math.sin(springOmegaD));

  function macSpring(x: number): number {
    if (x <= 0) {
      return 0;
    }
    if (x >= 1) {
      return 1;
    }
    const raw =
      1 - Math.exp(-springZeta * springOmega * x) * (Math.cos(springOmegaD * x) + springK * Math.sin(springOmegaD * x));
    return raw / springEnd;
  }

  function macClose(x: number): number {
    const s = 0.55;
    return x * x * ((s + 1) * x - s);
  }

  function reducedMotion(): boolean {
    return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  function viewSwap(node: Element): TransitionConfig {
    if (reducedMotion()) {
      return { duration: 0 };
    }
    return fly(node, { y: 8, duration: 200, easing: cubicOut });
  }

  function macWindow(node: HTMLElement, params: { duration: number; easing: (t: number) => number }): TransitionConfig {
    if (reducedMotion()) {
      return { duration: 0 };
    }
    const rect = anchor?.getBoundingClientRect() ?? anchorRect;
    const nodeLeft = placement.left;
    const nodeTop =
      placement.side === "below" ? (placement.top ?? 0) : viewport.height - (placement.bottom ?? 0) - node.offsetHeight;
    const ox = rect ? rect.left + rect.width / 2 - nodeLeft : node.offsetWidth / 2;
    const oy = rect
      ? rect.top + rect.height / 2 - nodeTop
      : placement.side === "below"
        ? -gap
        : node.offsetHeight + gap;
    const dir = placement.side === "below" ? 1 : -1;
    node.style.transformOrigin = `${ox.toFixed(1)}px ${oy.toFixed(1)}px`;
    return {
      duration: params.duration,
      easing: params.easing,
      css: (t) => {
        const clamped = Math.max(0, Math.min(1, t));
        const scale = 0.14 + 0.86 * t;
        const shiftY = dir * (1 - t) * -14;
        const tilt = dir * (1 - t) * 7;
        const opacity = Math.min(1, clamped * 4);
        return `transform: perspective(800px) translate3d(0, ${shiftY.toFixed(2)}px, 0) scale(${scale.toFixed(4)}) rotateX(${tilt.toFixed(2)}deg); opacity: ${opacity.toFixed(3)};`;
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

  const menuPosition = $derived.by(() => {
    if (!inputMenu) {
      return null;
    }
    const hasSelection = inputMenu.end > inputMenu.start;
    const itemCount = 1 + (hasSelection ? 2 : 0) + (input.length > 0 ? 1 : 0);
    const height = itemCount * 34 + 12;
    return {
      left: Math.round(Math.max(8, Math.min(inputMenu.x, viewport.width - menuWidth - 8))),
      top: Math.round(Math.max(titleBar + 8, Math.min(inputMenu.y, viewport.height - height - 8))),
      hasSelection,
    };
  });

  function openInputMenu(event: MouseEvent) {
    event.preventDefault();
    event.stopPropagation();
    const focused = document.activeElement === searchInput;
    const start = focused ? (searchInput?.selectionStart ?? input.length) : input.length;
    const end = focused ? (searchInput?.selectionEnd ?? input.length) : input.length;
    inputMenu = { x: event.clientX, y: event.clientY, start, end };
  }

  async function pasteFromMenu() {
    const range = inputMenu;
    inputMenu = null;
    try {
      const text = await navigator.clipboard.readText();
      if (!text) {
        searchInput?.focus();
        return;
      }
      const start = range ? range.start : input.length;
      const end = range ? range.end : input.length;
      const next = `${input.slice(0, start)}${text}${input.slice(end)}`;
      handleInput(next);
      const caret = start + text.length;
      requestAnimationFrame(() => {
        searchInput?.focus();
        searchInput?.setSelectionRange(caret, caret);
      });
    } catch {
      searchInput?.focus();
    }
  }

  async function copyFromMenu() {
    const range = inputMenu;
    inputMenu = null;
    if (!range || range.end <= range.start) {
      return;
    }
    await navigator.clipboard.writeText(input.slice(range.start, range.end)).catch(() => undefined);
    requestAnimationFrame(() => {
      searchInput?.focus();
      searchInput?.setSelectionRange(range.start, range.end);
    });
  }

  async function cutFromMenu() {
    const range = inputMenu;
    inputMenu = null;
    if (!range || range.end <= range.start) {
      return;
    }
    await navigator.clipboard.writeText(input.slice(range.start, range.end)).catch(() => undefined);
    const next = `${input.slice(0, range.start)}${input.slice(range.end)}`;
    handleInput(next);
    requestAnimationFrame(() => {
      searchInput?.focus();
      searchInput?.setSelectionRange(range.start, range.start);
    });
  }

  function selectAllFromMenu() {
    inputMenu = null;
    requestAnimationFrame(() => {
      searchInput?.focus();
      searchInput?.select();
    });
  }

  function onkeydown(event: KeyboardEvent) {
    if (event.key !== "Escape" || event.defaultPrevented) {
      return;
    }
    event.preventDefault();
    if (inputMenu) {
      inputMenu = null;
      searchInput?.focus();
      return;
    }
    if (input || searchingView) {
      clearInput();
      return;
    }
    onclose();
    anchor?.focus();
  }
</script>

<svelte:window {onkeydown} onresize={measure} />

<div
  bind:this={popup}
  class="group-music-popup"
  role="dialog"
  tabindex="-1"
  aria-labelledby="group-music-popup-title"
  style:width="{placement.width}px"
  style:left="{placement.left}px"
  style:top={placement.top !== null ? `${placement.top}px` : undefined}
  style:bottom={placement.bottom !== null ? `${placement.bottom}px` : undefined}
  style:max-height="{placement.maxHeight}px"
  in:macWindow|global={{ duration: 460, easing: macSpring }}
  out:macWindow|global={{ duration: 280, easing: macClose }}
  {@attach (card) => card.focus({ preventScroll: true })}
>
  {#if anchorRect}
    <span
      class="group-music-popup__caret"
      class:group-music-popup__caret--below={placement.side === "below"}
      class:group-music-popup__caret--above={placement.side === "above"}
      style:left="{placement.arrowX}px"
      aria-hidden="true"
    ></span>
  {/if}
  <div class="group-music-popup__surface">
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
        <form class="group-music-popup__search" onsubmit={submitSearch} oncontextmenu={openInputMenu}>
          <input
            bind:this={searchInput}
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

      <div class="group-music-popup__content">
        {#if searchingView}
          <div class="group-music-popup__view" in:viewSwap>
            <GroupMusicSearch
              {current}
              queueLength={queue.length}
              {isDirectLink}
              onretry={() => void music.search(input)}
              onclear={clearInput}
            />
          </div>
        {:else if current}
          <div class="group-music-popup__view" in:viewSwap>
            <GroupMusicNow {current} />
            <GroupMusicQueue {queue} />
          </div>
        {:else}
          <div class="group-music-popup__view group-music-popup__view--fill" in:viewSwap>
            <div class="group-music-popup__empty">
              <span class="group-music-popup__empty-icon">
                <CallIcon name="music" />
              </span>
              <p class="group-music-popup__empty-title">{t("music.emptyTitle")}</p>
              <p class="group-music-popup__empty-desc">{t("music.emptyBody")}</p>
              <p class="group-music-popup__privacy">{t("music.privacyHint")}</p>
            </div>
          </div>
        {/if}
      </div>
    </div>
  </div>
</div>

{#if inputMenu && menuPosition}
  <div
    bind:this={inputMenuEl}
    class="group-music-popup__menu"
    role="menu"
    style:left="{menuPosition.left}px"
    style:top="{menuPosition.top}px"
    style:width="{menuWidth}px"
  >
    {#if menuPosition.hasSelection}
      <button
        type="button"
        class="group-music-popup__menu-item"
        role="menuitem"
        onpointerdown={(event) => event.preventDefault()}
        onclick={() => void cutFromMenu()}
      >
        <svg
          class="group-music-popup__menu-icon"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <circle cx="6" cy="6" r="3" />
          <circle cx="6" cy="18" r="3" />
          <path d="M20 4 8.12 15.88M14.47 14.48 20 20M8.12 8.12 12 12" />
        </svg>
        {t("music.cut")}
      </button>
      <button
        type="button"
        class="group-music-popup__menu-item"
        role="menuitem"
        onpointerdown={(event) => event.preventDefault()}
        onclick={() => void copyFromMenu()}
      >
        <svg
          class="group-music-popup__menu-icon"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <rect x="9" y="9" width="13" height="13" rx="2" />
          <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
        </svg>
        {t("music.copy")}
      </button>
    {/if}
    <button
      type="button"
      class="group-music-popup__menu-item"
      role="menuitem"
      onpointerdown={(event) => event.preventDefault()}
      onclick={() => void pasteFromMenu()}
    >
      <svg
        class="group-music-popup__menu-icon"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <rect x="8" y="2" width="8" height="4" rx="1" />
        <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
      </svg>
      {t("music.paste")}
    </button>
    {#if input.length > 0}
      <button
        type="button"
        class="group-music-popup__menu-item"
        role="menuitem"
        onpointerdown={(event) => event.preventDefault()}
        onclick={selectAllFromMenu}
      >
        <svg
          class="group-music-popup__menu-icon"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <rect x="3" y="3" width="18" height="18" rx="2" />
          <path d="M7 8h10M7 12h10M7 16h6" />
        </svg>
        {t("music.selectAll")}
      </button>
    {/if}
  </div>
{/if}

<style>
  .group-music-popup {
    position: fixed;
    z-index: 20;
    display: flex;
    flex-direction: column;
    border-radius: 12px;
    overflow: visible;
    outline: 0;
    will-change: transform, opacity;
  }

  .group-music-popup__caret {
    position: absolute;
    z-index: 1;
    width: 12px;
    height: 12px;
    margin-left: -6px;
    background: var(--background-color);
    transform: rotate(45deg);
    pointer-events: none;
  }

  .group-music-popup__caret--below {
    top: -6px;
    border-top: 1px solid rgba(255, 255, 255, 0.14);
    border-left: 1px solid rgba(255, 255, 255, 0.14);
  }

  .group-music-popup__caret--above {
    bottom: -6px;
    border-right: 1px solid rgba(255, 255, 255, 0.14);
    border-bottom: 1px solid rgba(255, 255, 255, 0.14);
  }

  .group-music-popup__surface {
    min-height: 0;
    flex: 1;
    max-height: inherit;
    display: flex;
    flex-direction: column;
    border: 1px solid rgba(255, 255, 255, 0.14);
    border-radius: inherit;
    background: var(--background-color);
    overflow: hidden;
  }

  .group-music-popup__content {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
    animation: group-music-body-in 0.32s cubic-bezier(0.22, 1, 0.36, 1) 0.15s both;
  }

  .group-music-popup__view {
    display: flex;
    flex-direction: column;
    gap: 12px;
    flex: none;
  }

  .group-music-popup__view--fill {
    flex: 1;
  }

  .group-music-popup__header {
    padding: 12px 14px 10px;
    border-bottom: 1px solid var(--border-color);
    display: flex;
    align-items: center;
    gap: 8px;
    flex: none;
    min-width: 0;
    animation: group-music-header-in 0.28s cubic-bezier(0.22, 1, 0.36, 1) 0.07s both;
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
    animation: group-music-body-in 0.3s cubic-bezier(0.22, 1, 0.36, 1) 0.11s both;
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

  .group-music-popup__menu {
    position: fixed;
    z-index: 100;
    padding: 6px;
    border-radius: 8px;
    background: var(--background-color);
    border: 1px solid rgba(255, 255, 255, 0.14);
    display: flex;
    flex-direction: column;
    gap: 2px;
    animation: group-music-menu-in 0.12s ease-out;
  }

  .group-music-popup__menu-item {
    width: 100%;
    padding: 7px 10px;
    display: flex;
    align-items: center;
    gap: 10px;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: var(--muted-color);
    font-size: var(--hint-font-size);
    text-align: left;
    transition: background ease 0.1s;
  }

  .group-music-popup__menu-item:hover,
  .group-music-popup__menu-item:focus-visible {
    background: var(--hover-color);
  }

  .group-music-popup__menu-icon {
    width: 14px;
    height: 14px;
    flex: none;
    color: var(--subtle-color);
  }

  @keyframes group-music-menu-in {
    from {
      opacity: 0;
      transform: scale(0.96);
    }
  }

  @keyframes group-music-header-in {
    from {
      opacity: 0;
      transform: translateY(-6px);
    }
  }

  @keyframes group-music-body-in {
    from {
      opacity: 0;
      transform: translateY(10px);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .group-music-popup__header,
    .group-music-popup__top,
    .group-music-popup__content,
    .group-music-popup__menu {
      animation: none;
    }
  }
</style>
