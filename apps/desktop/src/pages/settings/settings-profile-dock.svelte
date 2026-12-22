<script lang="ts">
  import ProfileAction from "@/components/profile-popup/profile-action.svelte";
  import { t } from "@/i18n";

  const ignore = () => undefined;
</script>

<div class="profile-dock" inert>
  <ProfileAction icon="message" label={t("profile.message")} onclick={ignore} />
  <ProfileAction icon="call" label={t("profile.callShort")} onclick={ignore} />
  <ProfileAction icon="more" label={t("profile.moreShort")} onclick={ignore} />
</div>

<style>
  .profile-dock {
    min-width: 0;
    flex: 1;
    display: flex;
  }
</style>
