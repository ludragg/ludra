<script lang="ts">
  import { startDirectCall } from "@/helpers/direct-call";
  import { t } from "@/i18n";
  import { FriendState } from "@/protocol/ludra/v1/models_pb";
  import { chat } from "@/stores/chat.svelte";
  import { groupCall } from "@/stores/group-call.svelte";
  import type { Person } from "@/stores/profiles.svelte";
  import ProfileAction from "./profile-action.svelte";

  let { person, onmore, ondone }: { person: Person; onmore: (button: HTMLElement) => void; ondone: () => void } =
    $props();

  const self = $derived(person.id === chat.user?.id);
  const friend = $derived(chat.friends.find(({ user }) => user?.id === person.id));
  const relation = $derived(friend?.state ?? null);
  const blocked = $derived(chat.isBlocked(person.id));
  const calling = $derived(
    groupCall.joining ||
      chat.conversations.some(({ id, peer }) => id === groupCall.current?.conversationId && peer?.id === person.id),
  );

  function run(action: () => Promise<unknown>) {
    action().catch(() => undefined);
  }

  async function message() {
    const { username } = person;
    ondone();
    chat.sidebarTab = "direct";
    await chat.start(username);
  }

  async function call() {
    const peer = friend?.user;
    ondone();
    if (peer) {
      chat.sidebarTab = "direct";
      await startDirectCall(peer);
    }
  }

  function edit() {
    ondone();
    chat.editProfile();
  }
</script>

{#if self}
  <ProfileAction icon="edit" label={t("profile.edit")} onclick={edit} />
{:else}
  {#if blocked}
    <ProfileAction icon="unblock" label={t("friends.unblock")} onclick={() => run(() => chat.unblock(person.id))} />
  {:else if relation === FriendState.ACCEPTED}
    <ProfileAction icon="message" label={t("profile.message")} onclick={() => run(message)} />
    <ProfileAction
      icon="call"
      label={t("profile.callShort")}
      description={t("profile.call", { name: person.username })}
      disabled={calling}
      onclick={() => run(call)}
    />
  {:else if relation === FriendState.INCOMING}
    <ProfileAction
      icon="accept"
      label={t("userMenu.acceptFriend")}
      onclick={() => run(() => chat.acceptFriend(person.id))}
    />
  {:else if relation === FriendState.OUTGOING}
    <ProfileAction
      icon="cancel"
      label={t("userMenu.cancelRequest")}
      onclick={() => run(() => chat.removeFriend(person.id))}
    />
  {:else}
    <ProfileAction
      icon="add"
      label={t("userMenu.addFriend")}
      onclick={() => run(() => chat.addFriend(person.username))}
    />
  {/if}
  <ProfileAction icon="more" label={t("profile.moreShort")} description={t("profile.more")} menu onclick={onmore} />
{/if}
