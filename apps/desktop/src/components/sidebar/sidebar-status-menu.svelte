<script lang="ts">
  import { t, type Key } from "@/i18n";
  import { Presence } from "@/protocol/ludra/v1/models_pb";
  import { chat } from "@/stores/chat.svelte";

  let { onprofile, onclose }: { onprofile: () => void; onclose: () => void } = $props();

  const options: { presence: Presence; label: Key }[] = [
    { presence: Presence.ONLINE, label: "presence.online" },
    { presence: Presence.AWAY, label: "presence.away" },
    { presence: Presence.BUSY, label: "presence.busy" },
    { presence: Presence.INVISIBLE, label: "presence.invisible" },
  ];

  async function choose(presence: Presence) {
    onclose();
    if (presence !== chat.user?.presence) {
      await chat.setPresence(presence).catch(() => undefined);
    }
  }
</script>

<div class="sidebar-status-menu" role="menu" aria-label={t("sidebar.status")}>
  <button class="sidebar-status-menu__option sidebar-status-menu__option--profile" role="menuitem" onclick={onprofile}>
    <svg
      class="sidebar-status-menu__icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
      <circle cx="12" cy="7" r="4" />
    </svg>
    <span class="sidebar-status-menu__label">{t("profile.view")}</span>
  </button>
  <span class="sidebar-status-menu__divider" role="separator"></span>
  {#each options as option (option.presence)}
    {@const checked = option.presence === chat.user?.presence}
    <button
      class="sidebar-status-menu__option"
      role="menuitemradio"
      aria-checked={checked}
      onclick={() => choose(option.presence)}
    >
      <span
        class="sidebar-status-menu__dot"
        class:sidebar-status-menu__dot--online={option.presence === Presence.ONLINE}
        class:sidebar-status-menu__dot--away={option.presence === Presence.AWAY}
        class:sidebar-status-menu__dot--busy={option.presence === Presence.BUSY}
      ></span>
      <span class="sidebar-status-menu__label">{t(option.label)}</span>
      {#if checked}
        <svg
          class="sidebar-status-menu__check"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2.4"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M5 12l5 5L20 7" />
        </svg>
      {/if}
    </button>
  {/each}
</div>

<style>
  .sidebar-status-menu {
    position: absolute;
    left: 0;
    right: 0;
    bottom: calc(100% + 8px);
    padding: 6px;
    display: flex;
    flex-direction: column;
    gap: 2px;
    border-radius: 8px;
    background: var(--background-color);
    border: 1px solid var(--border-color);
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.5);
    z-index: 1;
  }

  .sidebar-status-menu__option {
    width: 100%;
    padding: 8px 10px;
    display: flex;
    align-items: center;
    gap: 10px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    text-align: left;
    transition: background ease 0.1s;
  }

  .sidebar-status-menu__icon {
    width: 14px;
    margin: 0 -2px;
    flex: none;
    color: var(--muted-color);
  }

  .sidebar-status-menu__divider {
    height: 1px;
    margin: 2px 4px;
    background: var(--border-color);
  }

  .sidebar-status-menu__option:hover {
    background: var(--surface-color);
  }

  .sidebar-status-menu__dot {
    width: 10px;
    height: 10px;
    flex: none;
    border-radius: 50%;
    border: 2.5px solid var(--subtle-color);
  }

  .sidebar-status-menu__dot--online {
    border: 0;
    background: var(--success-color);
  }

  .sidebar-status-menu__dot--away {
    border: 0;
    background: var(--away-color);
  }

  .sidebar-status-menu__dot--busy {
    border: 0;
    background: #f6746b;
  }

  .sidebar-status-menu__label {
    flex-grow: 1;
    font-weight: 600;
    color: var(--muted-color);
  }

  .sidebar-status-menu__check {
    width: 16px;
    color: var(--brand-color);
  }
</style>
