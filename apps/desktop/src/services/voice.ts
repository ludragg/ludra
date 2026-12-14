import type { Microphone } from "@/services/microphone";

export const audibleLevel = 0.001;
const speakingLevel = 0.004;
export const speakingHold = 400;

export function selfSpeaking(microphone: Microphone | null, muted: boolean): boolean {
  if (!microphone || muted || !microphone.transmitting) {
    return false;
  }
  return microphone.level() > Math.min(speakingLevel, Math.max(audibleLevel, microphone.threshold));
}
