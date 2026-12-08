<script lang="ts">
  import CallIcon from "@/components/call-icon/call-icon.svelte";
  import { t } from "@/i18n";
  import { formatMusicTime, music } from "@/stores/music.svelte";

  let { onopen }: { onopen: (event: MouseEvent) => void } = $props();

  const track = $derived(music.room?.current ?? null);
  const thumb = $derived(track ? (music.thumbs[track.videoId] ?? "") : "");
  const timeLabel = $derived.by(() => {
    if (!track) {
      return "";
    }
    if (music.buffering) {
      return t("music.syncing");
    }
    const elapsed = formatMusicTime(music.positionMs / 1000);
    if (music.effectiveDurationSeconds > 0) {
      return `${elapsed} / ${formatMusicTime(music.effectiveDurationSeconds)}`;
    }
    return elapsed;
  });
</script>

{#if track}
  <div class="group-music-bar" class:group-music-bar--listening={music.listening}>
    {#if music.listening}
      <button type="button" class="group-music-bar__main" onclick={onopen} aria-label={t("music.open")}>
        <span class="group-music-bar__cover">
          {#if thumb}
            <img src={thumb} alt="" class="group-music-bar__thumb" />
          {:else}
            <span class="group-music-bar__fallback">
              <CallIcon name="music" />
            </span>
          {/if}
        </span>
        <span class="group-music-bar__eq" class:group-music-bar__eq--playing={music.playing} aria-hidden="true">
          <i class="group-music-bar__eq-bar"></i>
          <i class="group-music-bar__eq-bar"></i>
          <i class="group-music-bar__eq-bar"></i>
        </span>
        <span class="group-music-bar__text">
          <span class="group-music-bar__title">{track.title}</span>
        </span>
        <span class="group-music-bar__time">{timeLabel}</span>
      </button>
      <div class="group-music-bar__actions">
        <button
          type="button"
          class="group-music-bar__btn"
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
          class="group-music-bar__btn"
          aria-label={t("music.skip")}
          data-tooltip={t("music.skip")}
          onclick={() => music.skip()}
        >
          <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M5 4l10 8-10 8V4zm12 0h2v16h-2V4z" />
          </svg>
        </button>
      </div>
      <span class="group-music-bar__progress" style:width="{music.progress}%" aria-hidden="true"></span>
    {:else}
      <button type="button" class="group-music-bar__main" onclick={onopen} aria-label={t("music.open")}>
        <span class="group-music-bar__note">
          <CallIcon name="music" />
        </span>
        <span class="group-music-bar__text">
          <span class="group-music-bar__prefix">{t("music.playingInCall")}</span>
          <span class="group-music-bar__title">{track.title}</span>
        </span>
      </button>
      <button type="button" class="group-music-bar__cta" onclick={() => music.setListening(true)}>
        {t("music.listen")}
      </button>
    {/if}
  </div>
{/if}

<style>
  .group-music-bar {
    position: relative;
    overflow: hidden;
    width: min(440px, 100%);
    height: 38px;
    padding: 0 8px;
    display: flex;
    align-items: center;
    gap: 8px;
    border-radius: 8px;
    background: var(--background-color);
    border: 1px solid var(--border-color);
  }

  .group-music-bar--listening {
    border-color: rgba(199, 125, 255, 0.38);
    background: linear-gradient(90deg, rgba(199, 125, 255, 0.08) 0%, var(--background-color) 52%);
  }

  .group-music-bar__main {
    min-width: 0;
    flex: 1;
    height: 100%;
    padding: 0;
    display: flex;
    align-items: center;
    gap: 9px;
    border: 0;
    background: transparent;
    text-align: left;
  }

  .group-music-bar__cover {
    width: 24px;
    height: 24px;
    border-radius: 4px;
    overflow: hidden;
    flex: none;
    background: rgba(199, 125, 255, 0.14);
    display: grid;
    place-items: center;
  }

  .group-music-bar__thumb {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .group-music-bar__fallback {
    width: 14px;
    height: 14px;
    color: var(--brand-color);
    display: grid;
    place-items: center;
  }

  .group-music-bar__note {
    width: 15px;
    height: 15px;
    flex: none;
    color: var(--subtle-color);
    display: grid;
    place-items: center;
  }

  .group-music-bar__eq {
    display: inline-flex;
    align-items: flex-end;
    gap: 2px;
    height: 12px;
    flex: none;
  }

  .group-music-bar__eq-bar {
    display: block;
    width: 2px;
    height: 4px;
    border-radius: 1px;
    background: var(--brand-color);
  }

  .group-music-bar__eq--playing .group-music-bar__eq-bar:nth-child(1) {
    animation: group-music-bar-eq 0.9s ease-in-out infinite;
  }

  .group-music-bar__eq--playing .group-music-bar__eq-bar:nth-child(2) {
    animation: group-music-bar-eq 0.75s ease-in-out 0.2s infinite;
  }

  .group-music-bar__eq--playing .group-music-bar__eq-bar:nth-child(3) {
    animation: group-music-bar-eq 0.85s ease-in-out 0.35s infinite;
  }

  @keyframes group-music-bar-eq {
    0%,
    100% {
      height: 3px;
    }
    50% {
      height: 12px;
    }
  }

  .group-music-bar__text {
    min-width: 0;
    flex: 1;
    display: flex;
    align-items: baseline;
    gap: 6px;
    white-space: nowrap;
    overflow: hidden;
  }

  .group-music-bar__prefix {
    font-size: var(--small-font-size);
    color: var(--subtle-color);
    flex: none;
  }

  .group-music-bar__title {
    overflow: hidden;
    text-overflow: ellipsis;
    font-size: var(--small-font-size);
    font-weight: 600;
    color: var(--muted-color);
  }

  .group-music-bar__time {
    flex: none;
    font-size: var(--tiny-font-size);
    color: var(--subtle-color);
    font-variant-numeric: tabular-nums;
  }

  .group-music-bar__actions {
    display: flex;
    align-items: center;
    gap: 2px;
    flex: none;
  }

  .group-music-bar__btn {
    width: 24px;
    height: 24px;
    padding: 5px;
    border: 0;
    border-radius: 5px;
    background: transparent;
    color: var(--subtle-color);
    display: grid;
    place-items: center;
    transition:
      background ease 0.1s,
      color ease 0.1s;
  }

  .group-music-bar__btn:hover {
    background: var(--active-color);
    color: var(--muted-color);
  }

  .group-music-bar__btn svg {
    width: 100%;
    height: 100%;
    display: block;
  }

  .group-music-bar__cta {
    height: 24px;
    padding: 0 10px;
    border: 1px solid rgba(199, 125, 255, 0.38);
    border-radius: 5px;
    background: rgba(199, 125, 255, 0.14);
    color: var(--brand-color);
    font-size: var(--tiny-font-size);
    font-weight: 600;
    flex: none;
    transition: background ease 0.1s;
  }

  .group-music-bar__cta:hover {
    background: rgba(199, 125, 255, 0.24);
  }

  .group-music-bar__progress {
    position: absolute;
    left: 0;
    bottom: 0;
    height: 2px;
    background: var(--brand-color);
    pointer-events: none;
    transition: width 0.2s linear;
  }
</style>
