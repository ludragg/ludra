import { pixelArea, type Area, type Size } from "@/helpers/crop";
import {
  animationType,
  fitsAnimation,
  maxUploadBytes,
  profileImageTypes,
  toAvatar,
  toBanner,
  toPreview,
} from "@/helpers/image";
import { t } from "@/i18n";

export class ImageError extends Error {}

export type ImageKind = "photo" | "banner";
export type ImageSource = { file: File; animated: boolean; size: Size; preview: string };
export type ProfileUpload =
  { animated: false; data: Uint8Array } | { animated: true; data: Uint8Array; still: Uint8Array; crop: Area };

export async function openProfileImage(file: File): Promise<ImageSource> {
  if (!profileImageTypes.includes(file.type)) {
    throw new ImageError(t("profile.imageType"));
  }
  if (file.size > maxUploadBytes) {
    throw new ImageError(t("profile.imageSize", { size: `${maxUploadBytes / 1024 / 1024} MB` }));
  }
  const animated = file.type === animationType;
  const bitmap = await createImageBitmap(file);
  try {
    const size = { width: bitmap.width, height: bitmap.height };
    if (animated && !fitsAnimation(size)) {
      throw new ImageError(t("profile.imageDimensions"));
    }
    const preview = URL.createObjectURL(animated ? file : await toPreview(file, bitmap));
    return { file, animated, size, preview };
  } finally {
    bitmap.close();
  }
}

export async function cropProfileImage(source: ImageSource, kind: ImageKind, area: Area): Promise<ProfileUpload> {
  const { file, animated, size } = source;
  const crop = pixelArea(size, area);
  if (!animated) {
    return { animated, data: await (kind === "photo" ? toAvatar(file, crop) : toBanner(file, crop)) };
  }
  return {
    animated,
    data: new Uint8Array(await file.arrayBuffer()),
    still: kind === "photo" ? await toAvatar(file, crop) : new Uint8Array(),
    crop,
  };
}
