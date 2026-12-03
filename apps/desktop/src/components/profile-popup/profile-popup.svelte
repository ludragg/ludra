<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import ProfileCard from "@/components/profile-card/profile-card.svelte";
  import UserMenu from "@/components/user-menu/user-menu.svelte";
  import { popupPosition } from "@/helpers/popup-position";
  import { Presence } from "@/protocol/ludra/v1/models_pb";
  import { chat } from "@/stores/chat.svelte";
  import { profiles, type Person } from "@/stores/profiles.svelte";
  import ProfileActions from "./profile-actions.svelte";

  let popup = $state<HTMLElement>();
  let menu = $state<{ person: Person; x: number; y: number } | null>(null);
  let viewport = $state({ width: window.innerWidth, height: window.innerHeight });

  const open = $derived(profiles.open);
  const profile = $derived(open ? profiles.loaded[open.person.id] : undefined);
  const position = $derived(open ? popupPosition(open.anchor, viewport) : null);
  const presence = $derived.by(() => {
    if (!open) {
      return null;
    }
    const { id } = open.person;
    if (id === chat.user?.id) {
      return chat.user.presence;
    }
    const fetched = profile?.user?.presence;
    if (!fetched) {
      return null;
    }
    return (chat.isFriend(id) && chat.presenceOf(id)) || fetched;
  });
  const activity = $derived.by(() => {
    if (!open || presence === null || presence === Presence.OFFLINE || presence === Presence.INVISIBLE) {
      return "";
    }
    const { id } = open.person;
    if (id === chat.user?.id) {
      return chat.user.activity;
    }
    if (chat.presenceOf(id) !== null) {
      return chat.activityOf(id);
    }
    return profile?.user?.activity ?? "";
  });

  const activityIcon = $derived.by(() => {
    if (!activity || !open) {
      return undefined;
    }
    const { id } = open.person;
    if (id === chat.user?.id) {
      return chat.user.activityIcon;
    }
    if (chat.presenceOf(id) !== null) {
      return chat.activityIconOf(id);
    }
    return profile?.user?.activityIcon;
  });

  $effect(() => {
    void [chat.activeId, chat.view];
    untrack(() => profiles.close());
  });

  $effect(() => {
    void open?.person.id;
    menu = null;
  });

  $effect(() => {
    const dismiss = (event: Event) => {
      const target = event.target as Node;
      if (profiles.open && !popup?.contains(target) && !profiles.open.anchor.element?.contains(target)) {
        profiles.close();
      }
    };
    window.addEventListener("pointerdown", dismiss, true);
    window.addEventListener("wheel", dismiss, true);
    return () => {
      window.removeEventListener("pointerdown", dismiss, true);
      window.removeEventListener("wheel", dismiss, true);
    };
  });

  onDestroy(() => profiles.reset());

  function more(button: HTMLElement) {
    const box = button.getBoundingClientRect();
    menu = open ? { person: open.person, x: box.left, y: box.bottom + 6 } : null;
  }

  function onkeydown(event: KeyboardEvent) {
    if (event.key === "Escape" && profiles.open && !menu) {
      event.preventDefault();
      const anchor = profiles.open.anchor.element;
      profiles.close();
      if (anchor instanceof HTMLElement) {
        anchor.focus();
      }
    }
  }

  function onresize() {
    viewport = { width: window.innerWidth, height: window.innerHeight };
    profiles.close();
  }
</script>

<svelte:window {onkeydown} {onresize} />

{#if open && position}
  <div class="profile-popup" bind:this={popup}>
    {#key open.person.id}
      <div
        class="profile-popup__card"
        role="dialog"
        tabindex="-1"
        style:left="{position.left}px"
        style:top="{position.top}px"
        {@attach (card) => card.focus({ preventScroll: true })}
      >
        <ProfileCard
          person={open.person}
          {profile}
          {presence}
          {activity}
          {activityIcon}
          failed={profiles.failed === open.person.id}
        >
          {#snippet footer()}
            <ProfileActions person={open.person} onmore={more} ondone={() => profiles.close()} />
          {/snippet}
        </ProfileCard>
      </div>
    {/key}
    {#if menu}
      <UserMenu user={menu.person} x={menu.x} y={menu.y} viewable={false} onclose={() => (menu = null)} />
    {/if}
  </div>
{/if}

<style>
  .profile-popup {
    display: contents;
  }

  .profile-popup__card {
    position: fixed;
    z-index: 15;
    border-radius: 12px;
    outline: 0;
    animation: profile-popup-in 0.12s ease-out;
  }

  @keyframes profile-popup-in {
    from {
      opacity: 0;
      scale: 0.97;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .profile-popup__card {
      animation: none;
    }
  }
</style>
