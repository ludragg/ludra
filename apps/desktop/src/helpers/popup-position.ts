const width = 280;
const height = 262;
const gap = 12;
const titleBar = 32;

export function popupPosition(
  anchor: { left: number; right: number; top: number },
  viewport: { width: number; height: number },
) {
  const fitsRight = anchor.right + gap + width <= viewport.width - gap;
  const beside = fitsRight ? anchor.right + gap : anchor.left - gap - width;
  return {
    left: Math.round(Math.max(gap, Math.min(beside, viewport.width - width - gap))),
    top: Math.round(Math.max(titleBar + gap, Math.min(anchor.top, viewport.height - height - gap))),
  };
}
