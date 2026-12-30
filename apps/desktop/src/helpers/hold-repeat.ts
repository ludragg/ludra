import type { Attachment } from "svelte/attachments";

const holdDelay = 400;
const startSpeed = 8;
const topSpeed = 600;
const longestFrame = 0.1;

export function holdRepeat(step: (amount: number) => boolean): Attachment<HTMLElement> {
  return (node) => {
    let timer: number | undefined;
    let frame = 0;

    const stop = () => {
      window.clearTimeout(timer);
      cancelAnimationFrame(frame);
    };

    const run = () => {
      let last = performance.now();
      let held = 0;
      let pending = 0;
      const tick = (now: number) => {
        const elapsed = Math.min(Math.max(now - last, 0) / 1000, longestFrame);
        last = now;
        held += elapsed;
        pending += Math.min(startSpeed * 2 ** held, topSpeed) * elapsed;
        const amount = Math.floor(pending);
        pending -= amount;
        if (amount === 0 || step(amount)) {
          frame = requestAnimationFrame(tick);
        }
      };
      frame = requestAnimationFrame(tick);
    };

    const press = (event: PointerEvent) => {
      if (event.button !== 0) {
        return;
      }
      stop();
      if (step(1)) {
        timer = window.setTimeout(run, holdDelay);
      }
    };

    const click = (event: MouseEvent) => {
      if (event.detail === 0) {
        step(1);
      }
    };

    const keepFocus = (event: MouseEvent) => event.preventDefault();

    node.addEventListener("pointerdown", press);
    node.addEventListener("pointerleave", stop);
    node.addEventListener("click", click);
    node.addEventListener("mousedown", keepFocus);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
    window.addEventListener("blur", stop);

    return () => {
      stop();
      node.removeEventListener("pointerdown", press);
      node.removeEventListener("pointerleave", stop);
      node.removeEventListener("click", click);
      node.removeEventListener("mousedown", keepFocus);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
      window.removeEventListener("blur", stop);
    };
  };
}
