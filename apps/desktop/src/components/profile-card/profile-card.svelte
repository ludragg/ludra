<script lang="ts">
  import type { Snippet } from "svelte";
  import Avatar from "@/components/avatar/avatar.svelte";
  import GithubMark from "@/components/github-mark/github-mark.svelte";
  import Marquee from "@/components/marquee/marquee.svelte";
  import Status from "@/components/status/status.svelte";
  import SteamMark from "@/components/steam-mark/steam-mark.svelte";
  import { openExternal } from "@/helpers/external";
  import { Hover } from "@/helpers/hover.svelte";
  import { t } from "@/i18n";
  import type { Presence, Profile } from "@/protocol/ludra/v1/models_pb";
  import { animationUrl, bannerUrl } from "@/services/server";
  import { chat } from "@/stores/chat.svelte";
  import { profiles, type Person } from "@/stores/profiles.svelte";
  import ProfileBadges from "./profile-badges.svelte";

  let {
    person,
    profile,
    presence,
    activity = "",
    activityIcon,
    failed = false,
    name,
    bio,
    footer,
    art,
    photo,
    bannerAction,
    photoAction,
  }: {
    person: Person;
    profile?: Profile;
    presence: Presence | null;
    activity?: string;
    activityIcon?: Uint8Array;
    failed?: boolean;
    name?: Snippet<[Snippet]>;
    bio?: Snippet;
    footer?: Snippet;
    art?: Snippet;
    photo?: Snippet;
    bannerAction?: Snippet;
    photoAction?: Snippet;
  } = $props();

  let broken = $state<string[]>([]);
  const hover = new Hover();

  const user = $derived({
    id: person.id,
    username: profile?.user?.username ?? person.username,
    avatar: profile ? (profile.user?.avatar ?? "") : (person.avatar ?? ""),
  });
  const banner = $derived(profile?.banner ? bannerUrl(person.id, profile.banner) : null);
  const animation = $derived(profile?.animation ? animationUrl(person.id, profile.animation) : null);
  const steam = $derived(profile?.steam);
  const hasStats = $derived(!!steam?.cs2);
  const hasWall = $derived(!!profile?.gameWall?.favorite?.id || (profile?.gameWall?.liked.length ?? 0) > 0);
  const self = $derived(person.id === chat.user?.id);
  const showGames = $derived(!!steam);
  const gamesOnlyStats = $derived(hasStats && !hasWall && !self);
</script>

