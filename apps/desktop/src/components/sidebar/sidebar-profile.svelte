<script lang="ts">
  import { Hover } from "@/helpers/hover.svelte";
  import Avatar from "@/components/avatar/avatar.svelte";
  import Status from "@/components/status/status.svelte";
  import { t } from "@/i18n";
  import { Presence } from "@/protocol/ludra/v1/models_pb";
  import { chat } from "@/stores/chat.svelte";
  import { profiles } from "@/stores/profiles.svelte";
  import SidebarStatusMenu from "./sidebar-status-menu.svelte";

  let menuOpen = $state(false);
  let profile = $state<HTMLElement>();

  function viewProfile() {
    menuOpen = false;
    if (chat.user && profile) {
      profiles.showBeside(chat.user, profile.getBoundingClientRect());
    }
  }

  function onpointerdown(event: PointerEvent) {
    if (menuOpen && !profile?.contains(event.target as Node)) {
      menuOpen = false;
    }
  }

  function onkeydown(event: KeyboardEvent) {
    if (menuOpen && event.key === "Escape") {
      event.preventDefault();
      menuOpen = false;
    }
  }

  const hover = new Hover();
</script>

<svelte:window {onpointerdown} {onkeydown} />

{#if chat.user}
  <div class="sidebar-profile" bind:this={profile}>
    {#if menuOpen}
      <SidebarStatusMenu onprofile={viewProfile} onclose={() => (menuOpen = false)} />
    {/if}
    <button
      {@attach hover.on()}
      class="sidebar-profile__identity"
      aria-haspopup="menu"
      aria-expanded={menuOpen}
      aria-label={t("sidebar.changeStatus")}
      onclick={() => (menuOpen = !menuOpen)}
    >
      <Avatar user={chat.user} playing={hover.is()} />
      <span class="sidebar-profile__info">
        <span class="sidebar-profile__name">{chat.user.username}</span>
        <Status
          presence={chat.user.presence}
          activity={chat.user.presence !== Presence.INVISIBLE ? chat.user.activity : ""}
          activityIcon={chat.user.presence !== Presence.INVISIBLE ? chat.user.activityIcon : undefined}
          hovered={hover.is()}
        />
      </span>
    </button>
    <button
      class="sidebar-profile__action"
      class:sidebar-profile__action--active={chat.activeId === null && chat.view === "settings"}
      aria-label={t("sidebar.settings")}
      data-tooltip={t("sidebar.settings")}
      onclick={() => chat.showSettings()}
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
        <circle cx="12" cy="12" r="3" />
        <path
          d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"
        />
      </svg>
    </button>
    <button
      class="sidebar-profile__action"
      aria-label={t("sidebar.logout")}
      data-tooltip={t("sidebar.logout")}
      onclick={() => chat.logout()}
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
        <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
        <path d="M16 17l5-5-5-5" />
        <path d="M21 12H9" />
      </svg>
    </button>
  </div>
{/if}

<style>
  .sidebar-profile {
    position: relative;
    padding: 8px;
    display: flex;
    align-items: center;
    gap: 4px;
    border-radius: 4px;
    background: var(--raised-background);
    box-shadow: var(--sheen);
  }

  .sidebar-profile__identity {
    min-width: 0;
    margin: -4px -1px -4px -4px;
    padding: 4px;
    flex-grow: 1;
    display: flex;
    align-items: center;
    gap: 8px;
    border: 0;
    border-radius: 4px;
    background: transparent;
    text-align: left;
    transition: background ease 0.1s;
  }

  .sidebar-profile__identity:hover {
    background: var(--surface-color);
  }

  .sidebar-profile__info {
    min-width: 0;
    flex-grow: 1;
    display: flex;
    flex-direction: column;
    line-height: 1.3;
  }

  .sidebar-profile__name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 600;
    color: var(--muted-color);
  }

  .sidebar-profile__action {
    width: 32px;
    height: 32px;
    flex: none;
    display: grid;
    place-items: center;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--subtle-color);
    transition: all ease 0.1s;
  }

  .sidebar-profile__action:hover,
  .sidebar-profile__action--active {
    background: var(--active-color);
    color: var(--muted-color);
  }

  .sidebar-profile__action svg {
    width: 16px;
  }
</style>
