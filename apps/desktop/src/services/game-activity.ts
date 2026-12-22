import { invoke, isTauri } from "@tauri-apps/api/core";
import { decodeBase64 } from "@/helpers/activity-icon";

const pollIntervalMs = 5000;

type DetectedActivity = {
  name: string;
  icon?: string | null;
};

class GameActivityService {
  #timer: number | undefined;
  #running = false;
  #current = "";
  #currentIcon = "";
  #missed = 0;
  #publish: ((name: string, icon: Uint8Array) => Promise<void>) | null = null;

  start(publish: (name: string, icon: Uint8Array) => Promise<void>) {
    if (!isTauri()) {
      return;
    }
    this.#publish = publish;
    if (this.#running) {
      return;
    }
    this.#running = true;
    this.#missed = 0;
    void this.#poll();
    this.#timer = window.setInterval(() => void this.#poll(), pollIntervalMs);
  }

  stop(clear = true) {
    if (this.#timer !== undefined) {
      window.clearInterval(this.#timer);
      this.#timer = undefined;
    }
    const publish = this.#publish;
    this.#running = false;
    this.#missed = 0;
    if (clear && this.#current && publish) {
      this.#current = "";
      this.#currentIcon = "";
      void publish("", new Uint8Array()).catch(() => undefined);
    } else {
      this.#current = "";
      this.#currentIcon = "";
    }
    this.#publish = null;
  }

  async #poll() {
    if (!this.#running || !this.#publish) {
      return;
    }
    const detected = await invoke<DetectedActivity | null>("detect_game_activity").catch(() => null);
    if (!this.#running || !this.#publish) {
      return;
    }
    const next = detected?.name?.trim() ?? "";
    const nextIcon = next ? (detected?.icon ?? "") : "";
    if (!next && this.#current && this.#missed === 0) {
      this.#missed = 1;
      return;
    }
    this.#missed = 0;
    if (next === this.#current && nextIcon === this.#currentIcon) {
      return;
    }
    try {
      await this.#publish(next, decodeBase64(nextIcon));
      this.#current = next;
      this.#currentIcon = nextIcon;
    } catch {
      return;
    }
  }

  republish() {
    if (!this.#running) {
      return;
    }
    this.#current = "";
    this.#currentIcon = "";
    void this.#poll();
  }
}

export const gameActivity = new GameActivityService();
