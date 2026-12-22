<script lang="ts">
  import { cubicInOut } from "svelte/easing";
  import { reveal } from "@/helpers/reveal";
  import { MusicPhase, type MusicRoomState, type MusicTrack } from "@/protocol/ludra/v1/models_pb";
  import { music } from "@/stores/music.svelte";
  import GroupMediaCard from "./group-media-card.svelte";

  let { onopen, onjoin, snapshot }: { onopen?: () => void; onjoin?: () => void; snapshot?: MusicRoomState } = $props();

  let latest: MusicTrack | null = null;
  let clockOffset = $state(0);
  let now = $state(Date.now());

  const outside = $derived(!!onjoin);
  const active = $derived(outside ? !!snapshot?.current : music.active);
  const track = $derived.by(() => {
    latest = (outside ? snapshot?.current : music.room?.current) ?? latest;
    return latest;
  });
  const progress = $derived.by(() => {
    if (!outside) {
      return undefined;
    }
    if (track?.live) {
      return 100;
    }
    const duration = (track?.durationSeconds ?? 0) * 1000;
    if (!snapshot || !duration) {
      return 0;
    }
    const position =
      snapshot.phase === MusicPhase.PLAYING
        ? now + clockOffset - Number(snapshot.startedAtMs)
        : snapshot.phase === MusicPhase.PAUSED
          ? snapshot.pausedAtMs
          : 0;
    return Math.min(100, Math.max(0, (position / duration) * 100));
  });

  $effect(() => {
    if (!outside || snapshot?.phase !== MusicPhase.PLAYING) {
      return;
    }
    void music.serverClockOffset().then((offset) => (clockOffset = offset));
    now = Date.now();
    const ticker = window.setInterval(() => (now = Date.now()), 500);
    return () => window.clearInterval(ticker);
  });
</script>

{#if active && track}
  <div class="group-music-bar" transition:reveal={{ duration: 420, easing: cubicInOut }}>
    <GroupMediaCard media={music} {track} {onopen} {onjoin} {progress} />
  </div>
{/if}

<style>
  .group-music-bar {
    position: relative;
    width: min(320px, 100%);
    flex: none;
  }
</style>
