<script lang="ts">
  import { untrack } from "svelte";
  import CallIcon from "@/components/call-icon/call-icon.svelte";
  import CallTile from "@/components/call-tile/call-tile.svelte";
  import CameraFullscreen from "@/components/camera-fullscreen/camera-fullscreen.svelte";
  import Embers from "@/components/embers/embers.svelte";
  import CallSecurity from "@/components/call-security/call-security.svelte";
  import ScreenPicker from "@/components/screen-picker/screen-picker.svelte";
  import ResizeHandle from "@/components/resize-handle/resize-handle.svelte";
  import ScreenPreview from "@/components/screen-preview/screen-preview.svelte";
  import ScreenView from "@/components/screen-view/screen-view.svelte";
  import WatchStage from "@/components/watch-stage/watch-stage.svelte";
  import { Elapsed } from "@/helpers/duration.svelte";
  import { lastShown, Stage, stageContent } from "@/helpers/stage.svelte";
  import { stageTransition } from "@/helpers/transition";
  import { fitTiles } from "@/helpers/tiles";
  import { toDate } from "@/helpers/time";
  import { t } from "@/i18n";
  import { ConversationKind, type Conversation, type User } from "@/protocol/ludra/v1/models_pb";
  import GroupMediaButton from "@/pages/group/group-media-button.svelte";
  import GroupMusicBar from "@/pages/group/group-music-bar.svelte";
  import { chat } from "@/stores/chat.svelte";
  import { preferences } from "@/stores/preferences.svelte";
  import { profiles } from "@/stores/profiles.svelte";
  import { music } from "@/stores/music.svelte";
  import { groupCall, type GroupCurrent } from "@/stores/group-call.svelte";
  import { video } from "@/stores/video.svelte";
  import CallVolumeMenu from "./call-volume-menu.svelte";

  let { call, conversation }: { call: GroupCurrent | null; conversation: Conversation } = $props();

  const direct = $derived(conversation.kind !== ConversationKind.GROUP);
  const joined = $derived(!!call);

  $effect(() => {
    if (joined) {
      return untrack(() => groupCall.watchCameras());
    }
  });

  let menu = $state<{ user: User; x: number; y: number } | null>(null);
  let enlargedId = $state<string | null>(null);
  let picking = $state(false);

  const elapsed = new Elapsed();

  const people = $derived.by(() => {
    const participants = call?.participantIds ?? conversation.call?.participantIds ?? [];
    const ringingIds = (conversation.call?.ringingIds ?? []).filter((id) => !participants.includes(id));
    return [...participants, ...ringingIds].map((id) => {
      const user =
        id === chat.user?.id
          ? chat.user
          : id === conversation.peer?.id
            ? conversation.peer
            : conversation.members.find((member) => member.id === id);
      const self = id === chat.user?.id;
      const state = call ? groupCall.states[id] : undefined;
      return {
        id,
        user: { id, username: user?.username ?? chat.nameOf(id), avatar: user?.avatar ?? "" } as User,
        self,
        muted: call && self ? groupCall.muted : (state?.muted ?? !!conversation.call?.mutedIds.includes(id)),
        deafened:
          call && self ? groupCall.deafened : (state?.deafened ?? !!conversation.call?.deafenedIds.includes(id)),
        speaking: !!call && !groupCall.deafened && groupCall.speaking.has(id),
        ringing: ringingIds.includes(id),
        live: call && self ? groupCall.sharing : state ? !!state.sharing : !!conversation.call?.sharingIds.includes(id),
        quality: state?.sharing ?? "",
        camera: !call ? null : self ? groupCall.camera : (groupCall.cameras[id] ?? null),
        cameraOn: call ? (self ? !!groupCall.camera : !!state?.camera) : !!conversation.call?.cameraIds.includes(id),
      };
    });
  });

  const watched = $derived(people.find(({ id }) => id === groupCall.watchingId) ?? null);
  const watchers = $derived(watched && chat.user ? viewerNames(watched.id, [chat.user.id]) : []);
  const screened = lastShown(() =>
    watched
      ? {
          stream: groupCall.screen,
          userId: watched.id,
          name: watched.user.username,
          quality: watched.quality,
          viewers: watchers,
        }
      : null,
  );
  const sharers = $derived(people.filter(({ live, self, id }) => live && !self && id !== groupCall.watchingId));
  const watchingVideo = $derived(!!call && video.shown);
  const clip = $derived.by(() => {
    if (!call) {
      return conversation.call?.video ?? null;
    }
    return video.active && !video.watching ? (video.room?.current ?? null) : null;
  });

  $effect(() => {
    if (clip) {
      video.ensureThumb(clip.videoId);
    }
  });

  const videoViewers = $derived(
    (call ? (video.room?.listenerIds ?? []) : (conversation.call?.videoViewerIds ?? [])).map((id) => chat.nameOf(id)),
  );

  const previewCount = $derived(sharers.length + Number(!!call && groupCall.sharing) + Number(!!clip));

  function viewerNames(sharerId: string, others: string[] = []): string[] {
    const participants = (call ?? conversation.call)?.participantIds ?? [];
    const reported = call
      ? groupCall.states[sharerId]?.viewers
      : conversation.call?.streamViewers.find((stream) => stream.sharerId === sharerId)?.viewerIds;
    const ids = new Set([...(reported ?? []), ...others]);
    return [...ids].filter((id) => participants.includes(id)).map((id) => chat.nameOf(id));
  }

  function previewWidth(count: number): number {
    return [144, 144, 112, 88, 76][count] ?? 64;
  }

  const ringing = $derived(groupCall.ringing?.conversationId === conversation.id ? groupCall.ringing : null);
  const startedAt = $derived(conversation.call?.startedAt ? toDate(conversation.call.startedAt).getTime() : null);

  function join(camera = false) {
    if (chat.user) {
      groupCall.join(conversation.id, chat.user.id, camera);
    }
  }

  function watchSharer(peerId: string) {
    if (call) {
      groupCall.watch(peerId);
    } else if (chat.user) {
      groupCall.joinWatching(conversation.id, chat.user.id, peerId);
    }
  }

  function watchClip() {
    if (call) {
      video.watch();
    } else if (chat.user) {
      video.joinWatching(conversation.id, chat.user.id);
    }
  }

  function openMenu(event: MouseEvent, user: User) {
    event.preventDefault();
    menu = { user, x: event.clientX, y: event.clientY };
  }

  function menuKey(event: KeyboardEvent, user: User) {
    if (event.key === "ContextMenu") {
      event.preventDefault();
      const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
      menu = { user, x: box.left, y: box.bottom + 8 };
    }
  }

  const enlarged = $derived(enlargedId ? (people.find(({ id, camera }) => id === enlargedId && camera) ?? null) : null);

  $effect(() => {
    if (enlargedId && !enlarged) {
      enlargedId = null;
    }
  });

  const watchMinimum = 320;
  const stage = new Stage(
    () => stageContent(watchingVideo, !!call && !!watched),
    () => conversation.id,
  );
  const watchingNow = $derived(!!stage.content);
  const squares = $derived(people.some(({ camera }) => !!camera));
  const morphKey = $derived(people.map(({ id, camera }) => `${id}${camera ? "+" : ""}`).join());
  let morphing = $state(false);
  let morphTimer: number | undefined;

  $effect.pre(() => {
    void morphKey;
    morphing = true;
    window.clearTimeout(morphTimer);
    morphTimer = window.setTimeout(() => (morphing = false), 300);
  });

  $effect(() => () => window.clearTimeout(morphTimer));
  const dualMinimum = 300;
  const stageGap = 12;

  const dual = $derived(stage.content === "both");
  let panelBox = $state(0);
  let stageBox = $state<DOMRectReadOnly>();

  function dualHeight(): number {
    const chosen = preferences.values.dualHeight;
    if (!stageBox?.width || !panelBox) {
      return chosen;
    }
    const around = panelBox - Math.round(stageBox.height);
    const fitted = around + Math.ceil((((stageBox.width - stageGap) / 2) * 9) / 16);
    return Math.max(dualMinimum, Math.min(chosen, fitted));
  }

  const panelHeight = $derived.by(() => {
    if (dual) {
      return `${dualHeight()}px`;
    }
    const height = watchingNow ? Math.max(watchMinimum, preferences.values.watchHeight) : preferences.values.callHeight;
    return height ? `${height}px` : undefined;
  });
  const previewInset = $derived(!watchingNow && previewCount > 0 ? previewWidth(previewCount) + 24 : 0);
  const sideWidth = $derived(`${Math.max(previewCount > 0 ? previewWidth(previewCount) : 0, 76)}px`);

  const tileBase = $derived(direct ? 80 : 64);
  const tileMax = $derived(direct ? 320 : 240);
  const tileGap = $derived(direct ? 32 : 20);
  const tileRoom = 16;

  let peopleWidth = $state(0);
  let peopleHeight = $state(0);

  const layout = $derived(
    fitTiles(people.length, peopleWidth - 2 * previewInset, peopleHeight - tileRoom, tileBase, tileMax, tileGap),
  );
