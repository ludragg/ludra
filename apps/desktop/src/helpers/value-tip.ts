import type { Attachment } from "svelte/attachments";

const thumb = 12;
const gap = 18;

export function valueTip(scale = 1): Attachment<HTMLInputElement> {
  return (input) => {
    let bubble: HTMLDivElement | null = null;
    let frame = 0;
    let hovering = false;
    let dragging = false;

    function layer(): Element {
      return document.fullscreenElement ?? document.body;
    }

    function place() {
      cancelAnimationFrame(frame);
      if (!bubble) {
        return;
      }
      if (bubble.parentElement !== layer()) {
        layer().append(bubble);
      }
      const rect = input.getBoundingClientRect();
      const min = Number(input.min) || 0;
      const max = Number(input.max) || 100;
      const value = Number(input.value);
      const share = max > min ? (value - min) / (max - min) : 0;
      bubble.textContent = `${Math.round(value * scale)}%`;
      bubble.style.left = `${rect.left + thumb / 2 + share * Math.max(rect.width - thumb, 0)}px`;
      bubble.style.top = `${rect.top + rect.height / 2 - gap}px`;
      bubble.style.opacity = rect.width < thumb * 3 ? "0" : "";
      if (hovering || dragging) {
        frame = requestAnimationFrame(place);
      }
    }

    function show() {
      if (bubble) {
        return;
      }
      bubble = document.createElement("div");
      bubble.className = "value-tip";
      bubble.setAttribute("aria-hidden", "true");
      layer().append(bubble);
      place();
    }

    function hide() {
      cancelAnimationFrame(frame);
      bubble?.remove();
      bubble = null;
    }

    function update() {
      const wanted = !input.disabled && (hovering || dragging || input.matches(":focus-visible"));
      if (wanted) {
        show();
        place();
      } else {
        hide();
      }
    }

    function enter() {
      hovering = true;
      update();
    }

    function leave() {
      hovering = false;
      update();
    }

    function press() {
      dragging = true;
      update();
      window.addEventListener("pointerup", release, { once: true });
      window.addEventListener("pointercancel", release, { once: true });
    }

    function release() {
      dragging = false;
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", release);
      update();
    }

    input.addEventListener("pointerenter", enter);
    input.addEventListener("pointerleave", leave);
    input.addEventListener("pointerdown", press);
    input.addEventListener("focus", update);
    input.addEventListener("blur", update);
    input.addEventListener("keyup", update);
    input.addEventListener("input", update);

    return () => {
      input.removeEventListener("input", update);
      input.removeEventListener("pointerenter", enter);
      input.removeEventListener("pointerleave", leave);
      input.removeEventListener("pointerdown", press);
      input.removeEventListener("focus", update);
      input.removeEventListener("blur", update);
      input.removeEventListener("keyup", update);
      release();
      hide();
    };
  };
}
