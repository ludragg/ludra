<script lang="ts">
  import { sliderDrag } from "@/helpers/slider-drag";
  import { valueTip } from "@/helpers/value-tip";
  import CallIcon from "@/components/call-icon/call-icon.svelte";
  import { t } from "@/i18n";
  import { music } from "@/stores/music.svelte";
  import { preferences } from "@/stores/preferences.svelte";

  const volume = $derived(preferences.values.musicVolume);
  const icon = $derived(volume === 0 ? "speakerOff" : volume > 50 ? "speakerLoud" : "speaker");
</script>

<div class="group-music-volume">
  <input
    class="group-music-volume__slider"
    type="range"
    min="0"
    max="200"
    value={volume}
    aria-label={t("music.volume")}
    {@attach valueTip()}
    {@attach sliderDrag()}
    style:--fill="{volume / 2}%"
    oninput={(event) => music.setVolume(Number(event.currentTarget.value))}
    onchange={() => music.keepVolume()}
  />
  <button
    type="button"
    class="group-music-volume__button"
    aria-label={volume === 0 ? t("music.unmute") : t("music.mute")}
    onclick={() => music.toggleMute()}
  >
    <CallIcon name={icon} />
  </button>
</div>

<style>
  .group-music-volume {
    display: flex;
    align-items: center;
    flex: none;
  }

  .group-music-volume__button {
    width: 24px;
    height: 24px;
    padding: 5px;
    flex: none;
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

  .group-music-volume__button:hover {
    background: var(--active-color);
    color: var(--muted-color);
  }

  .group-music-volume__slider {
    width: 0;
    height: 24px;
    margin: 0;
    appearance: none;
    background: transparent;
    opacity: 0;
    cursor: pointer;
    transition:
      width ease 0.19s,
      margin ease 0.19s,
      opacity ease 0.19s;
  }

  .group-music-volume:hover .group-music-volume__slider,
  .group-music-volume__slider:focus-visible,
  .group-music-volume__slider:global([data-dragging]) {
    width: 64px;
    margin: 0 4px;
    opacity: 1;
  }

  .group-music-volume__slider::-webkit-slider-runnable-track {
    height: 4px;
    border-radius: 2px;
    background: linear-gradient(90deg, var(--muted-color) var(--fill), rgba(255, 255, 255, 0.14) var(--fill));
  }

  .group-music-volume__slider::-webkit-slider-thumb {
    width: 12px;
    height: 12px;
    margin-top: -4px;
    appearance: none;
    border-radius: 50%;
    background: var(--muted-color);
  }
</style>
