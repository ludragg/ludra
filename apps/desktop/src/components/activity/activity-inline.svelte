<script lang="ts">
  import type { UserActivity } from "@/services/activity-providers";
  import GameIcon from "./game-icon.svelte";

  let {
    activity,
    showVerb = false,
    muted = false,
  }: { activity: UserActivity; showVerb?: boolean; muted?: boolean } = $props();
</script>

<span
  class="activity-inline"
  class:activity-inline--muted={muted}
  title={muted ? `Jogando ${activity.name} (oculto para outros)` : `Jogando ${activity.name}`}
>
  <GameIcon
    gameId={activity.gameId ?? ""}
    src={activity.iconUrl || activity.coverUrl || ""}
    name={activity.name}
    size={16}
    radius={4}
    decorative
  />
  <span class="activity-inline__text">
    {#if showVerb}
      <span class="activity-inline__verb">Jogando</span>
    {/if}
    <span class="activity-inline__name">{activity.name}</span>
  </span>
</span>

<style>
  .activity-inline {
    max-width: 100%;
    padding: 2px 6px 2px 3px;
    border-radius: 6px;
    background: rgba(199, 125, 255, 0.1);
    border: 1px solid rgba(199, 125, 255, 0.22);
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
    line-height: 1.25;
    animation: activity-inline-in 150ms ease-out;
  }

  .activity-inline--muted {
    background: rgba(255, 255, 255, 0.04);
    border-color: rgba(255, 255, 255, 0.1);
    opacity: 0.72;
  }

  .activity-inline__text {
    display: inline-flex;
    align-items: baseline;
    gap: 4px;
    min-width: 0;
    overflow: hidden;
  }

  .activity-inline__verb {
    font-size: 11px;
    font-weight: 500;
    color: #9ca3af;
    flex: none;
  }

  .activity-inline__name {
    font-size: 11.5px;
    font-weight: 600;
    color: #f0f1f7;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  @keyframes activity-inline-in {
    from {
      opacity: 0;
      transform: translateY(3px);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .activity-inline {
      animation: none;
    }
  }
</style>
