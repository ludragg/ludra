import { createSubscriber } from "svelte/reactivity";

let now = Date.now();

const tick = createSubscriber((update) => {
  now = Date.now();
  const timer = window.setInterval(() => {
    now = Date.now();
    update();
  }, 1000);
  return () => window.clearInterval(timer);
});

export class Elapsed {
  format(since: number): string {
    tick();
    const total = Math.max(0, Math.floor((now - since) / 1000));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const seconds = total % 60;
    const pad = (value: number) => String(value).padStart(2, "0");
    return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`;
  }
}
