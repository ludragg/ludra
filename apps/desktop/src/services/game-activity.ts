import { invoke, isTauri } from "@tauri-apps/api/core";

const pollIntervalMs = 5000;

class GameActivityService {
  #timer: number | undefined;
  #running = false;
  #current = "";
  #missed = 0;
  #publish: ((name: string) => Promise<void>) | null = null;

  start(publish: (name: string) => Promise<void>) {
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
      void publish("").catch(() => undefined);
    } else {
      this.#current = "";
    }
    this.#publish = null;
  }

  async #poll() {
    if (!this.#running || !this.#publish) {
      return;
    }
    const detected = await invoke<string | null>("detect_game_activity").catch(() => null);
    if (!this.#running || !this.#publish) {
      return;
    }
    const next = detected?.trim() ?? "";
    if (!next && this.#current && this.#missed === 0) {
      this.#missed = 1;
      return;
    }
    this.#missed = 0;
    if (next === this.#current) {
      return;
    }
    this.#current = next;
    await this.#publish(next).catch(() => undefined);
  }
}

export const gameActivity = new GameActivityService();
