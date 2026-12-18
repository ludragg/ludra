const curve = 2.5;

function unit(value: number): number {
  return Math.min(Math.max(value, 0), 1);
}

export function loudness(level: number): number {
  return unit(level) ** curve;
}

export function levelOf(amplitude: number): number {
  return unit(amplitude) ** (1 / curve);
}

export function youtubeVolume(percent: number): { volume: number; scale: number } {
  if (percent <= 0) {
    return { volume: 0, scale: 1 };
  }
  const amplitude = loudness(percent / 100) * 100;
  const volume = Math.min(100, Math.max(1, Math.ceil(amplitude)));
  return { volume, scale: Math.min(1, amplitude / volume) };
}
