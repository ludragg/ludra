<script lang="ts">
  import { sliderDrag } from "@/helpers/slider-drag";
  import { valueTip } from "@/helpers/value-tip";
  let {
    value,
    max = 200,
    label,
    toggleLabel,
    onchange,
    ontoggle,
  }: {
    value: number;
    max?: number;
    label: string;
    toggleLabel: string;
    onchange: (value: number) => void;
    ontoggle: () => void;
  } = $props();
</script>

<div class="player-volume">
  <input
    class="player-volume__range"
    type="range"
    min="0"
    {max}
    step="1"
    {value}
    style:--fill="{(value / max) * 100}%"
    aria-label={label}
    {@attach valueTip()}
    {@attach sliderDrag()}
    oninput={(event) => onchange(Number(event.currentTarget.value))}
  />
  <button type="button" class="player-volume__button" aria-label={toggleLabel} onclick={ontoggle}>
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M11 5L6 9H2v6h4l5 4z" />
      {#if value === 0}
        <path d="M22 9l-6 6M16 9l6 6" />
      {:else}
        <path d="M15.5 8.5a5 5 0 0 1 0 7" />
      {/if}
    </svg>
  </button>
</div>

<style>
  .player-volume {
    display: flex;
    align-items: center;
    flex: none;
  }

  .player-volume__button {
    width: 32px;
    height: 32px;
    flex: none;
    padding: 0;
    display: grid;
    place-items: center;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--muted-color);
  }

  .player-volume__button:hover {
    background: rgba(255, 255, 255, 0.12);
  }

  .player-volume__button svg {
    width: 18px;
  }

  .player-volume__range {
    width: 0;
    height: 32px;
    margin: 0;
    appearance: none;
    background: transparent;
    opacity: 0;
    cursor: pointer;
    transition:
      width ease 0.15s,
      opacity ease 0.15s;
  }

  .player-volume__range::-webkit-slider-runnable-track {
    height: 4px;
    border-radius: 2px;
    background: linear-gradient(90deg, var(--brand-color) var(--fill), rgba(255, 255, 255, 0.25) var(--fill));
  }

  .player-volume__range::-webkit-slider-thumb {
    width: 12px;
    height: 12px;
    margin-top: -4px;
    appearance: none;
    border-radius: 50%;
    background: var(--muted-color);
  }

  .player-volume:hover .player-volume__range,
  .player-volume__range:focus-visible,
  .player-volume__range:global([data-dragging]) {
    width: 64px;
    margin-right: 4px;
    opacity: 1;
  }

  @container (max-width: 420px) {
    .player-volume .player-volume__range {
      display: none;
    }
  }
</style>
