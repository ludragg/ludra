<script lang="ts">
  import { untrack } from "svelte";
  import ProfileCard from "@/components/profile-card/profile-card.svelte";
  import type { Area } from "@/helpers/crop";
  import { profileImageTypes } from "@/helpers/image";
  import {
    cropProfileImage,
    ImageError,
    openProfileImage,
    type ImageKind,
    type ImageSource,
  } from "@/helpers/profile-image";
  import { t } from "@/i18n";
  import { ErrorCode } from "@/protocol/ludra/v1/server_pb";
  import { ServerError } from "@/services/client";
  import { chat } from "@/stores/chat.svelte";
  import { connections } from "@/stores/connections.svelte";
  import { profiles } from "@/stores/profiles.svelte";
  import { cropRequest } from "./crop-request.svelte";
  import { removeRequest } from "./remove-request.svelte";
  import SettingsProfileDock from "./settings-profile-dock.svelte";
  import SettingsGroup from "./settings-group.svelte";
  import SettingsProfileBio from "./settings-profile-bio.svelte";
  import SettingsProfileName from "./settings-profile-name.svelte";
  import SettingsProfileEdit from "./settings-profile-edit.svelte";

  let photoPicker = $state<HTMLInputElement>();
  let bannerPicker = $state<HTMLInputElement>();
  let saving = $state<ImageKind | null>(null);
  let error = $state("");

  const fetched = $derived(chat.user ? profiles.loaded[chat.user.id] : undefined);
  const profile = $derived(fetched && chat.user ? { ...fetched, user: chat.user } : undefined);

  const link = $derived(connections.current?.github);
  const steam = $derived(connections.current?.steam);
  const linked = $derived(
    `${link?.login ?? ""} ${link?.developer ?? false} ${link?.bugHunter ?? false} ${link?.pioneer ?? false} ${link?.stargazer ?? false} ${steam?.personaName ?? ""} ${steam?.profileUrl ?? ""}`,
  );

  $effect(() => {
    void linked;
    untrack(() => {
      if (chat.user) {
        void profiles.refresh(chat.user.id);
      }
    });
  });

  async function run(kind: ImageKind, action: () => Promise<void>) {
    error = "";
    saving = kind;
    try {
      await action();
    } catch (cause) {
      error = describe(cause);
    } finally {
      saving = null;
    }
  }

  function describe(cause: unknown): string {
    if (cause instanceof ImageError) {
      return cause.message;
    }
    return cause instanceof ServerError && cause.code === ErrorCode.TOO_MANY_REQUESTS
      ? t("common.tooManyRequests")
      : t("profile.imageFailed");
  }

  function pick(event: Event, kind: ImageKind) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (file) {
      void choose(kind, file);
    }
  }

  async function choose(kind: ImageKind, file: File) {
    error = "";
    let source: ImageSource | undefined;
    try {
      source = await openProfileImage(file);
      const area = await cropRequest.ask(kind, source);
      if (area) {
        await run(kind, () => send(kind, source!, area));
      }
    } catch (cause) {
      error = describe(cause);
    } finally {
      if (source) {
        URL.revokeObjectURL(source.preview);
      }
    }
  }

  async function send(kind: ImageKind, source: ImageSource, area: Area) {
    const image = await cropProfileImage(source, kind, area);
    if (kind === "banner") {
      profiles.keep(await chat.setBanner(image.data, image.animated ? image.crop : undefined));
    } else if (image.animated) {
      profiles.keep(await chat.setAnimatedAvatar(image.data, image.still, image.crop));
    } else {
      await chat.setAvatar(image.data);
      await profiles.refresh(chat.user!.id);
    }
  }

  function removePhoto() {
    removeRequest.ask("photo", async () => {
      await chat.removeAvatar();
      await profiles.refresh(chat.user!.id);
    });
  }

  function removeBanner() {
    removeRequest.ask("banner", async () => profiles.keep(await chat.removeBanner()));
  }
</script>

{#if chat.user}
  <SettingsGroup title={t("settings.customization")}>
    <div class="settings-profile">
      <div class="settings-profile__card">
        <ProfileCard
          person={chat.user}
          {profile}
          presence={chat.user.presence}
          failed={profiles.failed === chat.user.id}
        >
          {#snippet name(status)}
            <SettingsProfileName {status} />
          {/snippet}
          {#snippet bio()}
            {#if profile}
              <SettingsProfileBio bio={profile.bio} />
            {/if}
          {/snippet}
          {#snippet photoAction()}
            <SettingsProfileEdit
              kind="photo"
              busy={saving === "photo"}
              present={!!chat.user?.avatar}
              label={saving === "photo"
                ? t("settings.saving")
                : t(chat.user?.avatar ? "profile.changePhoto" : "profile.addPhoto")}
              removeLabel={t("profile.removePhoto")}
              disabled={saving !== null}
              onpick={() => photoPicker?.click()}
              onremove={removePhoto}
            />
          {/snippet}
          {#snippet bannerAction()}
            <SettingsProfileEdit
              kind="banner"
              busy={saving === "banner"}
              present={!!profile?.banner}
              label={saving === "banner"
                ? t("settings.saving")
                : t(profile?.banner ? "profile.changeBanner" : "profile.addBanner")}
              removeLabel={t("profile.removeBanner")}
              disabled={saving !== null || !profile}
              onpick={() => bannerPicker?.click()}
              onremove={removeBanner}
            />
          {/snippet}
          {#snippet footer()}
            <SettingsProfileDock />
          {/snippet}
        </ProfileCard>
      </div>
      <input
        bind:this={photoPicker}
        class="sr-only"
        type="file"
        accept={profileImageTypes.join(",")}
        tabindex="-1"
        onchange={(event) => pick(event, "photo")}
      />
      <input
        bind:this={bannerPicker}
        class="sr-only"
        type="file"
        accept={profileImageTypes.join(",")}
        tabindex="-1"
        onchange={(event) => pick(event, "banner")}
      />
      {#if error}
        <span class="settings-profile__error" role="alert">{error}</span>
      {/if}
    </div>
  </SettingsGroup>
{/if}

<style>
  .settings-profile {
    width: 280px;
    margin-top: 6px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .settings-profile__card {
    position: relative;
    width: 280px;
    margin: 0 0 2px;
  }

  .settings-profile__error {
    font-size: var(--small-font-size);
    color: var(--error-color);
  }
</style>
