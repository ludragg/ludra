import { cubicOut } from "svelte/easing";
import type { TransitionConfig } from "svelte/transition";

export function reveal(node: HTMLElement, { duration = 180, easing = cubicOut } = {}): TransitionConfig {
  const height = node.offsetHeight;
  const gap = parseFloat(getComputedStyle(node.parentElement ?? node).rowGap) || 0;
  return {
    duration: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : duration,
    easing,
    css: (progress) =>
      `height: ${progress * height}px; min-height: 0; margin-top: ${(progress - 1) * gap}px; opacity: ${progress}; overflow: hidden`,
  };
}
