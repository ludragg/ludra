<script lang="ts">
  import { Hover } from "@/helpers/hover.svelte";
  import type { Snippet } from "svelte";
  import { Avatar, Status } from "@/components";
  import { t } from "@/i18n";
  import { FriendState, type Friend } from "@/protocol/ludra/v1/models_pb";
  import { profiles } from "@/stores/profiles.svelte";

  let { friend, children }: { friend: Friend; children: Snippet } = $props();

  const user = $derived(friend.user!);

  const hover = new Hover();
</script>

<li class="friend-row" {@attach hover.on()}>
  <button
    class="friend-row__profile"
    aria-label={t("profile.viewOf", { name: user.username })}
    aria-haspopup="dialog"
    onclick={(event) => profiles.toggle(user, event.currentTarget)}
  >
    <Avatar {user} playing={hover.is()} />
    <span class="friend-row__info">
      <span class="friend-row__name">{user.username}</span>
      {#if friend.state === FriendState.ACCEPTED}
        <Status
          presence={user.presence}
          activity={user.activity}
          activityIcon={user.activityIcon}
          hovered={hover.is()}
        />
      {/if}
    </span>
  </button>
  <span class="friend-row__space"></span>
  {@render children()}
</li>

<style>
  .friend-row {
    padding: 8px;
    display: flex;
    align-items: center;
    gap: 12px;
    border-radius: 6px;
    border-top: 1px solid rgba(255, 255, 255, 0.06);
    transition: background ease 0.1s;
  }

  .friend-row:hover {
    background: var(--surface-color);
  }

  .friend-row__profile {
    min-width: 0;
    padding: 0;
    display: flex;
    align-items: center;
    gap: 12px;
    border: 0;
    background: transparent;
    text-align: left;
  }

  .friend-row__profile:hover .friend-row__name {
    text-decoration: underline;
  }

  .friend-row__space {
    flex-grow: 1;
  }

  .friend-row__info {
    min-width: 0;
    display: flex;
    flex-direction: column;
    line-height: 18px;
  }

  .friend-row__name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 600;
    color: var(--muted-color);
  }
</style>
