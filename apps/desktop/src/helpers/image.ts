import { centered, cropArea, type Area, type Size } from "@/helpers/crop";

const avatarSize = 256;
const maxAvatarBytes = 48 * 1024;
const bannerWidth = 560;
const bannerHeight = 340;
const maxBannerBytes = 256 * 1024;
const maxAnimationSide = 2048;
const maxPreviewSide = 2048;

export const maxUploadBytes = 5 * 1024 * 1024;
export const avatarTypes = ["image/png", "image/jpeg"];
export const animationType = "image/gif";
export const profileImageTypes = [...avatarTypes, animationType];

export function toAvatar(file: Blob, area?: Area): Promise<Uint8Array> {
  return cover(file, avatarSize, avatarSize, maxAvatarBytes, area);
}

export function toBanner(file: Blob, area?: Area): Promise<Uint8Array> {
  return cover(file, bannerWidth, bannerHeight, maxBannerBytes, area);
}

export function fitsAnimation({ width, height }: Size): boolean {
  return width <= maxAnimationSide && height <= maxAnimationSide;
}

export async function toPreview(file: Blob, bitmap: ImageBitmap): Promise<Blob> {
  const scale = maxPreviewSide / Math.max(bitmap.width, bitmap.height);
  if (scale >= 1) {
    return file;
  }
  const canvas = new OffscreenCanvas(Math.round(bitmap.width * scale), Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d")!;
  context.imageSmoothingQuality = "high";
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas.convertToBlob({ type: "image/webp", quality: 0.92 });
}

async function cover(file: Blob, width: number, height: number, maxBytes: number, area?: Area): Promise<Uint8Array> {
  const bitmap = await createImageBitmap(file);
  const source = area ?? cropArea(bitmap, width / height, centered(bitmap));
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d")!;
  context.imageSmoothingQuality = "high";
  context.drawImage(bitmap, source.x, source.y, source.width, source.height, 0, 0, width, height);
  bitmap.close();

  for (let quality = 0.9; quality >= 0.3; quality -= 0.1) {
    const blob = await canvas.convertToBlob({ type: "image/webp", quality });
    if (blob.size <= maxBytes) {
      return new Uint8Array(await blob.arrayBuffer());
    }
  }
  throw new Error("image too large");
}