{#snippet status()}
  {#if presence !== null}
    <Status {presence} {activity} {activityIcon} hovered={hover.is()} hint={false} scroll />
  {/if}
{/snippet}

<article {@attach hover.on()} class="profile-card" aria-label={t("profile.of", { name: user.username })}>
  <div class="profile-card__art">
    {#if art}
      {@render art()}
    {:else if banner && !broken.includes(banner)}
      <img src={banner} alt="" onerror={() => broken.push(banner)} />
    {/if}
  </div>
  {#if bannerAction}
    <div class="profile-card__art-action">{@render bannerAction()}</div>
  {/if}
  <ProfileBadges badges={profile?.badges ?? []} />
  <div class="profile-card__content" class:profile-card__content--through={!!bannerAction}>
    <div class="profile-card__header">
      <div class="profile-card__photo">
        {#if photo}
          {@render photo()}
        {:else if animation && !broken.includes(animation)}
          <img src={animation} alt="" onerror={() => broken.push(animation)} />
        {:else}
          <Avatar {user} size="fill" />
        {/if}
        {@render photoAction?.()}
      </div>
      <div class="profile-card__heading">
        {#if name}
          {@render name(status)}
        {:else}
          <div class="profile-card__identity">
            <h2 class="profile-card__name"><Marquee text={user.username} active bounce /></h2>
            {@render status()}
          </div>
        {/if}
        {#if profile?.github || showGames}
          <div class="profile-card__links">
            {#if profile?.github}
              <a
                class="profile-card__link profile-card__link--github"
                href="https://github.com/{encodeURIComponent(profile.github)}"
                target="_blank"
                rel="noreferrer"
                aria-label={t("profile.github", { name: user.username })}
                data-tooltip="github.com/{profile.github}"
                onclick={openExternal}
              >
                <GithubMark />
              </a>
            {/if}
            {#if showGames}
              <button
                type="button"
                class="profile-card__link"
                aria-label={gamesOnlyStats ? t("profile.gamesStatsTitle") : t("profile.openGames")}
                data-tooltip={gamesOnlyStats ? t("profile.gamesStatsTitle") : t("profile.openGames")}
                onclick={() => profiles.openGames(user, gamesOnlyStats ? "stats" : "wall")}
              >
                <SteamMark />
              </button>
            {/if}
          </div>
        {/if}
      </div>
    </div>
    {#if failed && !profile}
      <p class="profile-card__bio profile-card__bio--failed" role="alert">{t("profile.loadFailed")}</p>
    {:else if bio}
      {@render bio()}
    {:else if profile?.bio}
      <p class="profile-card__bio">{profile.bio}</p>
    {/if}
  </div>
  {#if footer}
    <div class="profile-card__dock">{@render footer()}</div>
  {/if}
</article>

<style>
  .profile-card {
    position: relative;
    width: 280px;
    height: 262px;
    flex: none;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    border: 1px solid rgba(255, 255, 255, 0.12);
    border-radius: 12px;
    background: var(--dark-background-color);
    text-align: left;
  }

  .profile-card__art {
    position: absolute;
    top: 0;
    right: 0;
    left: 0;
    height: 170px;
    background: #1b1b1b;
  }

  .profile-card__art-action {
    position: absolute;
    top: 0;
    right: 0;
    left: 0;
    height: 170px;
  }

  .profile-card__art img {
    width: 100%;
    height: 100%;
    display: block;
    object-fit: cover;
  }

  .profile-card__art::after {
    content: "";
    position: absolute;
    inset: 0 0 -2px;
    background: linear-gradient(
      180deg,
      rgba(13, 13, 13, 0.08) 0%,
      rgba(13, 13, 13, 0.38) 16%,
      rgba(13, 13, 13, 0.72) 32%,
      rgba(13, 13, 13, 0.93) 48%,
      var(--dark-background-color) 62%
    );
  }

  .profile-card__content {
    position: relative;
    min-height: 0;
    flex-grow: 1;
    padding: 66px 16px 0;
    display: flex;
    flex-direction: column;
    gap: var(--spacing-unit);
  }

  .profile-card__content--through {
    pointer-events: none;
  }

  .profile-card__content--through > :global(*) {
    pointer-events: auto;
  }

  .profile-card__content :global(.status) {
    color: var(--body-color);
  }

  .profile-card__header {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .profile-card__photo {
    position: relative;
    --size: 62px;
    width: 68px;
    height: 68px;
    flex: none;
    padding: 3px;
    border-radius: 32px;
    background: var(--dark-background-color);
  }

  .profile-card__photo > img,
  .profile-card__photo > :global(.avatar) {
    width: 100%;
    height: 100%;
    display: grid;
    border-radius: 29px;
    object-fit: cover;
  }

  .profile-card__heading {
    min-width: 0;
    flex: 1;
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .profile-card__heading > :global(:first-child) {
    min-width: 0;
    flex: 1;
  }

  .profile-card__links {
    flex: none;
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .profile-card__link {
    flex: none;
    width: 30px;
    height: 30px;
    padding: 0;
    display: grid;
    place-items: center;
    border: 1px solid var(--border-color);
    border-radius: 8px;
    background: var(--surface-color);
    color: var(--muted-color);
    transition:
      background ease 0.12s,
      opacity ease 0.12s;
  }

  .profile-card__link:hover {
    background: var(--hover-color);
  }

  .profile-card__link:active {
    opacity: var(--active-opacity);
  }

  .profile-card__link > :global(svg) {
    width: 17px;
    height: 17px;
  }

  .profile-card__link--github > :global(svg) {
    translate: -0.5px 0;
  }

  .profile-card__heading:has(:global(form)) .profile-card__links {
    display: none;
  }

  .profile-card__identity {
    min-width: 0;
    display: flex;
    flex-direction: column;
  }

  .profile-card__name {
    margin: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: var(--font-display);
    font-size: 20px;
    font-weight: 700;
    line-height: 1.2;
    letter-spacing: -0.02em;
    color: var(--muted-color);
    user-select: text;
  }

  .profile-card__bio {
    height: 48px;
    flex: none;
    margin: 0;
    display: -webkit-box;
    overflow: hidden;
    overflow-wrap: anywhere;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    font-size: var(--small-font-size);
    line-height: 16px;
    user-select: text;
  }

  .profile-card__bio--failed {
    color: var(--subtle-color);
  }

  .profile-card__dock {
    position: relative;
    display: flex;
    border-top: 1px solid var(--border-color);
  }
</style>
