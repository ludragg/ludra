<script lang="ts">
  import { calendar } from "@/helpers/calendar.svelte";
  import { Hover } from "@/helpers/hover.svelte";
  import CallIcon from "@/components/call-icon/call-icon.svelte";
  import Avatar from "@/components/avatar/avatar.svelte";
  import UserMenu from "@/components/user-menu/user-menu.svelte";
  import MentionText from "@/components/mention-text/mention-text.svelte";
  import Status from "@/components/status/status.svelte";
  import { callPreview, isCall } from "@/helpers/call-summary";
  import { Elapsed } from "@/helpers/duration.svelte";
  import { formatRecent, toDate } from "@/helpers/time";
  import { messageText } from "@/helpers/message-text";
  import { t } from "@/i18n";
  import { Presence, type Conversation } from "@/protocol/ludra/v1/models_pb";
  import { chat } from "@/stores/chat.svelte";
  import { bellOffIcon, muted } from "@/stores/muted.svelte";

  let { conversation, active }: { conversation: Conversation; active: boolean } = $props();

  const peer = $derived(conversation.peer!);
  let menu = $state<{ x: number; y: number } | null>(null);

  function openMenu(event: MouseEvent) {
    event.preventDefault();
    menu = { x: event.clientX, y: event.clientY };
  }

  const elapsed = new Elapsed();

  const last = $derived(conversation.lastMessage);
  const game = $derived(chat.activityOf(peer.id));
  const playing = $derived(game !== "" && peer.presence !== Presence.OFFLINE);
  const callStart = $derived(conversation.call?.startedAt ? toDate(conversation.call.startedAt).getTime() : null);
  const unread = $derived(chat.unread[conversation.id] ?? 0);
  const mentioned = $derived(chat.mentions[conversation.id] === true);
  const names = $derived(new Set([peer.username, chat.user?.username ?? ""].map((name) => name.toLowerCase())));
  const preview = $derived(
    !last
      ? t("sidebar.noMessages")
      : isCall(last)
        ? callPreview(last)
        : last.senderId === chat.user?.id
          ? t("sidebar.youSaid", { content: messageText(last) })
          : chat.isBlocked(last.senderId)
            ? t("chat.blockedMessage")
            : messageText(last),
  );

  const hover = new Hover();
</script>

<button
  {@attach hover.on()}
  class="sidebar-conversation"
  class:sidebar-conversation--active={active}
  class:sidebar-conversation--unread={unread > 0 || mentioned}
  aria-current={active}
  onclick={() => chat.select(conversation.id)}
  oncontextmenu={openMenu}
>
  <Avatar user={peer} size="small" playing={active || hover.is()} />
  <span class="sidebar-conversation__body">
    <span class="sidebar-conversation__row">
      <span class="sidebar-conversation__name">{peer.username}</span>
      {#if muted.has(conversation.id)}
        <svg
          class="sidebar-conversation__muted"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          role="img"
          aria-label={t("sidebar.muted")}
          data-tooltip={t("sidebar.muted")}
        >
          {#each bellOffIcon as path (path)}
            <path d={path} />
          {/each}
        </svg>
      {/if}
      {#if last}
        <time class="sidebar-conversation__time">{(calendar.day, formatRecent(toDate(last.sentAt)))}</time>
      {/if}
    </span>
    <span class="sidebar-conversation__row">
      {#if callStart !== null}
        <span class="sidebar-conversation__live">
          <span class="sidebar-conversation__live-icon"><CallIcon name="phone" /></span>
          <span class="sidebar-conversation__live-time">{elapsed.format(callStart)}</span>
        </span>
      {:else if playing}
        <span class="sidebar-conversation__activity">
          <Status
            presence={peer.presence}
            activity={game}
            activityIcon={chat.activityIconOf(peer.id)}
            hovered={hover.is()}
          />
        </span>
      {:else}
        <span class="sidebar-conversation__preview"><MentionText text={preview} {names} /></span>
      {/if}
      {#if mentioned}
        <span class="sidebar-conversation__mention" aria-label={t("sidebar.mentioned")}>@</span>
      {:else if unread > 0}
        <span class="sidebar-conversation__badge" aria-label={t("sidebar.unread", { count: unread })}>{unread}</span>
      {/if}
    </span>
  </span>
</button>

{#if menu}
  <UserMenu user={peer} mute={conversation.id} x={menu.x} y={menu.y} onclose={() => (menu = null)} />
{/if}

<style>
  .sidebar-conversation {
    width: 100%;
    padding: 9px 8px;
    display: flex;
    align-items: center;
    gap: 10px;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: var(--muted-color);
    text-align: left;
    line-height: 1.35;
    transition: all ease 0.1s;
  }

  .sidebar-conversation:hover {
    background: var(--hover-color);
  }

  .sidebar-conversation--active,
  .sidebar-conversation--active:hover {
    background: var(--selected-background);
    box-shadow: var(--sheen);
  }

  .sidebar-conversation__body {
    min-width: 0;
    flex-grow: 1;
    display: flex;
    flex-direction: column;
  }

  .sidebar-conversation__row {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .sidebar-conversation__name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 600;
  }

  .sidebar-conversation__muted {
    width: 12px;
    height: 12px;
    flex: none;
    margin-left: -4px;
    color: var(--subtle-color);
    translate: 0 0.5px;
  }

  .sidebar-conversation__time {
    margin-left: auto;
    flex: none;
    font-size: var(--tiny-font-size);
    color: var(--subtle-color);
  }

  .sidebar-conversation__live {
    flex-grow: 1;
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: var(--small-font-size);
    font-weight: 600;
    color: var(--success-color);
    font-variant-numeric: tabular-nums;
  }

  .sidebar-conversation__live-time {
    translate: 0 0.5px;
  }

  .sidebar-conversation__live-icon {
    width: 12px;
    height: 12px;
    display: flex;
  }

  .sidebar-conversation__activity {
    min-width: 0;
    flex-grow: 1;
    display: flex;
    flex-direction: column;
  }

  .sidebar-conversation__activity :global(.status__label--activity) {
    color: var(--subtle-color);
  }

  .sidebar-conversation--active .sidebar-conversation__activity :global(.status__label--activity),
  .sidebar-conversation--unread .sidebar-conversation__activity :global(.status__label--activity) {
    color: var(--muted-color);
  }

  .sidebar-conversation__preview {
    margin: -1px 0;
    padding: 1px 0;
    flex-grow: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--small-font-size);
    color: var(--subtle-color);
  }

  .sidebar-conversation--active .sidebar-conversation__preview {
    color: var(--body-color);
  }

  .sidebar-conversation--unread .sidebar-conversation__time {
    color: var(--muted-color);
    font-weight: 600;
  }

  .sidebar-conversation--unread .sidebar-conversation__preview {
    color: var(--muted-color);
  }

  .sidebar-conversation__mention {
    padding: 0 2px;
    flex: none;
    color: var(--neon-color);
    font-size: 15px;
    font-weight: 800;
    line-height: 1;
    translate: 0 0.5px;
  }

  .sidebar-conversation__badge {
    min-width: 18px;
    height: 18px;
    padding: 2px 5px 0;
    flex: none;
    display: grid;
    place-items: center;
    border-radius: 6px;
    background: var(--brand-gradient);
    color: var(--dark-background-color);
    font-size: var(--tiny-font-size);
    font-weight: 700;
  }
</style>
