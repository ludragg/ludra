<script lang="ts">
  import { tick, untrack } from "svelte";
  import type { Badge } from "@/protocol/ludra/v1/models_pb";
  import "./emblem-motion.css";
  import { emblems } from "./emblems";

  let { badge, hovered = false, opening }: { badge: Badge; hovered?: boolean; opening?: number } = $props();

  let element: SVGSVGElement;
  let playing = $state(false);

  const motion = (names?: string) =>
    names
      ?.split(" ")
      .map((name) => `emblem-part--${name}`)
      .join(" ");

  $effect(() => {
    if (hovered) {
      playing = true;
    }
  });

  $effect(() => {
    const delay = untrack(() => opening);
    if (delay === undefined) {
      return;
    }
    const timer = setTimeout(() => (playing = true), delay);
    return () => clearTimeout(timer);
  });

  $effect(() => {
    if (!playing) {
      return;
    }
    let current = true;
    const finished = async () => {
      await tick();
      if (!current) {
        return;
      }
      const running = element.getAnimations({ subtree: true });
      await Promise.allSettled(running.map((animation) => animation.finished));
      if (current) {
        playing = false;
      }
    };
    void finished();
    return () => (current = false);
  });
</script>

<svg
  bind:this={element}
  class="profile-emblem"
  class:profile-emblem--playing={playing}
  viewBox="0 0 24 24"
  aria-hidden="true"
>
  {#each emblems[badge]?.parts ?? [] as part, index (index)}
    <g class={motion(part.motion)}>
      {#each part.shapes as [color, path, name], order (order)}
        <path fill={color} d={path} class={motion(name)} />
      {/each}
    </g>
  {/each}
</svg>

<style>
  .profile-emblem {
    display: block;
    width: 100%;
    height: 100%;
    overflow: visible;
  }
</style>
