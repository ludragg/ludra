import { cubicOut } from "svelte/easing";
import { prefersReducedMotion } from "svelte/motion";

export function pop(_node: Element, { card = false }: { card?: boolean } = {}) {
  return {
    duration: prefersReducedMotion.current ? 0 : 120,
    easing: cubicOut,
    css: (t: number) => (card ? `scale: ${0.97 + 0.03 * t}` : `opacity: ${t}`),
  };
}
