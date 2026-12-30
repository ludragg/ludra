import type { Attachment } from "svelte/attachments";

const ellipsisWidth = 12;
const smallestPill = 36;

export function fitMention(_text: string): Attachment<HTMLElement> {
  return (node) => {
    const line = node.parentElement;
    if (!line) {
      return;
    }
    const reset = () => {
      if (node.dataset.fit === "cut") {
        line.style.textOverflow = "";
      }
      delete node.dataset.fit;
      node.style.maxWidth = "";
    };
    const measure = () => {
      reset();
      const pill = node.getBoundingClientRect();
      const end = line.getBoundingClientRect().right;
      if (line.scrollWidth <= line.clientWidth || pill.right <= end - ellipsisWidth) {
        return;
      }
      const room = Math.floor(Math.min(end - pill.left, pill.width - 1));
      if (room < smallestPill) {
        node.dataset.fit = "none";
        return;
      }
      node.dataset.fit = "cut";
      node.style.maxWidth = `${room}px`;
      line.style.textOverflow = "clip";
    };
    const observer = new ResizeObserver(measure);
    observer.observe(line);
    return () => {
      observer.disconnect();
      reset();
    };
  };
}
