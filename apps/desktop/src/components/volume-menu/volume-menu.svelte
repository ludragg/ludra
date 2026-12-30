<script lang="ts">
  import Slider from "@/components/slider/slider.svelte";
  import { t } from "@/i18n";

  let {
    id,
    label,
    value,
    latency,
    x,
    y,
    onchange,
    onprofile,
    onclose,
  }: {
    id: string;
    label: string;
    value: number;
    latency?: number | null;
    x: number;
    y: number;
    onchange: (percent: number) => void;
    onprofile?: () => void;
    onclose: () => void;
  } = $props();

  let menu = $state<HTMLElement>();

  const width = 240;
  const left = $derived(Math.min(x, window.innerWidth - width - 8));
  const height = $derived((latency === undefined ? 96 : 128) + (onprofile ? 40 : 0));
  const top = $derived(Math.min(y, window.innerHeight - height));

  function onpointerdown(event: PointerEvent) {
    if (!menu?.contains(event.target as Node)) {
      onclose();
    }
  }

  function onkeydown(event: KeyboardEvent) {
    if (event.key === "Escape") {
      event.preventDefault();
      onclose();
    }
  }
</script>

<svelte:window {onpointerdown} {onkeydown} />

<div
  class="volume-menu"
  role="dialog"
  aria-label={label}
  style:left="{left}px"
  style:top="{top}px"
  style:width="{width}px"
  bind:this={menu}
>
  {#if latency !== undefined}
    <div class="volume-menu__latency">
      <span>{t("call.latency")}</span>
      <span class="volume-menu__ping">{latency === null ? "-" : `${latency} ms`}</span>
    </div>
  {/if}
  <Slider {id} {label} {value} {onchange} />
  {#if onprofile}
    <button class="volume-menu__profile" onclick={onprofile}>{t("profile.view")}</button>
  {/if}
</div>

<style>
  .volume-menu__profile {
    width: 100%;
    height: 32px;
    margin-top: 10px;
    border: 1px solid var(--border-color);
    border-radius: 6px;
    background: transparent;
    color: var(--muted-color);
    font-size: var(--hint-font-size);
    font-weight: 600;
    transition: background ease 0.1s;
  }

  .volume-menu__profile:hover {
    background: var(--active-color);
  }

  .volume-menu__latency {
    margin-bottom: 10px;
    display: flex;
    justify-content: space-between;
    font-size: var(--small-font-size);
    color: var(--subtle-color);
  }

  .volume-menu__ping {
    font-variant-numeric: tabular-nums;
    color: var(--muted-color);
  }

  .volume-menu {
    position: fixed;
    z-index: 20;
    padding: 12px 14px;
    border-radius: 8px;
    background: var(--background-color);
    border: 1px solid var(--border-color);
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.5);
  }
</style>
