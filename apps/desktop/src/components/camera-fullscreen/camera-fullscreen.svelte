<script lang="ts">
  import { t } from "@/i18n";

  const hideAfter = 2500;

  let { stream, name, onclose }: { stream: MediaStream; name: string; onclose: () => void } = $props();

  let box = $state<HTMLElement>();
  let idle = $state(false);
  let entered = false;
  let timer: number | undefined;

  function wake() {
    idle = false;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => (idle = true), hideAfter);
  }

  function enter(element: HTMLElement) {
    wake();
    element.requestFullscreen().then(
      () => (entered = true),
      () => undefined,
    );
    return () => {
      window.clearTimeout(timer);
      if (document.fullscreenElement === element) {
        document.exitFullscreen().catch(() => undefined);
      }
    };
  }

  function play(video: HTMLVideoElement) {
    if (video.srcObject !== stream) {
      video.srcObject = stream;
      video.play().catch(() => undefined);
    }
    return () => {
      video.srcObject = null;
    };
  }

  function close() {
    if (document.fullscreenElement === box) {
      document.exitFullscreen().catch(() => undefined);
    }
    onclose();
  }

  function onfullscreenchange() {
    if (entered && document.fullscreenElement !== box) {
      onclose();
    }
  }

  function onkeydown(event: KeyboardEvent) {
    if (event.key === "Escape") {
      event.preventDefault();
      close();
    }
  }
</script>

<svelte:document {onfullscreenchange} />
<svelte:window {onkeydown} />

<div
  class="camera-fullscreen"
  class:camera-fullscreen--idle={idle}
  role="presentation"
  bind:this={box}
  onpointermove={wake}
  onpointerdown={wake}
  {@attach enter}
>
  <video class="camera-fullscreen__video" autoplay muted playsinline disablepictureinpicture {@attach play}></video>
  <span class="camera-fullscreen__name">{name}</span>
  <button
    type="button"
    class="camera-fullscreen__close"
    aria-label={t("screen.exitFullscreen")}
    data-tooltip={t("screen.exitFullscreen")}
    onclick={close}
  >
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M21 3l-7 7M3 21l7-7M14 4v6h6M10 20v-6H4" />
    </svg>
  </button>
</div>

<style>
  .camera-fullscreen {
    position: fixed;
    inset: 0;
    z-index: 30;
    background: #000000;
  }

  .camera-fullscreen--idle {
    cursor: none;
  }

  .camera-fullscreen__video {
    width: 100%;
    height: 100%;
    display: block;
    object-fit: contain;
    transform: scaleX(-1);
    opacity: 0.999;
    will-change: transform;
  }

  .camera-fullscreen__name,
  .camera-fullscreen__close {
    position: absolute;
    top: 16px;
    transition: opacity ease 0.2s;
    will-change: opacity;
  }

  .camera-fullscreen--idle .camera-fullscreen__name,
  .camera-fullscreen--idle .camera-fullscreen__close:not(:focus-visible) {
    opacity: 0.01;
    pointer-events: none;
  }

  .camera-fullscreen__name {
    left: 16px;
    padding: 4px 10px;
    border-radius: 6px;
    background: rgba(0, 0, 0, 0.6);
    color: var(--body-color);
    font-size: var(--small-font-size);
    font-weight: 600;
  }

  .camera-fullscreen__close {
    right: 16px;
    width: 36px;
    height: 36px;
    padding: 9px;
    display: grid;
    place-items: center;
    border: 0;
    border-radius: 8px;
    background: rgba(0, 0, 0, 0.6);
    color: var(--body-color);
  }

  .camera-fullscreen__close:hover {
    background: rgba(40, 40, 40, 0.85);
  }

  .camera-fullscreen__close svg {
    width: 18px;
    height: 18px;
  }
</style>
