<script lang="ts">
  import dragon from "@/assets/dragon.png";

  let { message }: { message: string } = $props();
</script>

<div class="friends-empty">
  <div class="friends-empty__dragon" aria-hidden="true">
    <div class="friends-empty__face">
      <img class="friends-empty__image" src={dragon} alt="" draggable="false" />
      <svg class="friends-empty__eyelids" viewBox="0 0 256 256">
        <path
          d="M80.9 102.3L65.5 103.2L57.2 111.3L64.4 137.5L76.4 142.9L99.4 154.2L115.6 165.2L110.3 138.8L92.4 122.8ZM175.2 102.3L190.6 103.2L198.9 111.3L191.7 137.5L179.7 142.9L156.7 154.2L140.5 165.2L145.8 138.8L163.7 122.8Z"
        />
      </svg>
    </div>
    <svg class="friends-empty__sleep" viewBox="0 0 36 36" fill="none" stroke="currentColor" stroke-linejoin="miter">
      <path class="friends-empty__z" d="M1 28h6l-6 7h6" stroke-width="1.8" />
      <path class="friends-empty__z" d="M12 14h8l-8 9h8" stroke-width="2" />
      <path class="friends-empty__z" d="M25 -3h10L25 8h10" stroke-width="2.2" />
    </svg>
  </div>
  <p class="friends-empty__text">{message}</p>
</div>

<style>
  .friends-empty {
    flex: 1;
    min-height: 0;
    padding: 24px 16px 48px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 14px;
    text-align: center;
    animation: friends-empty-in 0.18s ease-out;
  }

  .friends-empty__dragon {
    position: relative;
    width: 72px;
    height: 72px;
    user-select: none;
  }

  .friends-empty__face {
    position: relative;
    width: 100%;
    height: 100%;
    opacity: 0.45;
  }

  .friends-empty__image,
  .friends-empty__eyelids {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    display: block;
  }

  .friends-empty__eyelids {
    fill: #fefefe;
  }

  .friends-empty__sleep {
    position: absolute;
    top: -28px;
    left: 64px;
    width: 36px;
    height: 36px;
    overflow: visible;
    color: var(--subtle-color);
  }

  .friends-empty__z {
    animation: friends-empty-sleep 3.6s ease-in-out infinite backwards;
  }

  .friends-empty__z:nth-child(2) {
    animation-delay: 0.5s;
  }

  .friends-empty__z:nth-child(3) {
    animation-delay: 1s;
  }

  .friends-empty__text {
    margin: 0;
    max-width: 300px;
    font-size: var(--body-font-size);
    color: var(--subtle-color);
    line-height: 1.5;
  }

  @keyframes friends-empty-in {
    from {
      opacity: 0;
      transform: translateY(6px);
    }
  }

  @keyframes friends-empty-sleep {
    0% {
      opacity: 0;
      transform: translate(-2px, 4px);
    }
    25%,
    60% {
      opacity: 1;
    }
    90%,
    100% {
      opacity: 0;
      transform: translate(2px, -4px);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .friends-empty,
    .friends-empty__z {
      animation: none;
    }
  }
</style>
