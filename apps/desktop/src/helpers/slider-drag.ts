import type { Attachment } from "svelte/attachments";

export function sliderDrag(thumb = 12): Attachment<HTMLInputElement> {
  return (input) => {
    let pointer: number | null = null;

    const follow = (event: PointerEvent) => {
      const rect = input.getBoundingClientRect();
      const span = rect.width - thumb;
      if (span <= 0) {
        return;
      }
      const min = Number(input.min) || 0;
      const max = Number(input.max) || 100;
      const share = Math.min(Math.max((event.clientX - rect.left - thumb / 2) / span, 0), 1);
      const before = input.value;
      input.value = String(min + share * (max - min));
      if (input.value !== before) {
        input.dispatchEvent(new Event("input", { bubbles: true }));
      }
    };

    const release = () => {
      if (pointer === null) {
        return;
      }
      pointer = null;
      delete input.dataset.dragging;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", release);
      input.dispatchEvent(new Event("change", { bubbles: true }));
    };

    const move = (event: PointerEvent) => {
      if (event.pointerId !== pointer) {
        return;
      }
      if (event.buttons & 1) {
        follow(event);
      } else {
        release();
      }
    };

    const press = (event: PointerEvent) => {
      if (event.button !== 0 || input.disabled) {
        return;
      }
      pointer = event.pointerId;
      input.dataset.dragging = "";
      input.setPointerCapture(event.pointerId);
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", release);
      window.addEventListener("pointercancel", release);
      follow(event);
    };

    const replaceNative = (event: MouseEvent) => {
      if (event.button === 0) {
        event.preventDefault();
      }
    };

    input.addEventListener("pointerdown", press);
    input.addEventListener("mousedown", replaceNative);

    return () => {
      input.removeEventListener("pointerdown", press);
      input.removeEventListener("mousedown", replaceNative);
      release();
    };
  };
}
