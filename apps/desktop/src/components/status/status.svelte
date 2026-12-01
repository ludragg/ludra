<script lang="ts">
  import { activityIconUrl } from "@/helpers/activity-icon";
  import { presenceLabel } from "@/helpers/presence";
  import { t } from "@/i18n";
  import { Presence } from "@/protocol/ludra/v1/models_pb";

  let {
    presence,
    activity = "",
    activityIcon,
  }: { presence: Presence; activity?: string; activityIcon?: Uint8Array } = $props();

  const playing = $derived(
    activity && presence !== Presence.OFFLINE && presence !== Presence.INVISIBLE
      ? t("presence.playing", { game: activity })
      : "",
  );
  const iconUrl = $derived(playing ? activityIconUrl(activityIcon) : "");
</script>

<span class="status">
  <span
    class="status__dot"
    class:status__dot--online={presence === Presence.ONLINE}
    class:status__dot--invisible={presence === Presence.INVISIBLE}
    class:status__dot--busy={presence === Presence.BUSY}
    class:status__dot--away={presence === Presence.AWAY}
  ></span>
  {#if playing}
    {#if iconUrl}
      <img class="status__icon" src={iconUrl} alt="" draggable="false" />
    {/if}
    <span class="status__label status__label--activity" data-tooltip={playing}>{playing}</span>
  {:else}
    <span class="status__label">{presenceLabel(presence)}</span>
  {/if}
</span>

<style>
  .status {
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: var(--small-font-size);
    color: var(--subtle-color);
  }

  .status__dot {
    width: 8px;
    height: 8px;
    flex: none;
    border-radius: 50%;
    background: var(--subtle-color);
  }

  .status__icon {
    width: 14px;
    height: 14px;
    flex: none;
    border-radius: 3px;
    object-fit: contain;
  }

  .status__label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    transform: translateY(1px);
  }

  .status__label--activity {
    color: var(--muted-color);
  }

  .status__dot--online {
    background: var(--success-color);
  }

  .status__dot--away {
    background: var(--away-color);
  }

  .status__dot--busy {
    background: #f6746b;
  }

  .status__dot--invisible {
    background: transparent;
    border: 2px solid var(--subtle-color);
  }
</style>
