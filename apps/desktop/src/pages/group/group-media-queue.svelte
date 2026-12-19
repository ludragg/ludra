<script lang="ts">
  import LiveMark from "@/components/live-mark/live-mark.svelte";
  import CallIcon from "@/components/call-icon/call-icon.svelte";
  import Marquee from "@/components/marquee/marquee.svelte";
  import { t } from "@/i18n";
  import type { MusicTrack } from "@/protocol/ludra/v1/models_pb";
  import { formatMediaTime, type MediaRoom } from "@/stores/media-room.svelte";
  import { fade } from "svelte/transition";

  let { media, queue }: { media: MediaRoom; queue: MusicTrack[] } = $props();

  const gap = 4;
  const edge = 28;
  const scrollStep = 4;

  type Drag = { itemId: string; from: number; to: number; offset: number; size: number };
  type Grip = {
    scroller: Element;
    rows: { top: number; height: number }[];
    startY: number;
    startScroll: number;
    pointerY: number;
    frame: number;
  };

  let list = $state<HTMLElement>();
  let drag = $state<Drag | null>(null);
  let grip: Grip | null = null;
  let hovered = $state("");
  let confirming = $state(false);
  let clearButton = $state<HTMLButtonElement>();

  function clearAll() {
    if (!confirming) {
      confirming = true;
      return;
    }
    confirming = false;
    void media.clear();
  }

  function forget(event: PointerEvent) {
    if (confirming && !clearButton?.contains(event.target as Node)) {
      confirming = false;
    }
  }

  const order = $derived(queue.map((track) => track.itemId).join());

  $effect(() => {
    void order;
    return () => drop(false);
  });

  function grab(event: PointerEvent, index: number) {
    const pressedButton = (event.target as Element).closest("button");
    const scroller = list?.closest(".group-media-popup__scroll");
    if (event.button !== 0 || queue.length < 2 || pressedButton || !list || !scroller) {
      return;
    }
    event.preventDefault();
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    const rows = [...list.children].map((row) => ({
      top: (row as HTMLElement).offsetTop,
      height: (row as HTMLElement).offsetHeight,
    }));
    drag = { itemId: queue[index].itemId, from: index, to: index, offset: 0, size: rows[index].height + gap };
    grip = {
      scroller,
      rows,
      startY: event.clientY,
      startScroll: scroller.scrollTop,
      pointerY: event.clientY,
      frame: requestAnimationFrame(autoScroll),
    };
  }

  function pull(event: PointerEvent) {
    if (grip) {
      grip.pointerY = event.clientY;
      follow();
    }
  }

  function follow() {
    if (!grip || !drag) {
      return;
    }
    const { rows, scroller } = grip;
    const { from } = drag;
    const row = rows[from];
    const last = rows[rows.length - 1];
    const moved = grip.pointerY - grip.startY + scroller.scrollTop - grip.startScroll;
    const offset = Math.min(Math.max(moved, rows[0].top - row.top), last.top + last.height - row.top - row.height);
    const top = row.top + offset;
    const passedBelow = rows.filter((other, index) => index > from && top + row.height > other.top + other.height / 2);
    const passedAbove = rows.filter((other, index) => index < from && top < other.top + other.height / 2);
    drag.offset = offset;
    drag.to = from + passedBelow.length - passedAbove.length;
  }

  function autoScroll() {
    if (!grip) {
      return;
    }
    const box = grip.scroller.getBoundingClientRect();
    if (grip.pointerY < box.top + edge) {
      grip.scroller.scrollTop -= scrollStep;
    } else if (grip.pointerY > box.bottom - edge) {
      grip.scroller.scrollTop += scrollStep;
    }
    follow();
    grip.frame = requestAnimationFrame(autoScroll);
  }

  function drop(commit: boolean) {
    if (!grip) {
      return;
    }
    cancelAnimationFrame(grip.frame);
    grip = null;
    const done = drag;
    drag = null;
    if (commit && done && done.to !== done.from) {
      void media.move(done.itemId, done.to);
    }
  }

  function shift(index: number) {
    if (!drag) {
      return undefined;
    }
    if (index === drag.from) {
      return `0 ${drag.offset}px`;
    }
    if (index > drag.from && index <= drag.to) {
      return `0 ${-drag.size}px`;
    }
    if (index < drag.from && index >= drag.to) {
      return `0 ${drag.size}px`;
    }
    return undefined;
  }

  function onkeydown(event: KeyboardEvent) {
    if (drag && event.key === "Escape") {
      event.preventDefault();
      drop(false);
    }
  }
</script>

<svelte:window onkeydowncapture={onkeydown} onpointerdowncapture={forget} />

