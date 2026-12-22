<script lang="ts">
  import ProfileCard from "@/components/profile-card/profile-card.svelte";
  import SettingsProfileDock from "./settings-profile-dock.svelte";
  import type { Area } from "@/helpers/crop";
  import type { ImageKind, ImageSource } from "@/helpers/profile-image";
  import { t } from "@/i18n";
  import { chat } from "@/stores/chat.svelte";
  import { profiles } from "@/stores/profiles.svelte";
  import SettingsCroppedImage from "./settings-cropped-image.svelte";

  let { kind, source, area }: { kind: ImageKind; source: ImageSource; area: Area } = $props();

  const fetched = $derived(chat.user ? profiles.loaded[chat.user.id] : undefined);
  const profile = $derived(fetched && chat.user ? { ...fetched, user: chat.user } : undefined);
</script>

{#snippet cropped()}
  <SettingsCroppedImage src={source.preview} image={source.size} {area} />
{/snippet}

{#snippet art()}
  <div class="crop-preview__banner">{@render cropped()}</div>
{/snippet}

{#snippet photo()}
  <div class="crop-preview__photo">{@render cropped()}</div>
{/snippet}

{#if chat.user}
  <div class="crop-preview">
    <span class="crop-preview__title">{t("profile.cropPreview")}</span>
    <div inert>
      <ProfileCard
        person={chat.user}
        {profile}
        presence={chat.user.presence}
        art={kind === "banner" ? art : undefined}
        photo={kind === "photo" ? photo : undefined}
      >
        {#snippet footer()}
          <SettingsProfileDock />
        {/snippet}
      </ProfileCard>
    </div>
    {#if kind === "photo"}
      <div class="crop-preview__chat">
        <div class="crop-preview__circle">{@render cropped()}</div>
        <span class="crop-preview__nick">{chat.user.username}</span>
      </div>
    {/if}
  </div>
{/if}

<style>
  .crop-preview {
    width: 280px;
    flex: none;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .crop-preview__title {
    font-size: var(--small-font-size);
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--subtle-color);
  }

  .crop-preview__banner {
    position: absolute;
    inset: 0;
    overflow: hidden;
  }

  .crop-preview__photo {
    position: relative;
    width: 100%;
    height: 100%;
    overflow: hidden;
    border-radius: 29px;
  }

  .crop-preview__chat {
    padding: 9px 12px;
    display: flex;
    align-items: center;
    gap: 12px;
    border: 1px solid var(--border-color);
    border-radius: 8px;
    background: var(--dark-background-color);
  }

  .crop-preview__circle {
    position: relative;
    width: 36px;
    height: 36px;
    flex: none;
    overflow: hidden;
    border-radius: 50%;
  }

  .crop-preview__nick {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 600;
    color: var(--muted-color);
  }
</style>
