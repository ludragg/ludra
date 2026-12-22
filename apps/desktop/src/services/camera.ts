import { t } from "@/i18n";

export const cameraCarrier = new MediaStream();

export function cameraEncoding(track: MediaStreamTrack): RTCRtpEncodingParameters {
  return { maxBitrate: cameraBitrate(track.getSettings().height ?? 0), maxFramerate: 30 };
}

function cameraBitrate(height: number): number {
  if (height > 1440) {
    return 8_000_000;
  }
  if (height > 1080) {
    return 6_000_000;
  }
  return height > 720 ? 4_000_000 : 2_500_000;
}

export function openCamera(): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { width: { ideal: 7680 }, height: { ideal: 4320 }, frameRate: { ideal: 30 } },
  });
}

export function cameraError(cause: unknown): string {
  if (cause instanceof DOMException && cause.name === "NotAllowedError") {
    return t("call.cameraDenied");
  }
  if (cause instanceof DOMException && cause.name === "NotReadableError") {
    return t("call.cameraBusy");
  }
  return t("call.cameraMissing");
}
