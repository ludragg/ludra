<script lang="ts">
  let { text, active = false }: { text: string; active?: boolean } = $props();

  const speed = 30;
  const gap = 28;
  const moveShare = 0.7;

  let box = $state<HTMLElement>();
  let probe = $state<HTMLElement>();
  let period = $state(0);
  let overflow = $state(false);

  const moving = $derived(active && overflow);

  function measure() {
    if (box && probe) {
      period = probe.offsetWidth + gap;
      overflow = probe.offsetWidth > box.clientWidth;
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

<span class="marquee" class:marquee--moving={moving} bind:this={box}>
  <span class="marquee__probe" aria-hidden="true" bind:this={probe}>{text}</span><span
    class="marquee__track"
    style:--period="{period}px"
    style:--time="{period / speed / moveShare}s"
    ><span class="marquee__text">{text}</span>{#if moving}<span class="marquee__text" aria-hidden="true">{text}</span
      >{/if}</span
  >
</span>

<style>
  .marquee {
    position: relative;
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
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
