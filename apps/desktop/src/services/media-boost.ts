import { loudness } from "@/helpers/loudness";
import { acquireOutput, releaseOutput } from "@/services/audio-output";
import { createLimiter, volumeGain } from "@/services/volume-boost";

type Route = { source: MediaElementAudioSourceNode; gain: GainNode; limiter: DynamicsCompressorNode };

const routes = new WeakMap<HTMLMediaElement, Route>();

function route(element: HTMLMediaElement): Route {
  const known = routes.get(element);
  if (known) {
    return known;
  }
  const context = acquireOutput();
  const source = context.createMediaElementSource(element);
  const gain = new GainNode(context);
  const limiter = createLimiter(context);
  source.connect(gain).connect(limiter);
  const created = { source, gain, limiter };
  routes.set(element, created);
  return created;
}

export function setMediaLevel(element: HTMLMediaElement, percent: number) {
  element.volume = loudness(Math.min(percent, 100) / 100);
  const boost = percent > 100 ? volumeGain(percent) : 1;
  if (boost > 1 || routes.has(element)) {
    route(element).gain.gain.value = boost;
  }
}

export function releaseMedia(element: HTMLMediaElement) {
  const known = routes.get(element);
  if (!known) {
    return;
  }
  known.source.disconnect();
  known.gain.disconnect();
  known.limiter.disconnect();
  routes.delete(element);
  releaseOutput();
}
