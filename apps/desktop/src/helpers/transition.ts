import { flushSync } from "svelte";

let running = 0;
let updating = false;

export function stageTransition(update: () => void) {
  if (updating || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    update();
    return;
  }
  const root = document.documentElement;
  running++;
  root.classList.add("stage-transition");
  void document
    .startViewTransition(() => {
      updating = true;
      try {
        flushSync(update);
      } finally {
        updating = false;
      }
    })
    .finished.finally(() => {
      running--;
      if (running === 0) {
        root.classList.remove("stage-transition");
      }
    });
}
