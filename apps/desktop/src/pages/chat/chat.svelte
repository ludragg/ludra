<script lang="ts">
  import { Sidebar } from "@/components";
  import Cs2StatsDialog from "@/components/cs2-stats/cs2-stats-dialog.svelte";
  import DropZone from "@/components/drop-zone/drop-zone.svelte";
  import ProfilePopup from "@/components/profile-popup/profile-popup.svelte";
  import ServerBar from "@/components/server-bar/server-bar.svelte";
  import StreamAudio from "@/components/stream-audio/stream-audio.svelte";
  import WatchPlayer from "@/components/watch-player/watch-player.svelte";
  import { t } from "@/i18n";
  import { ConversationKind } from "@/protocol/ludra/v1/models_pb";
  import Friends from "@/pages/friends/friends.svelte";
  import Group from "@/pages/group/group.svelte";
  import { chat } from "@/stores/chat.svelte";
  import { groupCall } from "@/stores/group-call.svelte";
  import { preferences } from "@/stores/preferences.svelte";
  import { video } from "@/stores/video.svelte";
  import CallPanel from "./call-panel.svelte";
  import CallRinging from "./call-ringing.svelte";
  import ChatComposer from "./chat-composer.svelte";
  import ChatHeader from "./chat-header.svelte";
  import ChatMessages from "./chat-messages.svelte";
</script>

<div class="chat">
  <ServerBar />
  <Sidebar />

  <main class="chat__main">
    {#if chat.active && chat.active.kind === ConversationKind.GROUP}
      <Group group={chat.active} />
    {:else if chat.active?.peer}
      <ChatHeader peer={chat.active.peer} />
      {@const joined = groupCall.current?.conversationId === chat.active.id ? groupCall.current : null}
      {#if joined || chat.active.call}
        {#key chat.active.id}
          <CallPanel call={joined} conversation={chat.active} />
        {/key}
      {/if}
      {#key chat.activeId}
        {#if chat.isFriend(chat.active.peer.id)}
          <div class="chat__thread">
            <ChatMessages />
            <ChatComposer recipient={chat.active.peer.username} />
            <DropZone target={chat.active.peer.username} />
          </div>
        {:else}
          <ChatMessages />
          <p class="chat__locked">
            {chat.isBlocked(chat.active.peer.id)
              ? t("chat.youBlocked", { name: chat.active.peer.username })
              : t("chat.notFriends", { name: chat.active.peer.username })}
          </p>
        {/if}
      {/key}
    {:else if chat.view === "settings"}
      {#await import("@/pages/settings/settings.svelte") then { default: Settings }}
        <Settings />
      {/await}
    {:else}
      <Friends />
    {/if}
  </main>
</div>

{#if video.watching}
  <WatchPlayer />
{/if}

<ProfilePopup />
<Cs2StatsDialog />

{#if groupCall.watchingId}
  <StreamAudio stream={groupCall.screen} userId={groupCall.watchingId} />
{/if}

{#if preferences.values.callPopup && groupCall.ringing && !groupCall.ringing.hidden}
  <CallRinging ringing={groupCall.ringing} />
{/if}

<style>
  .chat {
    height: 100%;
    overflow: clip;
    display: flex;
  }

  .chat__thread {
    position: relative;
    min-height: 0;
    flex-grow: 1;
    display: flex;
    flex-direction: column;
  }

  .chat__main {
    min-width: 0;
    min-height: 0;
    overflow: clip;
    flex-grow: 1;
    display: flex;
    flex-direction: column;
    background:
      radial-gradient(520px 130px at 18% 0, var(--ambient-color), transparent),
      linear-gradient(0deg, var(--dark-background-color) 50%, var(--background-color) 100%);
  }

  .chat__locked {
    margin: 0 var(--page-gutter) var(--page-gutter);
    padding: 14px;
    border-radius: 8px;
    background: var(--surface-color);
    border: 1px solid var(--border-color);
    color: var(--subtle-color);
    text-align: center;
  }
</style>
