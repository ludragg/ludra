<script lang="ts">
  import { untrack } from "svelte";
  import { t } from "@/i18n";
  import { music } from "@/stores/music.svelte";
  import { preferences } from "@/stores/preferences.svelte";

  let { itemId, videoId }: { itemId: string; videoId: string } = $props();

  const leadMs = 350;
  const refreshMs = 50;
  const browseMs = 4000;

  let list = $state<HTMLElement>();
  let heardMs = $state(music.heardNow());
  let browsing = $state(false);
  let browseTimer: number | undefined;
  let placed = false;

  const lyrics = $derived(music.lyrics?.itemId === itemId ? music.lyrics : null);
  const lines = $derived(lyrics?.lines ?? []);
  const timed = $derived(lines.some((line) => line.startMs > 0));
  const version = $derived(`${videoId}:${lines.find((line) => line.text)?.startMs ?? 0}`);
  const offset = $derived(preferences.values.lyricsOffsets[version]);
  const synced = $derived(timed && ((lyrics?.synced ?? false) || offset !== undefined));
  const nowMs = $derived(heardMs + (offset ?? 0) + leadMs);
  const active = $derived(synced ? lines.filter((line) => line.startMs <= nowMs).length - 1 : -1);

  $effect(() => {
    const timer = window.setInterval(() => (heardMs = music.heardNow()), refreshMs);
    return () => window.clearInterval(timer);
  });

  $effect(() => {
    const id = itemId;
    untrack(() => {
      placed = false;
      follow();
      void music.loadLyrics(id);
    });
  });

  $effect(() => () => window.clearTimeout(browseTimer));

  $effect(() => {
    if (!list || !synced || browsing) {
      return;
    }
    const line = list.children[Math.max(0, active)] as HTMLElement | undefined;
    if (!line) {
      return;
    }
    const top = line.offsetTop - (list.clientHeight - line.offsetHeight) / 2;
    list.scrollTo({ top, behavior: placed ? "smooth" : "auto" });
    placed = true;
  });

  function browse() {
    window.clearTimeout(browseTimer);
    browsing = true;
    browseTimer = window.setTimeout(follow, browseMs);
  }

  function follow() {
    window.clearTimeout(browseTimer);
    browsing = false;
  }

  function pick(startMs: number) {
    music.syncLyrics(version, startMs);
    follow();
  }
</script>

<section class="group-music-lyrics" aria-label={t("music.lyrics")} aria-busy={lyrics?.status !== "ready"}>
  {#if lyrics?.status === "ready"}
    <div
      class="group-music-lyrics__list"
      class:group-music-lyrics__list--synced={synced}
      bind:this={list}
      onwheel={browse}
      role="list"
    >
      {#each lines as line, index (index)}
        <div role="listitem">
          {#if timed}
            <button
              type="button"
              class="group-music-lyrics__line"
              class:group-music-lyrics__line--active={index === active}
              data-tooltip={t("music.lyricsSync")}
              onclick={() => pick(line.startMs)}
            >
              {line.text || "♪"}
            </button>
          {:else}
            <p class="group-music-lyrics__line">{line.text}</p>
          {/if}
        </div>
      {/each}
    </div>
  {:else if lyrics?.status === "missing" || lyrics?.status === "unavailable"}
    <p class="group-music-lyrics__missing">
      {lyrics.status === "missing" ? t("music.lyricsMissing") : t("music.lyricsUnavailable")}
    </p>
  {:else}
    <div class="group-music-lyrics__loading" aria-hidden="true">
      <span class="group-music-lyrics__skeleton"></span>
      <span class="group-music-lyrics__skeleton"></span>
      <span class="group-music-lyrics__skeleton"></span>
    </div>
  {/if}
</section>

<style>
  .group-music-lyrics {
    height: 112px;
    flex: none;
    display: flex;
    flex-direction: column;
    text-align: center;
  }

  .group-music-lyrics__list {
    position: relative;
    min-height: 0;
    flex: 1;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 12px 4px;
    mask-image: linear-gradient(transparent, #000 22%, #000 78%, transparent);
    scrollbar-width: none;
  }

  .group-music-lyrics__list--synced {
    padding-block: 48px;
  }

  .group-music-lyrics__line {
    display: block;
    width: 100%;
    margin: 0;
    padding: 3px 0;
    border: 0;
    background: transparent;
    text-align: inherit;
    min-height: 14px;
    font-size: var(--hint-font-size);
    font-weight: 600;
    line-height: 1.4;
    color: var(--muted-color);
    overflow-wrap: anywhere;
  }

  .group-music-lyrics__list--synced .group-music-lyrics__line {
    color: var(--subtle-color);
    opacity: 0.6;
    transition:
      color ease 0.2s,
      opacity ease 0.2s;
  }

  button.group-music-lyrics__line:hover {
    color: var(--muted-color);
    opacity: 1;
  }

  .group-music-lyrics__list--synced .group-music-lyrics__line--active {
    color: var(--muted-color);
    opacity: 1;
  }

  .group-music-lyrics__missing {
    margin: auto;
    font-size: var(--small-font-size);
    color: var(--subtle-color);
  }

  .group-music-lyrics__loading {
    margin: auto;
    width: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
  }

  .group-music-lyrics__skeleton {
    width: 70%;
    height: 10px;
    border-radius: 4px;
    background: rgba(255, 255, 255, 0.08);
    animation: group-music-lyrics-pulse 1.2s ease-in-out infinite;
  }

  .group-music-lyrics__skeleton:nth-child(2) {
    width: 55%;
  }

  @keyframes group-music-lyrics-pulse {
    0%,
    100% {
      opacity: 0.45;
    }
    50% {
      opacity: 0.9;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .group-music-lyrics__skeleton {
      animation: none;
    }
  }
</style>
