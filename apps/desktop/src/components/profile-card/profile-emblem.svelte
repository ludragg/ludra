<script lang="ts">
  import { Badge } from "@/protocol/ludra/v1/models_pb";
  import { emblems } from "./emblems";

  let { badge }: { badge: Badge } = $props();
</script>

<svg class="profile-emblem" viewBox="0 0 24 24" aria-hidden="true">
  {#each emblems[badge]?.shapes ?? [] as [color, path] (path)}
    <path fill={color} d={path} />
  {/each}
</svg>

<style>
  .profile-emblem {
    display: block;
    width: 100%;
    height: 100%;
  }
</style>
