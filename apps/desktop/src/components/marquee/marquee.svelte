<script lang="ts">
  let { text, active = false, bounce = false }: { text: string; active?: boolean; bounce?: boolean } = $props();

  const speed = 30;
  const gap = 28;
  const moveShare = 0.7;
  const minimumBounce = 3;

  let box = $state<HTMLElement>();
  let probe = $state<HTMLElement>();
  let period = $state(0);
  let distance = $state(0);
  let overflow = $state(false);

  const moving = $derived(active && overflow);

  function measure() {
    if (box && probe) {
      period = probe.offsetWidth + gap;
      distance = probe.offsetWidth - box.clientWidth;
      overflow = distance > 0;
    }
  }

  $effect(() => {
    void text;
    if (!box || !probe) {
      return;
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    observer.observe(probe);
    return () => observer.disconnect();
  });
</script>

<span
  class="marquee"
  class:marquee--clipped={overflow}
  class:marquee--moving={moving}
  class:marquee--bounce={moving && bounce}
  bind:this={box}
>
  <span class="marquee__probe" aria-hidden="true" bind:this={probe}>{text}</span><span
    class="marquee__track"
    style:--period="{period}px"
    style:--time="{period / speed / moveShare}s"
    style:--distance="{distance}px"
    style:--bounce-time="{Math.max(minimumBounce, distance / speed / moveShare)}s"
    ><span class="marquee__text">{text}</span>{#if moving && !bounce}<span class="marquee__text" aria-hidden="true"
        >{text}</span
      >{/if}</span
  >
</span>

<style>
  .marquee {
    position: relative;
    display: block;
    overflow: hidden;
    white-space: nowrap;
  }

  .marquee--clipped {
    text-overflow: ellipsis;
  }

  .marquee__probe {
    position: absolute;
    top: 0;
    left: 0;
    visibility: hidden;
    pointer-events: none;
  }

  .marquee--moving {
    text-overflow: clip;
    mask-image: linear-gradient(
      90deg,
      transparent,
      #000000 14px,
      #000000 calc(100% - 40px),
      rgba(0, 0, 0, 0.85) calc(100% - 32px),
      rgba(0, 0, 0, 0.55) calc(100% - 20px),
      rgba(0, 0, 0, 0.2) calc(100% - 9px),
      transparent
    );
  }

  .marquee--moving .marquee__track {
    display: inline-flex;
    animation: marquee-loop var(--time) linear infinite;
  }

  .marquee--moving .marquee__text {
    padding-right: 28px;
    flex: none;
  }

  .marquee--bounce {
    mask-image: none;
  }

  .marquee--bounce .marquee__track {
    animation: marquee-bounce var(--bounce-time) linear infinite alternate;
  }

  .marquee--bounce .marquee__text {
    padding-right: 0;
  }

  @keyframes marquee-bounce {
    0%,
    20% {
      transform: translateX(0);
    }
    80%,
    100% {
      transform: translateX(calc(var(--distance) * -1));
    }
  }

  @keyframes marquee-loop {
    0%,
    30% {
      transform: translateX(0);
    }
    to {
      transform: translateX(calc(var(--period) * -1));
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .marquee--moving {
      text-overflow: ellipsis;
      mask-image: none;
    }

    .marquee--moving .marquee__track {
      display: inline;
      animation: none;
    }
  }
</style>
