<script lang="ts">
  import { localeTag, t } from "@/i18n";
  import type { SteamWeaponStat } from "@/protocol/ludra/v1/models_pb";
  import Cs2Icons from "./cs2-icons.svelte";

  let { weapons }: { weapons: SteamWeaponStat[] } = $props();

  const tag = $derived(localeTag());
  const maxKills = $derived(weapons.reduce((best, item) => (item.kills > best ? item.kills : best), 1n));
  const hasAccuracy = $derived(weapons.some((item) => item.accuracyPercent !== undefined));

  function barWidth(kills: bigint): number {
    if (maxKills <= 0n) {
      return 0;
    }
    return Math.max(8, Math.min(100, Number((kills * 100n) / maxKills)));
  }
</script>

<div class="cs2-weapons">
  <div class="cs2-weapons__head" class:cs2-weapons__head--plain={!hasAccuracy}>
    <span>{t("profile.cs2Weapon")}</span>
    {#if hasAccuracy}
      <span class="cs2-weapons__num">{t("profile.cs2Accuracy")}</span>
    {/if}
    <span class="cs2-weapons__num">{t("profile.cs2Kills")}</span>
  </div>

  <ul class="cs2-weapons__list" aria-label={t("profile.cs2TabWeapons")}>
    {#each weapons as weapon (weapon.id)}
      <li class="cs2-weapons__row" class:cs2-weapons__row--plain={!hasAccuracy}>
        <div class="cs2-weapons__main">
          <span class="cs2-weapons__art"><Cs2Icons kind="weapon" id={weapon.id} /></span>
          <div class="cs2-weapons__info">
            <span class="cs2-weapons__name">{weapon.name}</span>
            <span class="cs2-weapons__track" aria-hidden="true">
              <span class="cs2-weapons__fill" style:width="{barWidth(weapon.kills)}%"></span>
            </span>
          </div>
        </div>
        {#if hasAccuracy}
          <span class="cs2-weapons__accuracy">
            {weapon.accuracyPercent !== undefined
              ? `${weapon.accuracyPercent.toLocaleString(tag, { maximumFractionDigits: 1 })}%`
              : "—"}
          </span>
        {/if}
        <span class="cs2-weapons__kills">{weapon.kills.toLocaleString(tag)}</span>
      </li>
    {/each}
  </ul>
</div>

<style>
  .cs2-weapons {
    flex: 0 0 auto;
    display: flex;
    flex-direction: column;
  }

  .cs2-weapons__head {
    padding: 0 8px 8px;
    display: grid;
    grid-template-columns: minmax(0, 1fr) 88px 88px;
    align-items: center;
    gap: 12px;
    border-bottom: 1px solid var(--border-color);
    font-size: var(--tiny-font-size);
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--subtle-color);
  }

  .cs2-weapons__head--plain {
    grid-template-columns: minmax(0, 1fr) 88px;
  }

  .cs2-weapons__num {
    text-align: right;
  }

  .cs2-weapons__list {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
  }

  .cs2-weapons__row {
    padding: 10px 8px;
    display: grid;
    grid-template-columns: minmax(0, 1fr) 88px 88px;
    align-items: center;
    gap: 12px;
    border-bottom: 1px solid var(--border-color);
    border-radius: 4px;
    transition: background ease 0.1s;
  }

  .cs2-weapons__row--plain {
    grid-template-columns: minmax(0, 1fr) 88px;
  }

  .cs2-weapons__row:last-child {
    border-bottom: 0;
  }

  .cs2-weapons__row:hover {
    background: var(--surface-color);
  }

  .cs2-weapons__main {
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 14px;
  }

  .cs2-weapons__art {
    width: 72px;
    height: 24px;
    flex: none;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--muted-color);
  }

  .cs2-weapons__info {
    min-width: 0;
    flex: 1 1 auto;
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .cs2-weapons__name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--hint-font-size);
    font-weight: 600;
    line-height: 1.25;
    color: var(--muted-color);
  }

  .cs2-weapons__track {
    height: 3px;
    max-width: 220px;
    border-radius: 999px;
    background: var(--border-color);
    overflow: hidden;
  }

  .cs2-weapons__fill {
    height: 100%;
    display: block;
    border-radius: 999px;
    background: var(--brand-color);
  }

  .cs2-weapons__accuracy {
    text-align: right;
    font-size: var(--hint-font-size);
    color: var(--subtle-color);
    font-variant-numeric: tabular-nums;
  }

  .cs2-weapons__kills {
    text-align: right;
    font-size: var(--hint-font-size);
    font-weight: 600;
    color: var(--muted-color);
    font-variant-numeric: tabular-nums;
  }
</style>
