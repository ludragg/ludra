<script lang="ts">
  const sparks = Array.from({ length: 26 }, (_, index) => {
    const duration = 9 + ((index * 7) % 9);
    return {
      left: (index * 37 + 11) % 100,
      size: 2 + (index % 3),
      duration,
      delay: (index * 5.3) % duration,
    };
  });
</script>

<div class="embers" aria-hidden="true">
  {#each sparks as spark, index (index)}
    <span
      class="embers__spark"
      class:embers__spark--light={index % 4 === 0}
      style:left="{spark.left}%"
      style:width="{spark.size}px"
      style:height="{spark.size}px"
      style:animation-duration="{spark.duration}s"
      style:animation-delay="-{spark.delay}s"
    ></span>
  {/each}
</div>

<style>
  .embers {
    position: absolute;
    inset: 0;
    overflow: hidden;
    container-type: size;
    pointer-events: none;
  }

  .embers__spark {
    position: absolute;
    bottom: -6px;
    rotate: 45deg;
    background: var(--brand-color);
    opacity: 0;
    animation: embers-rise linear infinite;
  }

  .embers__spark--light {
    background: var(--muted-color);
  }

  @keyframes embers-rise {
    from {
      translate: 0 0;
      opacity: 0;
    }
    15% {
      opacity: 0.45;
    }
    70% {
      opacity: 0.2;
    }
    to {
      translate: 18px -100cqh;
      opacity: 0;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .embers {
      display: none;
    }
  }
</style>
