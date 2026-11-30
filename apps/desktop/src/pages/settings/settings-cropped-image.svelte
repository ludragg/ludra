<script lang="ts">
  import type { Area, Size } from "@/helpers/crop";

  let { src, image, area }: { src: string; image: Size; area: Area } = $props();
</script>

<img
  class="cropped-image"
  {src}
  alt=""
  draggable="false"
  style:left="{(-area.x / area.width) * 100}%"
  style:top="{(-area.y / area.height) * 100}%"
  style:width="{(image.width / area.width) * 100}%"
  style:height="{(image.height / area.height) * 100}%"
/>

<style>
  .cropped-image {
    position: absolute;
    max-width: none;
    pointer-events: none;
  }
</style>
