import { onDeviceChange, route } from "@/services/audio-devices";
import { preferences } from "@/stores/preferences.svelte";

let context: AudioContext | null = null;
let users = 0;
let device: string | null = null;
let unwatch: (() => void) | null = null;

export function acquireOutput(): AudioContext {
  context ??= new AudioContext({ latencyHint: "interactive" });
  users++;
  if (users === 1) {
    unwatch = onDeviceChange(() => void reroute());
    void useOutputDevice(preferences.values.outputDevice);
    context.resume().catch(() => undefined);
  }
  return context;
}

export function releaseOutput() {
  users = Math.max(0, users - 1);
  if (users === 0 && context) {
    unwatch?.();
    unwatch = null;
    context.suspend().catch(() => undefined);
  }
}

export async function useOutputDevice(deviceId: string) {
  if (!context || deviceId === device) {
    return;
  }
  device = deviceId;
  await route(context, deviceId);
}

async function reroute() {
  if (!context) {
    return;
  }
  await route(context, device ?? "", true);
  if (users > 0) {
    context.resume().catch(() => undefined);
  }
}
