<script lang="ts">
  import { video } from "@/stores/video.svelte";

  function register(element: HTMLElement) {
    video.area = element;
    return () => {
      video.area = null;
    };
  }
</script>

<div class="watch-stage" {@attach register}></div>

<style>
  .watch-stage {
    width: min(calc(100cqw - 2 * var(--previews-space, 0px)), calc(100cqh * 16 / 9));
    aspect-ratio: 16 / 9;
    flex: none;
    border-radius: 10px;
    background: #000000;
    anchor-name: --watch-stage;
  }
</style>