</script>

<section
  class="call-panel"
  class:call-panel--direct={direct}
  class:call-panel--watching={watchingNow}
  bind:offsetHeight={panelBox}
  style:height={panelHeight}
  style:--previews-space="{previewInset}px"
  style:--side={sideWidth}
  aria-label={direct ? t("call.panel") : t("group.callPanel")}
>
  <Embers />
  {#if stage.content}
    <div class="call-panel__stage" bind:contentRect={stageBox}>
      {#if stage.content !== "video" && screened.value}
        <div class="call-panel__cell">
          <ScreenView {...screened.value} onclose={() => stageTransition(() => groupCall.unwatch())} />
        </div>
      {/if}
      {#if stage.content !== "screen"}
        <div class="call-panel__cell">
          <WatchStage />
        </div>
      {/if}
    </div>
  {/if}
  <div
    class="call-panel__people"
    class:call-panel__people--squares={squares}
    class:call-panel__people--morphing={morphing}
    bind:clientWidth={peopleWidth}
    bind:clientHeight={peopleHeight}
    style:--tile={watchingNow ? undefined : `${layout.tile}px`}
    style:--photo={watchingNow ? undefined : `${layout.photo}px`}
    style:min-height={watchingNow ? undefined : `${layout.minHeight + tileRoom}px`}
  >
    {#each people as person (person.id)}
      {@const adjustable = !!call && !person.self && !person.ringing}
      <div class="call-panel__person">
        <span
          class="call-panel__avatar"
          class:call-panel__avatar--speaking={person.speaking && !person.muted}
          class:call-panel__avatar--ringing={person.ringing}
          class:call-panel__avatar--camera={!!person.camera}
          class:call-panel__avatar--live={person.live}
        >
          <button
            class="call-panel__adjust"
            aria-haspopup="dialog"
            aria-label={t("profile.viewOf", { name: person.user.username })}
            onclick={(event) => profiles.toggle(person.user, event.currentTarget)}
            oncontextmenu={(event) => adjustable && openMenu(event, person.user)}
            onkeydown={(event) => adjustable && menuKey(event, person.user)}
          >
            <CallTile user={person.user} stream={person.camera} speaking={person.speaking && !person.muted} />
          </button>
          {#if person.camera}
            <button
              type="button"
              class="call-panel__enlarge"
              aria-label={t("call.enlargeCamera", { name: person.user.username })}
              data-tooltip={t("call.enlargeCamera", { name: person.user.username })}
              onclick={() => (enlargedId = person.id)}
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />
              </svg>
            </button>
          {/if}
          {#if person.deafened || person.muted}
            <span
              class="call-panel__badge"
              role="img"
              aria-label={person.deafened
                ? t("call.peerDeafened", { name: person.user.username })
                : t("call.peerMuted", { name: person.user.username })}
            >
              <CallIcon name={person.deafened ? "headphonesOff" : "micOff"} />
            </span>
          {/if}
          {#if person.cameraOn}
            <span
              class="call-panel__badge call-panel__badge--camera"
              role="img"
              aria-label={t("call.peerCamera", { name: person.user.username })}
            >
              <CallIcon name="camera" />
            </span>
          {/if}
          {#if person.live}
            <span class="call-panel__live">{t("screen.live")}</span>
          {/if}
        </span>
      </div>
    {/each}
  </div>
  {#if previewCount > 0}
    <div class="call-panel__previews">
      {#if clip}
        <ScreenPreview
          image={video.thumbs[clip.videoId] ?? null}
          name={clip.title}
          label={t("video.watch")}
          viewers={videoViewers}
          width={previewWidth(previewCount)}
          disabled={groupCall.joining}
          onwatch={watchClip}
        />
      {/if}
      {#if groupCall.sharing && chat.user}
        <ScreenPreview
          image={groupCall.ownPreview}
          name={chat.user.username}
          width={previewWidth(previewCount)}
          viewers={groupCall.viewers.map((id) => chat.nameOf(id))}
          own
        />
      {/if}
      {#each sharers as sharer (sharer.id)}
        <ScreenPreview
          image={(call ? groupCall.previews : groupCall.outsidePreviews[conversation.id])?.[sharer.id] ?? null}
          name={sharer.user.username}
          width={previewWidth(previewCount)}
          disabled={groupCall.joining}
          locked={!!call && groupCall.lockedBy(sharer.id)}
          viewers={viewerNames(sharer.id)}
          onwatch={() => watchSharer(sharer.id)}
        />
      {/each}
    </div>
  {/if}
  {#if call}
    <span class="call-panel__status" aria-live="polite">
      {elapsed.format(startedAt ?? call.startedAt)}
      <CallSecurity
        peers={people
          .filter(({ self, ringing }) => !self && !ringing)
          .map(({ id, user }) => ({ id, name: user.username }))}
      />
    </span>
  {/if}
  {#if !call}
    <GroupMusicBar snapshot={conversation.call?.music} onjoin={() => join()} />
    <div class="call-panel__controls">
      {#if ringing}
        <button
          class="call-panel__button call-panel__button--leave"
          aria-label={t("call.decline")}
          data-tooltip={t("call.decline")}
          onclick={() => groupCall.decline()}
        >
          <CallIcon name="hangUp" />
        </button>
        {#if !ringing.hidden && preferences.values.callSounds}
          <button
            class="call-panel__button"
            aria-label={t("call.hide")}
            data-tooltip={t("call.hide")}
            onclick={() => groupCall.hide()}
          >
            <CallIcon name="dash" />
          </button>
        {/if}
      {/if}
      <button
        class="call-panel__button call-panel__button--join"
        aria-label={t("group.joinCallShort")}
        data-tooltip={t("group.joinCallShort")}
        disabled={groupCall.joining}
        onclick={() => join()}
      >
        <CallIcon name="phone" />
      </button>
      <button
        class="call-panel__button call-panel__button--join"
        aria-label={t("group.joinWithCamera")}
        data-tooltip={t("group.joinWithCamera")}
        disabled={groupCall.joining}
        onclick={() => join(true)}
      >
        <CallIcon name="camera" />
      </button>
    </div>
  {:else}
    <GroupMusicBar onopen={() => music.openPopup()} />
    <div class="call-panel__controls">
      <button
        class="call-panel__button"
        class:call-panel__button--off={groupCall.muted}
        aria-label={groupCall.muted ? t("call.unmute") : t("call.mute")}
        data-tooltip={groupCall.muted ? t("call.unmute") : t("call.mute")}
        aria-pressed={groupCall.muted}
        onclick={() => groupCall.toggleMute()}
      >
        <CallIcon name={groupCall.muted ? "micOff" : "mic"} />
      </button>
      <button
        class="call-panel__button"
        class:call-panel__button--off={groupCall.deafened}
        aria-label={groupCall.deafened ? t("call.undeafen") : t("call.deafen")}
        data-tooltip={groupCall.deafened ? t("call.undeafen") : t("call.deafen")}
        aria-pressed={groupCall.deafened}
        onclick={() => groupCall.toggleDeafen()}
      >
        <CallIcon name={groupCall.deafened ? "headphonesOff" : "headphones"} />
      </button>
      <button
        class="call-panel__button"
        class:call-panel__button--off={!!groupCall.camera}
        aria-label={groupCall.camera ? t("call.cameraOff") : t("call.cameraOn")}
        data-tooltip={groupCall.camera ? t("call.cameraOff") : t("call.cameraOn")}
        aria-pressed={!!groupCall.camera}
        onclick={() => groupCall.toggleCamera()}
      >
        <CallIcon name="camera" />
      </button>
      <span class="call-panel__share">
        <button
          class="call-panel__button"
          class:call-panel__button--off={groupCall.sharing}
          aria-label={groupCall.sharing ? t("screen.options") : t("screen.share")}
          data-tooltip={groupCall.sharing ? t("screen.options") : t("screen.share")}
          aria-pressed={groupCall.sharing}
          onclick={() => (picking = !picking)}
        >
          <CallIcon name="screen" />
        </button>
        {#if picking}
          <ScreenPicker
            current={groupCall.shareSettings}
            onshare={(sourceId, quality) => groupCall.startShare(sourceId, quality)}
            onstop={() => groupCall.stopShare()}
            onclose={() => (picking = false)}
          />
        {/if}
      </span>
      <GroupMediaButton />
      <button
        class="call-panel__button call-panel__button--leave"
        aria-label={t("group.leaveCall")}
        data-tooltip={t("group.leaveCall")}
        onclick={() => groupCall.leave()}
      >
        <CallIcon name="hangUp" />
      </button>
    </div>
  {/if}
  <ResizeHandle
    setting={dual ? "dualHeight" : watchingNow ? "watchHeight" : "callHeight"}
    minimum={dual ? dualMinimum : watchingNow ? watchMinimum : 180}
  />
</section>

{#if menu}
  <CallVolumeMenu user={menu.user} x={menu.x} y={menu.y} onclose={() => (menu = null)} />
{/if}

{#if enlarged?.camera}
  <CameraFullscreen stream={enlarged.camera} name={enlarged.user.username} onclose={() => (enlargedId = null)} />
{/if}

<style>
  .call-panel {
    position: relative;
    max-height: calc(100% - 200px);
    flex: none;
    justify-content: center;
    padding: 24px var(--page-gutter);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 16px;
    background: #090909;
    border-bottom: 1px solid var(--border-color);
  }

  .call-panel--direct {
    padding: 28px var(--page-gutter) 24px;
    gap: 12px;
  }

  .call-panel--direct .call-panel__people {
    gap: 32px;
  }

  .call-panel--direct .call-panel__badge {
    --badge: 28px;
    padding: 6px;
  }

  .call-panel--direct .call-panel__controls {
    margin-top: 8px;
  }

  .call-panel__people {
    align-self: stretch;
    flex: 1 1 0;
    padding: 0 var(--previews-space);
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    align-content: center;
    justify-content: center;
    gap: 20px;
    contain: size;
  }

  .call-panel__person {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
  }

  .call-panel__avatar {
    --size: var(--photo);
    position: relative;
    width: var(--size);
    height: var(--size);
    flex: none;
    display: flex;
    border-radius: 50%;
    box-shadow:
      0 0 0 3px #090909,
      0 0 0 6px transparent;
    transition:
      box-shadow ease 0.15s,
      border-radius ease 0.25s;
  }

  .call-panel__avatar :global(.avatar) {
    border-radius: inherit;
  }

  .call-panel__people--squares .call-panel__avatar {
    --size: var(--tile);
    border-radius: 14px;
  }

  .call-panel__people--morphing .call-panel__avatar {
    transition:
      box-shadow ease 0.15s,
      border-radius ease 0.25s,
      width ease 0.25s,
      height ease 0.25s;
  }

  .call-panel__avatar--speaking {
    box-shadow:
      0 0 0 3px #090909,
      0 0 0 6px var(--success-color);
  }

  .call-panel__people .call-panel__avatar--camera {
    --size: var(--tile);
    border-radius: 14px;
  }

  .call-panel__adjust {
    width: 100%;
    height: 100%;
    padding: 0;
    display: flex;
    border: 0;
    border-radius: inherit;
    background: transparent;
  }

  .call-panel__enlarge {
    position: absolute;
    right: 6px;
    bottom: 6px;
    width: 24px;
    height: 24px;
    padding: 5px;
    display: grid;
    place-items: center;
    border: 0;
    border-radius: 6px;
    background: rgba(0, 0, 0, 0.6);
    color: #ffffff;
    opacity: 0;
    transition: opacity ease 0.15s;
  }

  .call-panel__avatar:hover .call-panel__enlarge,
  .call-panel__enlarge:focus-visible {
    opacity: 1;
  }

  .call-panel__avatar--live .call-panel__enlarge {
    right: auto;
    left: 50%;
    bottom: 16px;
    transform: translateX(-50%);
  }

  .call-panel__enlarge:hover {
    background: rgba(30, 30, 30, 0.9);
  }

  .call-panel__enlarge svg {
    width: 14px;
    height: 14px;
  }

  .call-panel__badge {
    --badge: 24px;
    position: absolute;
    top: calc(14.64% - var(--badge) / 2);
    right: calc(14.64% - var(--badge) / 2);
    width: var(--badge);
    height: var(--badge);
    padding: 5px;
    display: grid;
    place-items: center;
    border-radius: 50%;
    background: var(--dark-background-color);
    border: 2px solid #090909;
    color: #f6746b;
  }

  .call-panel__badge--camera {
    left: calc(14.64% - var(--badge) / 2);
    right: auto;
    color: var(--muted-color);
  }

  .call-panel__people--squares .call-panel__badge,
  .call-panel__avatar--camera .call-panel__badge {
    top: -4px;
    right: -4px;
  }

  .call-panel__people--squares .call-panel__badge--camera,
  .call-panel__avatar--camera .call-panel__badge--camera {
    left: -4px;
    right: auto;
  }

  .call-panel__status {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    font-size: var(--hint-font-size);
    color: var(--subtle-color);
    font-variant-numeric: tabular-nums;
  }

  .call-panel__controls {
    position: relative;
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .call-panel__button {
    position: relative;
    width: 48px;
    height: 48px;
    padding: 14px;
    flex: none;
    display: grid;
    place-items: center;
    border: 0;
    border-radius: 50%;
    background: var(--control-background);
    box-shadow: var(--sheen);
    color: var(--muted-color);
    transition: background ease 0.1s;
  }

  .call-panel__button:hover {
    background: var(--control-hover-background);
  }

  .call-panel__button--off,
  .call-panel__button--off:hover {
    background: var(--muted-color);
    color: var(--on-brand-color);
  }

  .call-panel__button--leave,
  .call-panel__button--leave:hover {
    background: var(--error-color);
    color: #ffffff;
  }

  .call-panel__button--leave:hover {
    background: #c8173f;
  }

  .call-panel__button--join,
  .call-panel__button--join:hover {
    background: var(--success-color);
    color: #ffffff;
  }

  .call-panel__button--join:hover:not(:disabled) {
    background: #178540;
  }

  .call-panel__button--join:disabled {
    opacity: 0.5;
    cursor: default;
  }

  .call-panel__avatar--ringing {
    animation: call-panel__avatar-ringing 1.4s ease-out infinite;
  }

  .call-panel__avatar--ringing :global(.avatar) {
    filter: saturate(0.2) brightness(0.75);
  }

  @keyframes call-panel__avatar-ringing {
    from {
      box-shadow:
        0 0 0 3px #090909,
        0 0 0 3px rgba(142, 145, 155, 0.7);
    }
    to {
      box-shadow:
        0 0 0 3px #090909,
        0 0 0 14px rgba(142, 145, 155, 0);
    }
  }

  .call-panel__live {
    position: absolute;
    left: 50%;
    bottom: -8px;
    padding: 1px 6px;
    transform: translateX(-50%);
    border-radius: 4px;
    border: 2px solid #090909;
    background: var(--error-color);
    color: #ffffff;
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.04em;
    white-space: nowrap;
    pointer-events: none;
  }

  .call-panel__previews {
    position: absolute;
    left: var(--page-gutter);
    top: 24px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .call-panel__share {
    position: relative;
    display: flex;
  }

  .call-panel--watching,
  .call-panel--direct.call-panel--watching {
    padding-top: 16px;
    padding-bottom: 16px;
  }

  .call-panel:not(.call-panel--watching) {
    min-height: max-content;
  }

  .call-panel__stage {
    position: relative;
    width: 100%;
    min-height: 0;
    display: flex;
    gap: 12px;
  }

  .call-panel--watching .call-panel__stage {
    flex: 1 1 auto;
    padding: 0 calc(var(--side) + 16px);
  }

  .call-panel__cell {
    flex: 1 1 0;
    min-width: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    container-type: size;
  }

  .call-panel__cell:first-child:not(:only-child) {
    justify-content: flex-end;
  }

  .call-panel__cell:last-child:not(:only-child) {
    justify-content: flex-start;
  }

  .call-panel--watching .call-panel__previews {
    top: 16px;
  }

  .call-panel--watching .call-panel__people,
  .call-panel--direct.call-panel--watching .call-panel__people {
    position: absolute;
    transition: bottom ease-in-out 0.42s;
    top: 16px;
    right: var(--page-gutter);
    bottom: 120px;
    width: 76px;
    padding: 6px 0;
    flex-direction: column;
    flex-wrap: nowrap;
    justify-content: flex-start;
    gap: 18px;
    overflow-y: auto;
  }

  .call-panel--watching:has(:global(.group-music-bar)) .call-panel__people {
    bottom: 168px;
  }

  .call-panel--watching .call-panel__people {
    --photo: 52px;
    --tile: 52px;
  }

  .call-panel--watching .call-panel__enlarge {
    right: 3px;
    bottom: 3px;
    width: 18px;
    height: 18px;
    padding: 3px;
    border-radius: 5px;
  }

  .call-panel--watching .call-panel__avatar--live .call-panel__enlarge {
    right: auto;
    bottom: 13px;
  }

  .call-panel--watching .call-panel__enlarge svg {
    width: 12px;
    height: 12px;
  }

  .call-panel--watching .call-panel__avatar--camera {
    border-radius: 12px;
  }

  .call-panel--watching .call-panel__people--squares .call-panel__avatar {
    border-radius: 12px;
  }
</style>
