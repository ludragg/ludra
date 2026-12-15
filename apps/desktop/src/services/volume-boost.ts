const boostSlope = 3;
const ceilingDb = -3;

export function volumeGain(percent: number): number {
  const level = percent / 100;
  return level <= 1 ? level : 1 + (level - 1) * boostSlope;
}

export function createLimiter(context: AudioContext): DynamicsCompressorNode {
  const limiter = new DynamicsCompressorNode(context, {
    threshold: ceilingDb,
    knee: 0,
    ratio: 20,
    attack: 0.003,
    release: 0.25,
  });
  limiter.connect(context.destination);
  return limiter;
}
