<script lang="ts">
  import { Hover } from "@/helpers/hover.svelte";
  import { Avatar, Status } from "@/components";
  import CallIcon from "@/components/call-icon/call-icon.svelte";
  import { startDirectCall } from "@/helpers/direct-call";
  import { t } from "@/i18n";
  import type { User } from "@/protocol/ludra/v1/models_pb";
  import { calls } from "@/stores/call.svelte";
  import { chat } from "@/stores/chat.svelte";
  import { groupCall } from "@/stores/group-call.svelte";
  import { profiles } from "@/stores/profiles.svelte";

  let { peer }: { peer: User } = $props();

  const canCall = $derived(calls.current?.peer.id !== peer.id && !groupCall.joining && chat.isFriend(peer.id));

  const hover = new Hover();
</script>

<header class="chat-header">
  <button
    class="chat-header__avatar"
    aria-label={t("profile.viewOf", { name: peer.username })}
    aria-haspopup="dialog"
    onclick={(event) => profiles.toggle(peer, event.currentTarget)}
  >
    <Avatar user={peer} size="small" playing={hover.is()} />
  </button>
  <div class="chat-header__info">
    <h1 class="chat-header__name">
      <button
        {@attach hover.on()}
        class="chat-header__profile"
        aria-haspopup="dialog"
        onclick={(event) => profiles.toggle(peer, event.currentTarget)}
      >
        {peer.username}
      </button>
    </h1>
    <Status
      presence={peer.presence}
      activity={chat.activityOf(peer.id)}
      activityIcon={chat.activityIconOf(peer.id)}
      hovered={hover.is()}
    />
  </div>
  {#if calls.error}
    <span class="chat-header__error" role="alert">{calls.error}</span>
  {/if}
  {#if canCall}
    <button
      class="chat-header__call"
      aria-label={t("call.start")}
      data-tooltip={t("call.start")}
      onclick={() => startDirectCall(peer)}
    >
      <CallIcon name="phone" />
    </button>
    {#if !calls.ringing(peer)}
      <button
        class="chat-header__call"
        aria-label={t("call.startVideo")}
        data-tooltip={t("call.startVideo")}
        onclick={() => startDirectCall(peer, true)}
      >
        <CallIcon name="camera" />
      </button>
    {/if}
  {/if}
</header>

<style>
  .chat-header {
    padding: 12px var(--page-gutter);
    display: flex;
    align-items: center;
    gap: 12px;
    border-bottom: 1px solid var(--border-color);
  }

  .chat-header__avatar,
  .chat-header__profile {
    padding: 0;
    border: 0;
    background: transparent;
  }

  .chat-header__avatar {
    display: flex;
    border-radius: 50%;
  }

  .chat-header__profile {
    font: inherit;
    color: inherit;
  }

  .chat-header__profile:hover {
    text-decoration: underline;
  }

  .chat-header__info {
    min-width: 0;
    flex-grow: 1;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    line-height: 1.3;
  }

  .chat-header__name {
    margin: 0;
    font-family: var(--font-display);
    font-size: 16px;
    font-weight: 600;
    color: var(--muted-color);
  }

  .chat-header__error {
    font-size: var(--small-font-size);
    color: #f6746b;
  }

  .chat-header__call + .chat-header__call {
    margin-left: -8px;
  }

  .chat-header__call {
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

  .chat-header__call:hover {
    background: var(--active-color);
    color: var(--muted-color);
  }
</style>
