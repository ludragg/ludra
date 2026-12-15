<script lang="ts">
  import { Hover } from "@/helpers/hover.svelte";
  import { Avatar, GroupAvatar } from "@/components";
  import CallIcon from "@/components/call-icon/call-icon.svelte";
  import { t } from "@/i18n";
  import { ConversationKind } from "@/protocol/ludra/v1/models_pb";
  import { chat } from "@/stores/chat.svelte";
  import { groupCall, type Ringing } from "@/stores/group-call.svelte";

  let { ringing }: { ringing: Ringing } = $props();

  const group = $derived(
    ringing.direct
      ? undefined
      : chat.conversations.find(({ id, kind }) => id === ringing.conversationId && kind === ConversationKind.GROUP),
  );

  function answer() {
    if (!chat.user) {
      return;
    }
    chat.sidebarTab = ringing.direct ? "direct" : "group";
    chat.select(ringing.conversationId).catch(() => undefined);
    groupCall.join(ringing.conversationId, chat.user.id);
  }

  const hover = new Hover();
</script>

<div class="call-ringing">
  <div class="call-ringing__card" role="alertdialog" aria-label={t("call.incomingDialog")} {@attach hover.on()}>
    <span class="call-ringing__avatar">
      {#if group}
        <GroupAvatar id={group.id} avatar={group.avatar} size="ringing" />
      {:else}
        <Avatar user={ringing.starter} size="ringing" playing={hover.is()} />
      {/if}
    </span>
    <div class="call-ringing__text">
      <span class="call-ringing__name">{group?.name ?? ringing.starter.username}</span>
      <span class="call-ringing__hint"
        >{ringing.direct ? t("call.incoming") : t("group.ringing", { name: ringing.starter.username })}</span
      >
    </div>
    <div class="call-ringing__actions">
      <button
        class="call-ringing__button call-ringing__button--decline"
        aria-label={t("call.decline")}
        data-tooltip={t("call.decline")}
        onclick={() => groupCall.decline()}
      >
        <CallIcon name="hangUp" />
      </button>
      <button
        class="call-ringing__button call-ringing__button--hide"
        aria-label={t("call.hide")}
        data-tooltip={t("call.hide")}
        onclick={() => groupCall.hide()}
      >
        <CallIcon name="dash" />
      </button>
      <button
        class="call-ringing__button call-ringing__button--answer"
        aria-label={t("group.joinCallShort")}
        data-tooltip={t("group.joinCallShort")}
        onclick={answer}
        {@attach (button) => button.focus()}
      >
        <CallIcon name="phone" />
      </button>
    </div>
  </div>
</div>

<style>
  .call-ringing {
    position: fixed;
    inset: 32px 0 0;
    z-index: 10;
    display: grid;
    place-items: center;
    background: rgba(0, 0, 0, 0.6);
  }

  .call-ringing__card {
    width: 280px;
    padding: 32px 24px 24px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 16px;
    border-radius: 12px;
    background: var(--background-color);
    border: 1px solid var(--border-color);
    box-shadow: 0 16px 48px rgba(0, 0, 0, 0.6);
    text-align: center;
  }

  .call-ringing__avatar {
    display: flex;
    border-radius: 50%;
    animation: call-ringing-pulse 1.4s ease-out infinite;
  }

  .call-ringing__text {
    max-width: 100%;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .call-ringing__name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: var(--font-display);
    font-size: 20px;
    font-weight: 600;
    color: var(--muted-color);
  }

  .call-ringing__hint {
    font-size: var(--hint-font-size);
    color: var(--subtle-color);
  }

  .call-ringing__actions {
    margin-top: 8px;
    display: flex;
    align-items: center;
    gap: 24px;
  }

  .call-ringing__button {
    width: 48px;
    height: 48px;
    padding: 14px;
    display: grid;
    place-items: center;
    border: 0;
    border-radius: 50%;
    color: #ffffff;
    transition: background ease 0.1s;
  }

  .call-ringing__button--hide {
    background: rgba(255, 255, 255, 0.08);
    color: var(--muted-color);
  }

  .call-ringing__button--hide:hover {
    background: rgba(255, 255, 255, 0.14);
  }

  .call-ringing__button--decline {
    background: var(--error-color);
  }

  .call-ringing__button--decline:hover {
    background: #c8173f;
  }

  .call-ringing__button--answer {
    background: var(--success-color);
  }

  .call-ringing__button--answer:hover {
    background: #178540;
  }

  @keyframes call-ringing-pulse {
    from {
      box-shadow: 0 0 0 0 rgba(28, 151, 73, 0.5);
    }
    to {
      box-shadow: 0 0 0 18px rgba(28, 151, 73, 0);
    }
  }
</style>
