<script lang="ts">
  import DropZone from "@/components/drop-zone/drop-zone.svelte";
  import MusicCorner from "@/components/ludra-music/music-corner.svelte";
  import type { Conversation } from "@/protocol/ludra/v1/models_pb";
  import ChatComposer from "@/pages/chat/chat-composer.svelte";
  import ChatMessages from "@/pages/chat/chat-messages.svelte";
  import { buildMusicInstanceEmblemSvg, groupCallService } from "@/services/ludra-music";
  import { chat } from "@/stores/chat.svelte";
  import { groupCall } from "@/stores/group-call.svelte";
  import { ludraMusicStore } from "@/stores/ludra-music.svelte";
  import GroupCallPanel from "./group-call-panel.svelte";
  import GroupDialog from "./group-dialog.svelte";
  import GroupHeader from "./group-header.svelte";
  import GroupMembers from "./group-members.svelte";

  let { group }: { group: Conversation } = $props();

  let adding = $state(false);
  let botTick = $state(0);

  $effect(() => {
    return groupCallService.subscribe(() => {
      botTick += 1;
    });
  });

  const userId = $derived(chat.user?.id ?? "local-preview");

  $effect(() => {
    ludraMusicStore.ensureGroupInstalled(group.id, group.name, userId);
  });

  const joined = $derived(groupCall.current?.conversationId === group.id ? groupCall.current : null);
  const groupBot = $derived.by(() => {
    void botTick;
    return groupCallService.getBotInGroup(group.id);
  });
  const groupSession = $derived(ludraMusicStore.getGroupSession(group.id));
  const musicCornerOpen = $derived(ludraMusicStore.isGroupMusicCornerOpen(group.id));
</script>

<GroupHeader {group} onadd={() => (adding = true)} />
{#if joined || group.call}
  <GroupCallPanel call={joined} {group} />
{/if}
{#if groupBot}
  <div class="group-bot-bar" role="status">
    <img
      class="group-bot-bar__av"
      src={buildMusicInstanceEmblemSvg(groupBot.instanceIndex)}
      alt=""
      width="22"
      height="22"
    />
    <strong>{groupBot.botName}</strong>
    <span class="group-bot-bar__tag">BOT</span>
    <span class="group-bot-bar__state">
      {groupBot.connecting
        ? "Conectando…"
        : groupBot.playing && !groupBot.paused
          ? `Tocando · ${groupSession?.queue[groupSession.currentIndex]?.title ?? "na call"}`
          : "Na call (ocioso)"}
    </span>
    <button type="button" class="group-bot-bar__btn" onclick={() => ludraMusicStore.toggleGroupMusicCorner(group.id)}>
      {musicCornerOpen ? "Ver membros" : `Ludra Música (${groupSession?.queue.length ?? 0})`}
    </button>
  </div>
{/if}
<div class="group">
  <div class="group__chat">
    {#key group.id}
      <ChatMessages />
      <ChatComposer recipient={group.name} />
    {/key}
    <DropZone target={group.name} />
  </div>
  {#if musicCornerOpen}
    <MusicCorner mode="group" {group} compact onclose={() => ludraMusicStore.closeGroupMusicCorner(group.id)} />
  {:else}
    <GroupMembers {group} />
  {/if}
</div>

{#if adding}
  <GroupDialog {group} onclose={() => (adding = false)} />
{/if}

<style>
  .group {
    min-height: 0;
    overflow: clip;
    flex-grow: 1;
    display: flex;
  }

  .group__chat {
    position: relative;
    min-width: 0;
    flex-grow: 1;
    display: flex;
    flex-direction: column;
  }

  .group-bot-bar {
    padding: 6px var(--page-gutter);
    background: var(--dark-background-color);
    border-bottom: 1px solid var(--border-color);
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: var(--small-font-size);
    color: var(--muted-color);
  }

  .group-bot-bar__tag {
    padding: 1px 5px;
    border-radius: 3px;
    background: rgba(199, 125, 255, 0.16);
    color: var(--brand-color);
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 9.5px;
    font-weight: 700;
  }

  .group-bot-bar__av {
    border-radius: 50%;
    object-fit: cover;
    display: block;
    flex: none;
  }

  .group-bot-bar__state {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 10.5px;
    color: var(--success-color);
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .group-bot-bar__btn {
    padding: 3px 8px;
    border-radius: 4px;
    border: 1px solid rgba(199, 125, 255, 0.35);
    background: rgba(199, 125, 255, 0.12);
    color: var(--brand-color);
    font-size: var(--tiny-font-size);
    font-weight: 600;
    cursor: pointer;
    flex: none;
  }
</style>
