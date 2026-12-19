<script lang="ts">
  import { localeTag, t } from "@/i18n";
  import type { SteamMapStat } from "@/protocol/ludra/v1/models_pb";
  import Cs2Icons from "./cs2-icons.svelte";
  import { mapImageOf } from "./cs2-maps";

  let { maps }: { maps: SteamMapStat[] } = $props();

  const tag = $derived(localeTag());
</script>

<ul class="cs2-maps" aria-label={t("profile.cs2TabMaps")}>
  {#each maps as entry (entry.id)}
    {@const bg = mapImageOf(entry.id)}
    <li class="cs2-maps__card">
      {#if bg}
        <img class="cs2-maps__bg" src={bg} alt="" aria-hidden="true" />
        <span class="cs2-maps__scrim" aria-hidden="true"></span>
      {/if}
      <div class="cs2-maps__content">
        <div class="cs2-maps__top">
          <div class="cs2-maps__left">
            <span class="cs2-maps__emblem"><Cs2Icons kind="map" id={entry.id} /></span>
            <div class="cs2-maps__identity">
              <span class="cs2-maps__name">{entry.name}</span>
              <span class="cs2-maps__rounds">
                {t("profile.cs2Ratio", {
                  part: entry.wins.toLocaleString(tag),
                  total: entry.rounds.toLocaleString(tag),
                })}
                {t("profile.cs2Rounds").toLowerCase()}
              </span>
            </div>
          </div>
          <span class="cs2-maps__rate">
            {entry.winPercent.toLocaleString(tag, { maximumFractionDigits: 1 })}%
          </span>
        </div>
        <span class="cs2-maps__track" aria-hidden="true">
          <span
            class="cs2-maps__fill"
            class:cs2-maps__fill--win={entry.winPercent >= 50}
            class:cs2-maps__fill--muted={entry.winPercent < 50}
            style:width="{Math.max(8, Math.min(100, entry.winPercent))}%"
          ></span>
        </span>
      </div>
    </li>
  {/each}
</ul>

<style>
  .cs2-maps {
    flex: 0 0 auto;
    margin: 0;
    padding: 0;
    list-style: none;
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
    gap: 10px;
  }

  .cs2-maps__card {
    position: relative;
    min-height: 88px;
    overflow: hidden;
    border: 1px solid var(--border-color);
    border-radius: 8px;
    background: var(--dark-background-color);
    display: flex;
  }

  .cs2-maps__bg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    opacity: 0.56;
    pointer-events: none;
    transition: opacity ease 0.15s;
  }

  .cs2-maps__card:hover .cs2-maps__bg {
    opacity: 0.68;
  }

  .cs2-maps__scrim {
    position: absolute;
    inset: 0;
    background: linear-gradient(
      180deg,
      color-mix(in srgb, var(--dark-background-color) 42%, transparent) 0%,
      color-mix(in srgb, var(--dark-background-color) 88%, transparent) 100%
    );
    pointer-events: none;
  }

  .cs2-maps__content {
    position: relative;
    z-index: 1;
    width: 100%;
    padding: 12px 14px;
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    gap: 8px;
  }

  .cs2-maps__top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .cs2-maps__left {
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .cs2-maps__emblem {
    width: 26px;
    height: 26px;
    padding: 4px;
    flex: none;
    border: 1px solid var(--border-color);
    border-radius: 6px;
    background: color-mix(in srgb, var(--dark-background-color) 82%, transparent);
    color: var(--muted-color);
  }

  .cs2-maps__identity {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .cs2-maps__name {
    font-family: var(--font-display);
    font-size: var(--body-font-size);
    font-weight: 600;
    line-height: 1.25;
    color: var(--muted-color);
  }

  .cs2-maps__rounds {
    font-size: var(--tiny-font-size);
    color: var(--body-color);
    font-variant-numeric: tabular-nums;
  }

  .cs2-maps__rate {
    font-family: var(--font-display);
    font-size: 16px;
    font-weight: 700;
    color: var(--muted-color);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .cs2-maps__track {
    height: 3px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--muted-color) 16%, transparent);
    overflow: hidden;
  }

  .cs2-maps__fill {
    height: 100%;
    display: block;
    border-radius: 999px;
  }

  .cs2-maps__fill--win {
    background: var(--success-color);
  }

  .cs2-maps__fill--muted {
    background: var(--subtle-color);
  }
</style>
