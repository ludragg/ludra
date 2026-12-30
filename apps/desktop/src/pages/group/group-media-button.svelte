<script lang="ts">
  import CallIcon from "@/components/call-icon/call-icon.svelte";
  import { t } from "@/i18n";
  import GroupMediaPopup from "@/pages/group/group-media-popup.svelte";
  import { music } from "@/stores/music.svelte";
  import { video } from "@/stores/video.svelte";

  let button = $state<HTMLButtonElement | null>(null);
  let menu = $state<HTMLElement>();
  let menuOpen = $state(false);

  const choices = [music, video];
  const musicOpen = $derived(music.popupOpen && !music.popupAnchor);
  const videoOpen = $derived(video.popupOpen && !video.popupAnchor);
  const active = $derived(menuOpen || musicOpen || videoOpen || music.active || video.active);

  function press() {
    if (musicOpen || videoOpen) {
      music.closePopup();
      video.closePopup();
      return;
    }
    menuOpen = !menuOpen;
  }

  function choose(media: typeof music | typeof video) {
    menuOpen = false;
    media.openPopup();
  }

  function onkeydown(event: KeyboardEvent) {
    if (menuOpen && event.key === "Escape" && !event.defaultPrevented) {
      event.preventDefault();
      menuOpen = false;
      button?.focus();
    }
  }

  $effect(() => {
    if (!menuOpen) {
      return;
    }
    const dismiss = (event: Event) => {
      const target = event.target as Node;
      if (!menu?.contains(target) && !button?.contains(target)) {
        menuOpen = false;
      }
    };
    window.addEventListener("pointerdown", dismiss, true);
    return () => window.removeEventListener("pointerdown", dismiss, true);
  });
</script>

<svelte:window {onkeydown} />

<span class="group-media-button">
  <button
    bind:this={button}
    class="group-media-button__trigger"
    class:group-media-button__trigger--active={active}
    aria-label={t("media.open")}
    data-tooltip={menuOpen ? undefined : t("media.open")}
    aria-haspopup="menu"
    aria-expanded={menuOpen}
    onclick={press}
  >
    <CallIcon name="media" />
  </button>
  {#if menuOpen}
    <span class="group-media-button__menu" role="menu" bind:this={menu}>
      {#each choices as media (media.kind)}
        <button type="button" role="menuitem" class="group-media-button__choice" onclick={() => choose(media)}>
          <span class="group-media-button__icon">
            <CallIcon name={media.kind} />
          </span>
          <span class="group-media-button__name">{t(`${media.kind}.title`)}</span>
          {#if media.active}
            <span class="group-media-button__dot"></span>
          {/if}
        </button>
      {/each}
    </span>
  {/if}
</span>

{#if musicOpen && button}
  <GroupMediaPopup media={music} anchor={button} onclose={() => music.closePopup()} />
{/if}

{#if videoOpen && button}
  <GroupMediaPopup media={video} anchor={button} onclose={() => video.closePopup()} />
{/if}

<style>
  .group-media-button {
    position: relative;
    width: 48px;
    height: 48px;
    flex: none;
  }

  .group-media-button__trigger {
    width: 48px;
    height: 48px;
    padding: 14px;
    display: grid;
    place-items: center;
    border: 0;
    border-radius: 50%;
    background: var(--control-background);
    box-shadow: var(--sheen);
    color: var(--muted-color);
    transition:
      background ease 0.1s,
      scale ease 0.1s;
  }

  .group-media-button__trigger:hover {
    background: var(--control-hover-background);
  }

  .group-media-button__trigger:active {
    scale: 0.94;
  }

  .group-media-button__trigger--active,
  .group-media-button__trigger--active:hover {
    background: rgba(199, 125, 255, 0.16);
    color: var(--brand-color);
  }

  .group-media-button__menu {
    position: absolute;
    z-index: 15;
    bottom: calc(100% + 10px);
    left: 50%;
    width: 180px;
    margin-left: -90px;
    padding: 4px;
    display: flex;
    flex-direction: column;
    border: 1px solid var(--border-color);
    border-radius: 8px;
    background: var(--background-color);
    animation: group-media-button-in 0.12s ease-out;
  }

  @keyframes group-media-button-in {
    from {
      opacity: 0;
      scale: 0.97;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .group-media-button__menu {
      animation: none;
    }
  }

  .group-media-button__choice {
    height: 36px;
    padding: 0 10px;
    display: flex;
    align-items: center;
    gap: 10px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--muted-color);
    font-size: var(--hint-font-size);
    text-align: left;
  }

  .group-media-button__choice:hover {
    background: var(--active-color);
  }

  .group-media-button__icon {
    width: 16px;
    height: 16px;
    flex: none;
    display: block;
  }

  .group-media-button__name {
    flex: 1;
  }

  .group-media-button__dot {
    width: 6px;
    height: 6px;
    flex: none;
    border-radius: 50%;
    background: var(--brand-color);
  }
</style>
