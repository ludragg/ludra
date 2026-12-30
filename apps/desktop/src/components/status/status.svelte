<script lang="ts">
  import Marquee from "@/components/marquee/marquee.svelte";
  import { activityIconUrl } from "@/helpers/activity-icon";
  import { presenceLabel } from "@/helpers/presence";
  import { t } from "@/i18n";
  import { Presence } from "@/protocol/ludra/v1/models_pb";

  let {
    presence,
    activity = "",
    activityIcon,
    hovered = false,
    hint = true,
    scroll = false,
  }: {
    presence: Presence;
    activity?: string;
    activityIcon?: Uint8Array;
    hovered?: boolean;
    hint?: boolean;
    scroll?: boolean;
  } = $props();

  const playing = $derived(
    activity && presence !== Presence.OFFLINE && presence !== Presence.INVISIBLE
      ? t("presence.playing", { game: activity })
      : "",
  );
  const iconUrl = $derived(playing ? activityIconUrl(activityIcon) : "");
</script>

{#snippet dot()}
  <span
    class="status__dot"
    class:status__dot--online={presence === Presence.ONLINE}
    class:status__dot--invisible={presence === Presence.INVISIBLE}
    class:status__dot--busy={presence === Presence.BUSY}
    class:status__dot--away={presence === Presence.AWAY}
  ></span>
{/snippet}

<span class="status" class:status--swapped={playing && hovered} data-tooltip={(hint && playing) || undefined}>
  <span class="status__track">
    {#if playing}
      <span class="status__line">
        {#if iconUrl}
          <img class="status__icon" src={iconUrl} alt="" draggable="false" />
        {:else}
          {@render dot()}
        {/if}
        <span class="status__label status__label--activity">
          {#if scroll}
            <Marquee text={playing} active bounce />
          {:else}
            {playing}
          {/if}
        </span>
      </span>
    {/if}
    <span class="status__line">
      {@render dot()}
      <span class="status__label">{presenceLabel(presence)}</span>
    </span>
  </span>
</span>

<style>
  .status {
    --line: 20px;
    min-width: 0;
    max-width: 100%;
    height: var(--line);
    margin: -2px 0;
    flex-shrink: 0;
    display: block;
    overflow: hidden;
    font-size: var(--small-font-size);
    line-height: 16px;
    color: var(--subtle-color);
  }

  .status__track {
    display: flex;
    flex-direction: column;
    transition: transform ease 0.2s;
  }

  .status--swapped .status__track {
    transform: translateY(calc(-1 * var(--line)));
  }

  .status__line {
    min-width: 0;
    height: var(--line);
    flex: none;
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .status__dot {
    width: 8px;
    height: 8px;
    flex: none;
    border-radius: 50%;
    background: var(--subtle-color);
    transform: translateY(1px);
  }

  .status__icon {
    width: 14px;
    height: 14px;
    flex: none;
    border-radius: 3px;
    object-fit: contain;
    transform: translateY(1px);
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
