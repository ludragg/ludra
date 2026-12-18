<script lang="ts">
  import { localeTag, t } from "@/i18n";
  import type { SteamStats } from "@/protocol/ludra/v1/models_pb";
  import Cs2Icons from "./cs2-icons.svelte";
  import { mapImageOf } from "./cs2-maps";

  let {
    stats,
    onweapons,
    onmaps,
  }: {
    stats: SteamStats;
    onweapons?: () => void;
    onmaps?: () => void;
  } = $props();

  let previewMapId = $state<string | null>(null);

  const tag = $derived(localeTag());

  const headlines = $derived.by(() => {
    const items: {
      icon: "kd" | "hs" | "win" | "adr" | "hours";
      accent?: "brand" | "win";
      label: string;
      value: string;
      note?: string;
    }[] = [];
    if (stats.kd !== undefined) {
      items.push({
        icon: "kd",
        label: t("profile.cs2Kd"),
        value: stats.kd.toLocaleString(tag, { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
        note:
          stats.kills !== undefined && stats.deaths !== undefined
            ? `${stats.kills.toLocaleString(tag)} / ${stats.deaths.toLocaleString(tag)}`
            : undefined,
      });
    }
    if (stats.headshotPercent !== undefined) {
      items.push({
        icon: "hs",
        accent: "brand",
        label: t("profile.cs2Hs"),
        value: `${stats.headshotPercent.toLocaleString(tag, { maximumFractionDigits: 1 })}%`,
        note:
          stats.headshots !== undefined
            ? t("profile.cs2HeadshotsCount", { count: stats.headshots.toLocaleString(tag) })
            : undefined,
      });
    }
    if (stats.winPercent !== undefined) {
      items.push({
        icon: "win",
        accent: "win",
        label: t("profile.cs2WinRate"),
        value: `${stats.winPercent.toLocaleString(tag, { maximumFractionDigits: 1 })}%`,
        note:
          stats.matchesWon !== undefined && stats.matches !== undefined
            ? t("profile.cs2Ratio", {
                part: stats.matchesWon.toLocaleString(tag),
                total: stats.matches.toLocaleString(tag),
              })
            : undefined,
      });
    } else if (stats.matches !== undefined) {
      items.push({
        icon: "win",
        accent: "win",
        label: t("profile.cs2Matches"),
        value: stats.matches.toLocaleString(tag),
      });
    }
    if (stats.adr !== undefined) {
      items.push({
        icon: "adr",
        accent: "brand",
        label: t("profile.cs2Adr"),
        value: stats.adr.toLocaleString(tag, { maximumFractionDigits: 1 }),
        note:
          stats.rounds !== undefined
            ? t("profile.cs2RoundsCount", { count: stats.rounds.toLocaleString(tag) })
            : undefined,
      });
    }
    if (stats.hours !== undefined) {
      items.push({
        icon: "hours",
        label: t("profile.cs2Hours"),
        value: `${stats.hours.toLocaleString(tag, { maximumFractionDigits: 1 })}h`,
        note:
          stats.mvps !== undefined ? t("profile.cs2MvpsCount", { count: stats.mvps.toLocaleString(tag) }) : undefined,
      });
    }
    return items;
  });

  const details = $derived.by(() => {
    const items: { label: string; value: string }[] = [];
    if (stats.damage !== undefined) {
      items.push({ label: t("profile.cs2Damage"), value: stats.damage.toLocaleString(tag) });
    }
    if (stats.accuracyPercent !== undefined) {
      items.push({
        label: t("profile.cs2Accuracy"),
        value: `${stats.accuracyPercent.toLocaleString(tag, { maximumFractionDigits: 1 })}%`,
      });
    }
    if (stats.matchesWon !== undefined) {
      items.push({ label: t("profile.cs2Won"), value: stats.matchesWon.toLocaleString(tag) });
    }
    if (stats.matchesLost !== undefined) {
      items.push({ label: t("profile.cs2Lost"), value: stats.matchesLost.toLocaleString(tag) });
    }
    return items;
  });

  const topWeapons = $derived(stats.weapons.slice(0, 4));
  const maxWeaponKills = $derived(topWeapons.reduce((best, item) => (item.kills > best ? item.kills : best), 1n));
  const topMaps = $derived(stats.maps.slice(0, 4));

  const activeMapImage = $derived.by(() => {
    if (previewMapId) {
      const hovered = mapImageOf(previewMapId);
      if (hovered) {
        return hovered;
      }
    }
    for (const entry of topMaps) {
      const found = mapImageOf(entry.id);
      if (found) {
        return found;
      }
    }
    return null;
  });

  function weaponPercent(kills: bigint): number {
    if (maxWeaponKills <= 0n) {
      return 0;
    }
    return Math.max(8, Math.min(100, Number((kills * 100n) / maxWeaponKills)));
  }
</script>

<div class="cs2-overview">
  {#if headlines.length > 0}
    <dl class="cs2-overview__strip" aria-label={t("profile.cs2Title")}>
      {#each headlines as item (item.label)}
        <div class="cs2-overview__stat">
          <dt class="cs2-overview__label">
            <span
              class="cs2-overview__stat-icon"
              class:cs2-overview__stat-icon--brand={item.accent === "brand"}
              class:cs2-overview__stat-icon--win={item.accent === "win"}
              class:cs2-overview__stat-icon--hs={item.icon === "hs"}
            >
              <Cs2Icons kind="stat" id={item.icon} />
            </span>
            <span>{item.label}</span>
          </dt>
          <dd class="cs2-overview__value">{item.value}</dd>
          {#if item.note}
            <dd class="cs2-overview__note">{item.note}</dd>
          {/if}
        </div>
      {/each}
    </dl>
  {/if}

  {#if topWeapons.length > 0 || topMaps.length > 0}
    <div class="cs2-overview__columns">
      {#if topWeapons.length > 0}
        <section class="cs2-overview__panel" aria-label={t("profile.cs2TopWeapons")}>
          <div class="cs2-overview__heading">
            <h3 class="cs2-overview__title">{t("profile.cs2TopWeapons")}</h3>
            {#if onweapons}
              <button type="button" class="cs2-overview__more" onclick={onweapons}>{t("profile.cs2SeeAll")}</button>
            {/if}
          </div>
          <ul class="cs2-overview__list">
            {#each topWeapons as weapon (weapon.id)}
              <li class="cs2-overview__row cs2-overview__row--weapon">
                <span class="cs2-overview__art" data-tooltip={weapon.name}>
                  <Cs2Icons kind="weapon" id={weapon.id} />
                </span>
                <div class="cs2-overview__bar-col">
                  <span class="cs2-overview__row-name">{weapon.name}</span>
                  <span class="cs2-overview__track" aria-hidden="true">
                    <span class="cs2-overview__fill" style:width="{weaponPercent(weapon.kills)}%"></span>
                  </span>
                </div>
                <span class="cs2-overview__metric">{weapon.kills.toLocaleString(tag)}</span>
              </li>
            {/each}
          </ul>
        </section>
      {/if}

      {#if topMaps.length > 0}
        <section
          class="cs2-overview__panel cs2-overview__panel--maps"
          aria-label={t("profile.cs2TopMaps")}
          onmouseleave={() => (previewMapId = null)}
        >
          {#if activeMapImage}
            <img class="cs2-overview__bg" src={activeMapImage} alt="" aria-hidden="true" />
            <span class="cs2-overview__scrim" aria-hidden="true"></span>
          {/if}
          <div class="cs2-overview__heading cs2-overview__layer">
            <h3 class="cs2-overview__title">{t("profile.cs2TopMaps")}</h3>
            {#if onmaps}
              <button type="button" class="cs2-overview__more" onclick={onmaps}>{t("profile.cs2SeeAll")}</button>
            {/if}
          </div>
          <ul class="cs2-overview__list cs2-overview__layer">
            {#each topMaps as entry (entry.id)}
              <li class="cs2-overview__row cs2-overview__row--map" onmouseenter={() => (previewMapId = entry.id)}>
                <span class="cs2-overview__emblem"><Cs2Icons kind="map" id={entry.id} /></span>
                <div class="cs2-overview__bar-col">
                  <div class="cs2-overview__map-head">
                    <span class="cs2-overview__row-name">{entry.name}</span>
                    <span class="cs2-overview__row-sub">
                      {t("profile.cs2RoundsCount", { count: entry.rounds.toLocaleString(tag) })}
                    </span>
                  </div>
                  <span class="cs2-overview__track" aria-hidden="true">
                    <span
                      class="cs2-overview__fill"
                      class:cs2-overview__fill--win={entry.winPercent >= 50}
                      class:cs2-overview__fill--muted={entry.winPercent < 50}
                      style:width="{Math.max(8, Math.min(100, entry.winPercent))}%"
                    ></span>
                  </span>
                </div>
                <span class="cs2-overview__metric">
                  {entry.winPercent.toLocaleString(tag, { maximumFractionDigits: 0 })}%
                </span>
              </li>
            {/each}
          </ul>
        </section>
      {/if}
    </div>
  {/if}

  {#if details.length > 0}
    <dl class="cs2-overview__details">
      {#each details as item (item.label)}
        <div class="cs2-overview__detail">
          <dt>{item.label}</dt>
          <dd>{item.value}</dd>
        </div>
      {/each}
    </dl>
  {/if}
</div>

<style>
  .cs2-overview {
    flex: 0 0 auto;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .cs2-overview__strip {
    margin: 0;
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(100px, 1fr));
    border: 1px solid var(--border-color);
    border-radius: 8px;
    background: var(--dark-background-color);
    overflow: hidden;
  }

  .cs2-overview__stat {
    min-width: 0;
    padding: 11px 13px;
    display: flex;
    flex-direction: column;
    gap: 2px;
    border-left: 1px solid var(--border-color);
  }

  .cs2-overview__stat:first-child {
    border-left: 0;
  }

  .cs2-overview__label {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: var(--tiny-font-size);
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--subtle-color);
  }

  .cs2-overview__stat-icon {
    width: 15px;
    height: 15px;
    flex: none;
    color: var(--subtle-color);
  }

  .cs2-overview__stat-icon--brand {
    color: var(--brand-color);
  }

  .cs2-overview__stat-icon--win {
    color: var(--success-color);
  }

  .cs2-overview__stat-icon--hs {
    width: 20px;
    height: 20px;
    margin: -2.5px 0;
  }

  .cs2-overview__value {
    margin: 0;
    font-family: var(--font-display);
    font-size: 20px;
    font-weight: 700;
    line-height: 1.25;
    letter-spacing: -0.02em;
    color: var(--muted-color);
    font-variant-numeric: tabular-nums;
  }

  .cs2-overview__note {
    margin: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--tiny-font-size);
    color: var(--subtle-color);
    font-variant-numeric: tabular-nums;
  }

  .cs2-overview__columns {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
    gap: 14px;
  }

  .cs2-overview__panel {
    position: relative;
    min-width: 0;
    padding: 12px 14px;
    overflow: hidden;
    border: 1px solid var(--border-color);
    border-radius: 8px;
    background: var(--dark-background-color);
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .cs2-overview__bg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    opacity: 0.52;
    pointer-events: none;
  }

  .cs2-overview__scrim {
    position: absolute;
    inset: 0;
    background: linear-gradient(
      180deg,
      color-mix(in srgb, var(--dark-background-color) 58%, transparent) 0%,
      color-mix(in srgb, var(--dark-background-color) 88%, transparent) 100%
    );
    pointer-events: none;
  }

  .cs2-overview__layer {
    position: relative;
    z-index: 1;
  }

  .cs2-overview__heading {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
  }

  .cs2-overview__title {
    margin: 0;
    font-size: var(--small-font-size);
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--subtle-color);
  }

  .cs2-overview__panel--maps .cs2-overview__title {
    color: var(--body-color);
  }

  .cs2-overview__more {
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--subtle-color);
    font-size: var(--small-font-size);
    font-weight: 600;
    transition: color ease 0.1s;
  }

  .cs2-overview__panel--maps .cs2-overview__more {
    color: var(--body-color);
  }

  .cs2-overview__more:hover {
    color: var(--muted-color);
  }

  .cs2-overview__list {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 9px;
  }

  .cs2-overview__row {
    display: grid;
    align-items: center;
    gap: 10px;
  }

  .cs2-overview__row--weapon {
    grid-template-columns: 54px minmax(0, 1fr) auto;
  }

  .cs2-overview__row--map {
    grid-template-columns: 18px minmax(0, 1fr) auto;
  }

  .cs2-overview__art {
    width: 54px;
    height: 20px;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--muted-color);
  }

  .cs2-overview__emblem {
    width: 18px;
    height: 18px;
    padding: 2px;
    flex: none;
    border: 1px solid var(--border-color);
    border-radius: 50%;
    background: color-mix(in srgb, var(--dark-background-color) 80%, transparent);
    color: var(--muted-color);
  }

  .cs2-overview__bar-col {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .cs2-overview__map-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
  }

  .cs2-overview__row-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--small-font-size);
    font-weight: 600;
    line-height: 1.25;
    color: var(--muted-color);
  }

  .cs2-overview__row-sub {
    flex: none;
    font-size: var(--tiny-font-size);
    color: var(--body-color);
    font-variant-numeric: tabular-nums;
  }

  .cs2-overview__track {
    height: 3px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--muted-color) 14%, transparent);
    overflow: hidden;
  }

  .cs2-overview__fill {
    height: 100%;
    display: block;
    border-radius: 999px;
    background: var(--brand-color);
  }

  .cs2-overview__fill--win {
    background: var(--success-color);
  }

  .cs2-overview__fill--muted {
    background: var(--subtle-color);
  }

  .cs2-overview__metric {
    font-size: var(--small-font-size);
    font-weight: 600;
    color: var(--muted-color);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .cs2-overview__details {
    margin: 0;
    padding-top: 12px;
    border-top: 1px solid var(--border-color);
    display: flex;
    flex-wrap: wrap;
    gap: 10px 24px;
  }

  .cs2-overview__detail {
    display: flex;
    align-items: baseline;
    gap: 6px;
    font-size: var(--small-font-size);
  }

  .cs2-overview__detail dt {
    color: var(--subtle-color);
  }

  .cs2-overview__detail dd {
    margin: 0;
    font-weight: 600;
    color: var(--body-color);
    font-variant-numeric: tabular-nums;
  }
</style>
