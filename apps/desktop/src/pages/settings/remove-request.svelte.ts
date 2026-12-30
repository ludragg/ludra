import type { ImageKind } from "@/helpers/profile-image";

type Request = { kind: ImageKind; run: () => Promise<unknown> };

class RemoveRequest {
  current = $state.raw<Request | null>(null);

  ask(kind: ImageKind, run: () => Promise<unknown>) {
    this.current = { kind, run };
  }

  finish() {
    this.current = null;
  }
}

export const removeRequest = new RemoveRequest();
