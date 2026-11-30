export type Size = { width: number; height: number };
export type Area = Size & { x: number; y: number };
export type Framing = { x: number; y: number; zoom: number };

export const maxZoom = 4;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function centered(image: Size): Framing {
  return { x: image.width / 2, y: image.height / 2, zoom: 1 };
}

export function cropArea(image: Size, aspect: number, framing: Framing): Area {
  const width = Math.min(image.width, image.height * aspect) / clamp(framing.zoom, 1, maxZoom);
  const height = width / aspect;
  return {
    x: clamp(framing.x - width / 2, 0, image.width - width),
    y: clamp(framing.y - height / 2, 0, image.height - height),
    width,
    height,
  };
}

export function reframe(image: Size, aspect: number, framing: Framing): Framing {
  const area = cropArea(image, aspect, framing);
  return { x: area.x + area.width / 2, y: area.y + area.height / 2, zoom: clamp(framing.zoom, 1, maxZoom) };
}

export function pixelArea(image: Size, area: Area): Area {
  const width = clamp(Math.round(area.width), 1, image.width);
  const height = clamp(Math.round(area.height), 1, image.height);
  return {
    x: clamp(Math.round(area.x), 0, image.width - width),
    y: clamp(Math.round(area.y), 0, image.height - height),
    width,
    height,
  };
}
