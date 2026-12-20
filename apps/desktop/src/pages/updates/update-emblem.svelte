<script lang="ts">
  import dragon from "@/assets/dragon.png";
  import dragonAlert from "@/assets/dragon-alert.png";
  import { spikes } from "./spikes";

  let {
    progress = null,
    tone = "brand",
  }: {
    progress?: number | null;
    tone?: "brand" | "alert";
  } = $props();

  const frame = spikes(98, 92, 0.9);
  const rings = [120, 190, 270, 360, 460, 570].map((radius, index) => ({
    path: spikes(800, radius, 0.86, index % 2 ? 15 : 0),
    accent: index % 3 === 1,
    opacity: 0.34 - index * 0.04,
    delay: -index * 1.5,
  }));
</script>

<div class="update-emblem update-emblem--{tone}" class:update-emblem--busy={progress !== null}>
  <svg class="update-emblem__echoes" viewBox="0 0 1600 1600" aria-hidden="true">
    <defs>
      <radialGradient id="update-emblem-glow" cx="800" cy="800" r="420" gradientUnits="userSpaceOnUse">
        <stop offset="0" class="update-emblem__glow" stop-opacity="0.18"></stop>
        <stop offset="1" class="update-emblem__glow" stop-opacity="0"></stop>
      </radialGradient>
    </defs>
    <circle cx="800" cy="800" r="420" fill="url(#update-emblem-glow)"></circle>
    {#each rings as ring (ring.path)}
      <path
        class="update-emblem__ring"
        class:update-emblem__ring--accent={ring.accent}
        d={ring.path}
        style:--ring-opacity={ring.opacity}
        style:animation-delay="{ring.delay}s"
      ></path>
    {/each}
  </svg>
  <svg class="update-emblem__frame" viewBox="0 0 196 196" aria-hidden="true">
    <path class="update-emblem__plate" d={frame}></path>
    {#if progress !== null}
      <path class="update-emblem__progress" d={frame} pathLength="100" stroke-dasharray="{Math.max(progress, 0.5)} 100"
      ></path>
    {/if}
  </svg>
  <img
    class="update-emblem__dragon"
    src={tone === "alert" ? dragonAlert : dragon}
    alt=""
    aria-hidden="true"
    draggable="false"
  />
</div>

<style>
  .update-emblem {
    --emblem-size: clamp(104px, 24vh, 196px);
    --glow-color: var(--brand-color);
    position: relative;
    flex: none;
    width: var(--emblem-size);
    height: var(--emblem-size);
    display: grid;
    place-items: center;
  }

  .update-emblem--alert {
    --glow-color: #f6746b;
  }

  .update-emblem__echoes {
    position: absolute;
    left: 50%;
    top: 50%;
    width: 1600px;
    height: 1600px;
    margin: -800px 0 0 -800px;
    overflow: visible;
    pointer-events: none;
  }

  .update-emblem__glow {
    stop-color: var(--glow-color);
  }

  .update-emblem__ring {
    fill: none;
    stroke: #ffffff;
    stroke-width: 1.2;
    stroke-linejoin: round;
    opacity: 0;
    transform-box: fill-box;
    transform-origin: center;
    animation: update-echo 9s cubic-bezier(0.2, 0.55, 0.35, 1) infinite;
  }

  .update-emblem__ring--accent {
    stroke: var(--glow-color);
  }

  .update-emblem--busy .update-emblem__ring {
    animation-duration: 4s;
  }

  .update-emblem__frame {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }

  .update-emblem__plate {
    fill: rgba(13, 13, 13, 0.85);
    stroke: rgba(255, 255, 255, 0.1);
    stroke-width: 1.5;
    stroke-linejoin: round;
  }

  .update-emblem__progress {
    fill: none;
    stroke: var(--glow-color);
    stroke-width: 2.5;
    stroke-linejoin: round;
    transition: stroke-dasharray ease 0.3s;
  }

  .update-emblem__dragon {
    position: relative;
    width: 60%;
    height: 60%;
    user-select: none;
  }

  .update-emblem--busy .update-emblem__dragon {
    animation: update-eyes 4.5s ease-in-out infinite;
  }

  @keyframes update-echo {
    0% {
      transform: scale(0.72);
      opacity: 0;
    }
    25% {
      opacity: var(--ring-opacity);
    }
    100% {
      transform: scale(1.3);
      opacity: 0;
    }
  }

  @keyframes update-eyes {
    50% {
      opacity: 0.6;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .update-emblem__ring {
      animation: none;
      opacity: calc(var(--ring-opacity) * 0.5);
    }

    .update-emblem--busy .update-emblem__dragon {
      animation: none;
    }
  }
</style>
