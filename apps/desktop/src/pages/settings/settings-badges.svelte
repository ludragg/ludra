<script lang="ts">
  import ProfileEmblem from "@/components/profile-card/profile-emblem.svelte";
  import { Hover } from "@/helpers/hover.svelte";
  import { t, type Key } from "@/i18n";
  import { Badge } from "@/protocol/ludra/v1/models_pb";
  import { chat } from "@/stores/chat.svelte";
  import { profiles } from "@/stores/profiles.svelte";
  import SettingsGroup from "./settings-group.svelte";

  type Entry = { badge: Badge; name: Key; meaning: Key; kind: Key; how: Key };

  const entries: Entry[] = [
    {
      badge: Badge.PIONEER,
      name: "badgeGuide.pioneerName",
      meaning: "badgeGuide.pioneer",
      kind: "badgeGuide.pioneerKind",
      how: "badgeGuide.pioneerHow",
    },
    {
      badge: Badge.DEVELOPER,
      name: "badgeGuide.developerName",
      meaning: "badgeGuide.developer",
      kind: "badgeGuide.developerKind",
      how: "badgeGuide.developerHow",
    },
    {
      badge: Badge.BUG_HUNTER,
      name: "badgeGuide.bugHunterName",
      meaning: "badgeGuide.bugHunter",
      kind: "badgeGuide.bugHunterKind",
      how: "badgeGuide.bugHunterHow",
    },
    {
      badge: Badge.STARGAZER,
      name: "badgeGuide.stargazerName",
      meaning: "badgeGuide.stargazer",
      kind: "badgeGuide.stargazerKind",
      how: "badgeGuide.stargazerHow",
    },
    {
      badge: Badge.ALPHA,
      name: "badgeGuide.alphaName",
      meaning: "badgeGuide.alpha",
      kind: "badgeGuide.alphaKind",
      how: "badgeGuide.alphaHow",
    },
  ];

  const hover = new Hover();
  const owned = $derived(chat.user ? profiles.loaded[chat.user.id]?.badges : undefined);
</script>

<SettingsGroup title={t("settings.badges")}>
  <ul class="settings-badges" aria-label={t("badgeGuide.label")}>
    {#each entries as entry (entry.badge)}
      {@const has = !!owned?.includes(entry.badge)}
      <li class="settings-badges__badge" class:settings-badges__badge--missing={!has}>
        <span
          class="settings-badges__row"
          data-tooltip={has ? t(entry.meaning) : undefined}
          {@attach hover.on(entry.name)}
        >
          <span class="settings-badges__emblem"
            ><ProfileEmblem badge={entry.badge} hovered={hover.is(entry.name)} /></span
          >
          <span class="settings-badges__name">{t(entry.name)}</span>
        </span>
        {#if owned && !has}
          <button
            type="button"
            class="settings-badges__lock"
            aria-label={t("badgeGuide.locked", { kind: t(entry.kind) })}
            aria-describedby="badge-lock-{entry.badge}"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2.2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <rect x="5" y="11" width="14" height="10" rx="2" />
              <path d="M8 11V7a4 4 0 0 1 8 0v4" />
            </svg>
          </button>
          <span class="settings-badges__popup" id="badge-lock-{entry.badge}" role="tooltip">
            <span class="settings-badges__kind">{t(entry.kind)}</span>
            <span class="settings-badges__how">{t(entry.how)}</span>
          </span>
        {/if}
      </li>
    {/each}
  </ul>
</SettingsGroup>

<style>
  .settings-badges {
    margin: 20px 0 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 14px;
    list-style: none;
  }

  .settings-badges__badge {
    position: relative;
    height: 32px;
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .settings-badges__row {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .settings-badges__emblem {
    width: 28px;
    height: 28px;
    flex: none;
  }

  .settings-badges__name {
    font-size: var(--hint-font-size);
    white-space: nowrap;
    color: var(--muted-color);
  }

  .settings-badges__badge--missing .settings-badges__emblem {
    opacity: 0.3;
  }

  .settings-badges__badge--missing .settings-badges__name {
    color: var(--subtle-color);
  }

  .settings-badges__lock {
    width: 22px;
    height: 22px;
    padding: 4px;
    flex: none;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--subtle-color);
    cursor: help;
  }

  .settings-badges__lock:hover {
    background: var(--active-color);
    color: var(--muted-color);
  }

  .settings-badges__lock svg {
    width: 14px;
    display: block;
  }

  .settings-badges__popup {
    position: absolute;
    top: 36px;
    left: 0;
    z-index: 3;
    width: 212px;
    padding: 9px 12px 10px;
    display: none;
    flex-direction: column;
    gap: 3px;
    border: 1px solid rgba(255, 255, 255, 0.14);
    border-radius: 8px;
    background: #1b1b1b;
    pointer-events: none;
  }

  .settings-badges__lock:hover + .settings-badges__popup,
  .settings-badges__lock:focus-visible + .settings-badges__popup {
    display: flex;
  }

  .settings-badges__kind {
    font-size: var(--hint-font-size);
    font-weight: 700;
    line-height: 1.35;
    color: var(--muted-color);
  }

  .settings-badges__how {
    font-size: var(--small-font-size);
    line-height: 17px;
  }
</style>
