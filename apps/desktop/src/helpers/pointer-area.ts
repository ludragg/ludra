export function followPointerArea(element: Element, wake: () => void, rest: () => void): () => void {
  const area = element.closest("section") ?? element;
  area.addEventListener("pointermove", wake);
  area.addEventListener("pointerdown", wake);
  area.addEventListener("pointerleave", rest);
  return () => {
    area.removeEventListener("pointermove", wake);
    area.removeEventListener("pointerdown", wake);
    area.removeEventListener("pointerleave", rest);
  };
}
