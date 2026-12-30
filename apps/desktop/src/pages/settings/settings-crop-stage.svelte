<script lang="ts">
  import { cropArea, maxZoom, reframe, type Framing } from "@/helpers/crop";
  import type { ImageKind, ImageSource } from "@/helpers/profile-image";
  import { t } from "@/i18n";
  import SettingsCroppedImage from "./settings-cropped-image.svelte";

  let {
    kind,
    source,
    aspect,
    framing = $bindable(),
  }: { kind: ImageKind; source: ImageSource; aspect: number; framing: Framing } = $props();

  const zoomStep = 1.08;
  const keyStep = 8;
  const frameWidths: Record<ImageKind, number> = { photo: 240, banner: 360 };
  const directions: Record<string, [number, number]> = {
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
    ArrowUp: [0, -1],
    ArrowDown: [0, 1],
  };

  let drag = $state<{ pointer: number; clientX: number; clientY: number; x: number; y: number } | null>(null);

  const area = $derived(cropArea(source.size, aspect, framing));
  const frameWidth = $derived(frameWidths[kind]);
  const scale = $derived(frameWidth / area.width);

  function adjust(change: Partial<Framing>) {
    framing = reframe(source.size, aspect, { ...framing, ...change });
  }

  function grab(event: PointerEvent & { currentTarget: HTMLElement }) {
    if (event.button !== 0) {
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    drag = {
      pointer: event.pointerId,
      clientX: event.clientX,
      clientY: event.clientY,
      x: framing.x,
      y: framing.y,
    };
  }

  function move(event: PointerEvent) {
    if (drag?.pointer !== event.pointerId) {
      return;
    }
    adjust({
      x: drag.x - (event.clientX - drag.clientX) / scale,
      y: drag.y - (event.clientY - drag.clientY) / scale,
    });
  }

  function release() {
    drag = null;
  }

  function wheel(event: WheelEvent) {
    event.preventDefault();
    adjust({ zoom: event.deltaY < 0 ? framing.zoom * zoomStep : framing.zoom / zoomStep });
  }

  function press(event: KeyboardEvent) {
    const direction = directions[event.key];
    if (direction) {
      adjust({
        x: framing.x + (direction[0] * keyStep) / scale,
        y: framing.y + (direction[1] * keyStep) / scale,
      });
    } else if (event.key === "+" || event.key === "=") {
      adjust({ zoom: framing.zoom * zoomStep });
    } else if (event.key === "-") {
      adjust({ zoom: framing.zoom / zoomStep });
    } else {
      return;
    }
    event.preventDefault();
  }
</script>

<div class="crop-stage">
  <button
    type="button"
    class="crop-stage__area"
    class:crop-stage__area--dragging={drag}
    aria-label={t("profile.cropArea")}
    onpointerdown={grab}
    onpointermove={move}
    onpointerup={release}
    onpointercancel={release}
    onlostpointercapture={release}
    onwheel={wheel}
    onkeydown={press}
    {@attach (stage) => stage.focus()}
  >
    <span class="crop-stage__frame" style:width="{frameWidth}px" style:height="{frameWidth / aspect}px">
      <SettingsCroppedImage src={source.preview} image={source.size} {area} />
      <span class="crop-stage__hole crop-stage__hole--{kind}" aria-hidden="true"></span>
    </span>
  </button>
  <div class="crop-stage__zoom">
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2.4"
      stroke-linecap="round"
      aria-hidden="true"
    >
      <path d="M5 12h14" />
    </svg>
    <input
      class="crop-stage__slider"
      type="range"
      min="1"
      max={maxZoom}
      step="0.01"
      value={framing.zoom}
      aria-label={t("profile.cropZoom")}
      style:--fill="{((framing.zoom - 1) / (maxZoom - 1)) * 100}%"
      oninput={(event) => adjust({ zoom: Number(event.currentTarget.value) })}
    />
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2.4"
      stroke-linecap="round"
      aria-hidden="true"
    >
      <path d="M12 5v14M5 12h14" />
    </svg>
  </div>
</div>

<style>
  .crop-stage {
    width: 400px;
    flex: none;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .crop-stage__area {
    width: 400px;
    height: 300px;
    padding: 0;
    border: 0;
    display: grid;
    place-items: center;
    overflow: hidden;
    border-radius: 8px;
    background: var(--dark-background-color);
    cursor: grab;
    touch-action: none;
    user-select: none;
  }

  .crop-stage__area--dragging {
    cursor: grabbing;
  }

  .crop-stage__frame {
    position: relative;
    display: block;
  }

  .crop-stage__hole {
    position: absolute;
    inset: 0;
    border: 1px solid rgba(255, 255, 255, 0.7);
    box-shadow: 0 0 0 400px rgba(13, 13, 13, 0.68);
    pointer-events: none;
  }

  .crop-stage__hole--photo {
    border-radius: 113px;
  }

  .crop-stage__hole--banner {
    border-radius: 10px;
  }

  .crop-stage__zoom {
    display: flex;
    align-items: center;
    gap: 10px;
    color: var(--subtle-color);
  }

  .crop-stage__zoom svg {
    width: 14px;
    flex: none;
  }

  .crop-stage__slider {
    height: 6px;
    flex-grow: 1;
    margin: 6px 0;
    appearance: none;
    border-radius: 3px;
    background: linear-gradient(to right, var(--brand-color) var(--fill), var(--border-color) var(--fill));
    cursor: pointer;
  }

  .crop-stage__slider::-webkit-slider-thumb {
    width: 16px;
    height: 16px;
    appearance: none;
    border-radius: 50%;
    background: var(--muted-color);
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.5);
  }
</style>
