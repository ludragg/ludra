export function audioDuration(source: string): Promise<number> {
  return new Promise((resolve) => {
    const probe = new Audio();
    const finish = (duration: number) => {
      probe.onloadedmetadata = probe.ondurationchange = probe.onerror = null;
      probe.removeAttribute("src");
      probe.load();
      resolve(duration);
    };
    const read = () => {
      if (Number.isFinite(probe.duration) && probe.duration > 0) {
        finish(probe.duration);
      }
    };
    probe.preload = "metadata";
    probe.onloadedmetadata = () => {
      if (Number.isFinite(probe.duration)) {
        read();
      } else {
        probe.currentTime = Number.MAX_SAFE_INTEGER;
      }
    };
    probe.ondurationchange = read;
    probe.onerror = () => finish(0);
    probe.src = source;
  });
}