<section class="group-media-queue" aria-label={t(`${media.kind}.queue`)}>
  <div class="group-media-queue__head">
    <span>{t(`${media.kind}.queue`)}</span>
    <button
      type="button"
      class="group-media-queue__clear"
      class:group-media-queue__clear--confirm={confirming}
      bind:this={clearButton}
      onclick={clearAll}
    >
      {#key confirming}
        <span in:fade={{ duration: 150 }}>{confirming ? t("common.sure") : t(`${media.kind}.removeAll`)}</span>
      {/key}
    </button>
  </div>
  <div
    class="group-media-queue__list"
    class:group-media-queue__list--sortable={queue.length > 1}
    class:group-media-queue__list--dragging={!!drag}
    bind:this={list}
  >
    {#each queue as item, index (item.itemId)}
      {@const thumb = media.thumbs[item.videoId] ?? ""}
      <div
        class="group-media-queue__row"
        class:group-media-queue__row--dragged={drag?.from === index}
        style:translate={shift(index)}
        role="presentation"
        onpointerdown={(event) => grab(event, index)}
        onpointermove={pull}
        onpointerenter={() => (hovered = item.itemId)}
        onpointerleave={() => (hovered = "")}
        onpointerup={() => drop(true)}
        onpointercancel={() => drop(false)}
        onlostpointercapture={() => drop(false)}
      >
        <span class="group-media-queue__index">{index + 1}</span>
        <span class="group-media-queue__thumb" class:group-media-queue__thumb--wide={media.kind === "video"}>
          {#if thumb}
            <img src={thumb} alt="" class="group-media-queue__thumb-img" />
          {:else}
            <span class="group-media-queue__thumb-icon">
              <CallIcon name={media.kind} />
            </span>
          {/if}
        </span>
        <div class="group-media-queue__meta">
          <span class="group-media-queue__title"><Marquee text={item.title} active={hovered === item.itemId} /></span>
          {#if item.author}
            <span class="group-media-queue__author">{item.author}</span>
          {/if}
        </div>
        {#if item.live}
          <LiveMark />
        {:else if item.durationSeconds > 0}
          <span class="group-media-queue__dur">{formatMediaTime(item.durationSeconds)}</span>
        {/if}
        <button
          type="button"
          class="group-media-queue__remove"
          aria-label={t(`${media.kind}.remove`)}
          data-tooltip={t(`${media.kind}.remove`)}
          onclick={() => media.remove(item.itemId)}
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
            <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
          </svg>
        </button>
      </div>
    {/each}
  </div>
</section>

<style>
  .group-media-queue {
    display: flex;
    flex-direction: column;
    gap: 8px;
    flex: none;
  }

  .group-media-queue__head {
    font-size: var(--tiny-font-size);
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--subtle-color);
    flex: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .group-media-queue__clear {
    height: 24px;
    padding: 1px 10px 0;
    border: 1px solid rgba(255, 255, 255, 0.14);
    border-radius: 6px;
    background: transparent;
    color: var(--muted-color);
    font-size: var(--tiny-font-size);
    font-weight: 600;
    text-transform: none;
    letter-spacing: 0;
    transition:
      background ease 0.1s,
      color ease 0.15s,
      border-color ease 0.15s;
  }

  .group-media-queue__clear:hover {
    background: var(--active-color);
  }

  .group-media-queue__clear--confirm {
    color: var(--notice-color);
    border-color: color-mix(in srgb, var(--notice-color) 45%, transparent);
  }

  .group-media-queue__list {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .group-media-queue__row {
    width: 100%;
    padding: 6px 8px;
    border-radius: 6px;
    display: flex;
    align-items: center;
    gap: 8px;
    border: 1px solid transparent;
    background: var(--surface-color);
    text-align: left;
    transition: border-color ease 0.1s;
  }

  .group-media-queue__row:hover {
    border-color: var(--hover-color);
  }

  .group-media-queue__list--sortable .group-media-queue__row {
    cursor: grab;
    touch-action: none;
    user-select: none;
  }

  .group-media-queue__list--dragging .group-media-queue__row {
    cursor: grabbing;
    transition: translate ease 0.15s;
  }

  .group-media-queue__list--dragging .group-media-queue__row--dragged {
    position: relative;
    z-index: 1;
    border-color: var(--hover-color);
    background: color-mix(in srgb, var(--muted-color) 8%, var(--background-color));
    transition: none;
  }

  .group-media-queue__index {
    width: 14px;
    text-align: center;
    font-size: var(--tiny-font-size);
    color: var(--subtle-color);
    font-variant-numeric: tabular-nums;
    flex: none;
  }

  .group-media-queue__thumb {
    width: 32px;
    height: 32px;
    border-radius: 4px;
    overflow: hidden;
    flex: none;
    background: var(--dark-background-color);
    display: grid;
    place-items: center;
  }

  .group-media-queue__thumb--wide {
    width: 44px;
    height: 26px;
  }

  .group-media-queue__thumb-img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .group-media-queue__thumb-icon {
    width: 14px;
    height: 14px;
    color: var(--subtle-color);
  }

  .group-media-queue__meta {
    min-width: 0;
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .group-media-queue__title {
    font-size: var(--small-font-size);
    font-weight: 600;
    color: var(--muted-color);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .group-media-queue__author {
    font-size: var(--tiny-font-size);
    color: var(--subtle-color);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .group-media-queue__dur {
    font-size: var(--tiny-font-size);
    color: var(--subtle-color);
    font-variant-numeric: tabular-nums;
    flex: none;
  }

  .group-media-queue__remove {
    width: 24px;
    height: 24px;
    padding: 5px;
    border-radius: 5px;
    border: 0;
    background: transparent;
    color: var(--subtle-color);
    display: grid;
    place-items: center;
    flex: none;
    transition:
      background ease 0.1s,
      color ease 0.1s;
  }

  .group-media-queue__remove svg {
    width: 100%;
    height: 100%;
    display: block;
  }

  .group-media-queue__remove:hover {
    background: var(--active-color);
    color: var(--muted-color);
  }
</style>
