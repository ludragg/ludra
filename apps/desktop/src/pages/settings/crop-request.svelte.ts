import type { Area } from "@/helpers/crop";
import type { ImageKind, ImageSource } from "@/helpers/profile-image";

type Request = { kind: ImageKind; source: ImageSource; settle: (area: Area | null) => void };

class CropRequest {
  current = $state.raw<Request | null>(null);

  ask(kind: ImageKind, source: ImageSource): Promise<Area | null> {
    this.finish(null);
    return new Promise((settle) => (this.current = { kind, source, settle }));
  }

  finish(area: Area | null) {
    const request = this.current;
    this.current = null;
    request?.settle(area);
  }
}

export const cropRequest = new CropRequest();
