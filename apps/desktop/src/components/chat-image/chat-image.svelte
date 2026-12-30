<script lang="ts">
  import { copyMenu } from "@/helpers/image-menu";
  import { whenNearView } from "@/helpers/near-view";
  import type { ImageRef } from "@/protocol/ludra/v1/models_pb";
  import { chat } from "@/stores/chat.svelte";

  let {
    image,
    label,
    maxWidth = 400,
    maxHeight = 320,
    onopen,
  }: { image: ImageRef; label: string; maxWidth?: number; maxHeight?: number; onopen?: () => void } = $props();

  let url = $state("");
  let box = $state<HTMLElement>();
  let near = $state(false);

  const width = $derived(Math.round(image.width * Math.min(1, maxWidth / image.width, maxHeight / image.height)));

  $effect(() => {
    if (box && !near) {
      return whenNearView(box, () => (near = true));
    }
  });

  $effect(() => {
    const id = image.id;
    url = "";
    if (!near) {
      return;
    }
    let alive = true;
    chat.holdImage(id);
    chat
      .image(id)
      .then((value) => {
        if (alive) {
          url = value;
        }
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      chat.releaseImage(id);
    };
  });
</script>

{#if onopen}
  <button
    type="button"
    class="chat-image chat-image--button"
    bind:this={box}
    style:width="min(100%, {width}px)"
    style:aspect-ratio="{image.width} / {image.height}"
    aria-label={label}
    onclick={onopen}
  >
    {#if url}
      <img class="chat-image__img" src={url} alt="" draggable="false" {@attach copyMenu(() => url)} />
    {/if}
  </button>
{:else}
  <span
    class="chat-image"
    bind:this={box}
    style:width="min(100%, {width}px)"
    style:aspect-ratio="{image.width} / {image.height}"
  >
    {#if url}
      <img class="chat-image__img" src={url} alt={label} draggable="false" {@attach copyMenu(() => url)} />
    {/if}
  </span>
{/if}

<style>
  .chat-image {
    padding: 0;
    display: block;
    overflow: hidden;
    border: 0;
    border-radius: 8px;
    background: var(--surface-color);
  }

  .chat-image--button {
    cursor: pointer;
  }

  .chat-image__img {
    width: 100%;
    height: 100%;
    display: block;
    object-fit: cover;
    animation: appear 0.15s ease;
  }

  @keyframes appear {
    from {
      opacity: 0;
    }
  }
</style>
