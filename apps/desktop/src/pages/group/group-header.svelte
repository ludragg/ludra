<script lang="ts">
  import { GroupAvatar } from "@/components";
  import CallIcon from "@/components/call-icon/call-icon.svelte";
  import { maxGroupMembers } from "@/helpers/group-summary";
  import { t } from "@/i18n";
  import type { Conversation } from "@/protocol/ludra/v1/models_pb";
  import { groupCallService } from "@/services/ludra-music";
  import { chat } from "@/stores/chat.svelte";
  import { groupCall } from "@/stores/group-call.svelte";
  import { ludraMusicStore } from "@/stores/ludra-music.svelte";

  let { group, onadd }: { group: Conversation; onadd: () => void } = $props();

  let botTick = $state(0);

  $effect(() => {
    return groupCallService.subscribe(() => {
      botTick += 1;
    });
  });

  const busy = $derived(groupCall.joining);
  const full = $derived(group.members.length >= maxGroupMembers);
  const musicCornerOpen = $derived(ludraMusicStore.isGroupMusicCornerOpen(group.id));
  const isPlaying = $derived.by(() => {
    void botTick;
    const bot = groupCallService.getBotInGroup(group.id);
    return Boolean(bot && bot.playing && !bot.paused);
  });

  function join(camera: boolean) {
    if (chat.user) {
      groupCall.join(group.id, chat.user.id, camera);
    }
  }
</script>

<header class="group-header">
  <GroupAvatar id={group.id} avatar={group.avatar} />
  <div class="group-header__info">
    <h1 class="group-header__name">{group.name}</h1>
    <span class="group-header__count">{t("group.memberCount", { count: group.members.length })}</span>
  </div>
  {#if chat.groupPhotoError?.conversationId === group.id}
    <span class="group-header__error" role="alert">{chat.groupPhotoError.message}</span>
  {:else if groupCall.error}
    <span class="group-header__error" role="alert">{groupCall.error}</span>
  {/if}
  {#if !busy && !group.call}
    <button
      class="group-header__action"
      aria-label={t("group.startCall")}
      data-tooltip={t("group.startCall")}
      onclick={() => join(false)}
    >
      <CallIcon name="phone" />
    </button>
    <button
      class="group-header__action"
      aria-label={t("group.startVideoCall")}
      data-tooltip={t("group.startVideoCall")}
      onclick={() => join(true)}
    >
      <CallIcon name="camera" />
    </button>
  {/if}
  <button
    type="button"
    class="group-header__action"
    class:group-header__action--music-on={musicCornerOpen || isPlaying}
    data-testid="group-music-bot-btn"
    aria-label="Ludra Música"
    aria-pressed={musicCornerOpen}
    data-tooltip={musicCornerOpen ? "Fechar Ludra Música" : "Ludra Música · Colar link"}
    onclick={() => ludraMusicStore.toggleGroupMusicCorner(group.id)}
  >
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.5"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M9 18V5l12-2v13" />
      <circle cx="6" cy="18" r="3" />
      <circle cx="18" cy="16" r="3" />
    </svg>
  </button>
  {#if !full}
    <button
      class="group-header__action"
      aria-label={t("group.addPeople")}
      data-tooltip={t("group.addPeople")}
      onclick={onadd}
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
        <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <path d="M19 8v6M22 11h-6" />
      </svg>
    </button>
  {/if}
</header>

<style>
  .group-header {
    padding: 12px var(--page-gutter);
    display: flex;
    align-items: center;
    gap: 12px;
    border-bottom: 1px solid var(--border-color);
  }

  .group-header__info {
    min-width: 0;
    flex-grow: 1;
    display: flex;
    flex-direction: column;
    line-height: 1.3;
  }

  .group-header__name {
    margin: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: var(--font-display);
    font-size: 16px;
    font-weight: 600;
    color: var(--muted-color);
  }

  .group-header__count {
    font-size: var(--small-font-size);
    color: var(--subtle-color);
  }

  .group-header__error {
    font-size: var(--small-font-size);
    color: #f6746b;
  }

  .group-header__action {
    width: 36px;
    height: 36px;
    padding: 9px;
    flex: none;
    display: grid;
    place-items: center;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--subtle-color);
    transition: all ease 0.1s;
  }

  .group-header__action:hover {
    background: var(--active-color);
    color: var(--muted-color);
  }

  .group-header__action--music-on {
    color: var(--brand-color);
    background: rgba(199, 125, 255, 0.16);
  }
</style>
