<script lang="ts">
  import CensorCover from "@/components/censor-cover/censor-cover.svelte";
  import { trackPoster } from "@/helpers/video-poster.svelte";

  let { source, onuncensor }: { source: string; onuncensor: () => void } = $props();

  const poster = trackPoster(() => source);
</script>

<div class="censored-video">
  {#if poster.current}
    <img class="censored-video__media" src={poster.current.url} alt="" draggable="false" />
  {/if}
  <CensorCover {onuncensor} />
</div>

<style>
  .censored-video {
    position: relative;
    width: 100%;
    aspect-ratio: 16 / 9;
    overflow: hidden;
    border-radius: 8px;
    background: #000000;
  }

  .censored-video__media {
    width: 100%;
    height: 100%;
    display: block;
    object-fit: cover;
    filter: blur(28px);
    transform: scale(1.2);
  }
</style>
