<script lang="ts">
  import { TitleBar } from "@/components";
  import ImageMenu from "@/components/image-menu/image-menu.svelte";
  import Tooltip from "@/components/tooltip/tooltip.svelte";
  import ForgotPassword from "@/pages/auth/forgot-password.svelte";
  import Login from "@/pages/auth/login.svelte";
  import Register from "@/pages/auth/register.svelte";
  import ResetPassword from "@/pages/auth/reset-password.svelte";
  import type { Screen } from "@/pages/auth/screen";
  import TwoFactor from "@/pages/auth/two-factor.svelte";
  import VerifyEmail from "@/pages/auth/verify-email.svelte";
  import Chat from "@/pages/chat/chat.svelte";
  import Reconnecting from "@/pages/reconnecting/reconnecting.svelte";
  import UpdateNotes from "@/pages/updates/update-notes.svelte";
  import UpdateScreen from "@/pages/updates/update-screen.svelte";
  import UpdateStrip from "@/pages/updates/update-strip.svelte";
  import { Visibility } from "@/protocol/ludra/v1/models_pb";
  import { gameActivity } from "@/services/game-activity";
  import { chat } from "@/stores/chat.svelte";
  import { groupCall } from "@/stores/group-call.svelte";
  import { preferences } from "@/stores/preferences.svelte";
  import { updates } from "@/stores/updates.svelte";

  let screen = $state<Screen>({ name: "login" });

  const inCall = $derived(groupCall.current !== null || groupCall.joining);

  $effect(() => {
    updates.start();
  });

  $effect(() => {
    if (updates.mandatory && updates.phase !== "idle" && inCall) {
      void groupCall.leave();
    }
  });

  $effect(() => {
    if (chat.user) {
      screen = { name: "login" };
    }
  });

  const detectsGames = $derived(
    Boolean(chat.user && !chat.offline) &&
      (chat.activityVisibility === Visibility.PUBLIC || chat.activityVisibility === Visibility.FRIENDS),
  );

  $effect(() => {
    if (detectsGames) {
      gameActivity.start((name, icon) => chat.setActivity(name, icon));
      return () => gameActivity.stop(Boolean(chat.user && !chat.offline));
    }
    gameActivity.stop(Boolean(chat.user && !chat.offline));
  });

  function navigate(next: Screen) {
    chat.notice = "";
    screen = next;
  }
</script>

<div class="app">
  <TitleBar />
  {#if updates.strip}
    <UpdateStrip />
  {/if}
  <div class="app__content">
    {#if chat.user}
      <Chat />
    {:else if chat.restoring}
      <div class="app__loading"></div>
    {:else if screen.name === "register"}
      <Register {navigate} />
    {:else if screen.name === "verify"}
      <VerifyEmail email={screen.email} {navigate} />
    {:else if screen.name === "twoFactor"}
      <TwoFactor email={screen.email} {navigate} />
    {:else if screen.name === "forgot"}
      <ForgotPassword {navigate} />
    {:else if screen.name === "reset"}
      <ResetPassword email={screen.email} {navigate} />
    {:else}
      <Login {navigate} />
    {/if}
    {#if chat.offline}
      <Reconnecting />
    {/if}
  </div>
</div>

<Tooltip />
<ImageMenu />

{#if updates.view === "notes" && updates.upcoming}
  <UpdateNotes release={updates.upcoming} installed={false} />
{:else if updates.view !== "none" && updates.phase !== "idle"}
  <UpdateScreen />
{:else if updates.release}
  <UpdateNotes release={updates.release} installed={true} />
{/if}

<style>
  .app {
    height: 100%;
    overflow: clip;
    display: flex;
    flex-direction: column;
  }

  .app__content {
    position: relative;
    overflow: clip;
    min-height: 0;
    flex-grow: 1;
  }

  .app__loading {
    height: 100%;
    display: grid;
    place-items: center;
    background: linear-gradient(0deg, var(--dark-background-color) 50%, var(--background-color) 100%);
  }
</style>
