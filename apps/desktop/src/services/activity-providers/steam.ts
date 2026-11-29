import type { ActivityProvider, UserActivity } from "./types";

export interface SteamLinkStatus {
  linked: boolean;
  steamId?: string;
  profilePublic: boolean;
}

export class SteamProvider implements ActivityProvider {
  readonly id = "steam" as const;
  readonly label = "Steam";

  #running = false;
  #linkStatus: SteamLinkStatus = { linked: false, profilePublic: true };

  get linkStatus(): SteamLinkStatus {
    return this.#linkStatus;
  }

  start(): void {
    this.#running = true;
  }

  stop(): void {
    this.#running = false;
  }

  async getCurrentActivity(): Promise<UserActivity | null> {
    if (!this.#running || !this.#linkStatus.linked || !this.#linkStatus.profilePublic) {
      return null;
    }

    return null;
  }
}
