type Sink = string | { type: "none" };
type SinkTarget = { setSinkId?: (sink: Sink) => Promise<void> };

const settleAfter = 500;

async function listing(): Promise<string> {
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices.map(({ kind, deviceId, label }) => `${kind} ${deviceId} ${label}`).join("\n");
}

export function onDeviceChange(listener: () => void): () => void {
  let timer: number | undefined;
  let known = listing();
  const settled = async () => {
    const [before, after] = await Promise.all([known, listing()]);
    known = Promise.resolve(after);
    if (before !== after) {
      listener();
    }
  };
  const changed = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(settled, settleAfter);
  };
  navigator.mediaDevices.addEventListener("devicechange", changed);
  return () => {
    window.clearTimeout(timer);
    navigator.mediaDevices.removeEventListener("devicechange", changed);
  };
}

async function assign(target: object, sink: Sink) {
  await (target as SinkTarget).setSinkId?.(sink);
}

export function silentContext(sampleRate: number): AudioContext {
  const options: AudioContextOptions & { sinkId: Sink } = { sampleRate, sinkId: { type: "none" } };
  return new AudioContext(options);
}

export async function route(target: object, deviceId: string, reopen = false) {
  if (reopen) {
    await assign(target, deviceId ? "" : { type: "none" }).catch(() => undefined);
  }
  await assign(target, deviceId).catch(() => assign(target, "").catch(() => undefined));
}
