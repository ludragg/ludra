const startRate = 384 * 1024;
const minRate = 64 * 1024;
const maxRate = 64 * 1024 * 1024;
const burst = 256 * 1024;
const tickEvery = 500;
const crowdedQueue = 100;
const calmQueue = 50;
const cutFactor = 0.7;
const riseFactor = 1.06;
const cutGap = 1000;
const busyShare = 0.8;

interface Measured {
  stats(): Promise<RTCStatsReport>;
}

interface Link {
  base: number;
  responses: number;
}

function selectedPair(report: RTCStatsReport): RTCIceCandidatePairStats | null {
  let selected: string | undefined;
  report.forEach((entry) => {
    if (entry.type === "transport" && entry.selectedCandidatePairId) {
      selected = entry.selectedCandidatePairId;
    }
  });
  let pair: RTCIceCandidatePairStats | null = null;
  report.forEach((entry) => {
    if (entry.type !== "candidate-pair") {
      return;
    }
    if (selected ? entry.id === selected : entry.nominated && entry.state === "succeeded") {
      pair = entry as RTCIceCandidatePairStats;
    }
  });
  return pair;
}

class UploadPace {
  #rate = startRate;
  #budget = burst;
  #refilled = performance.now();
  #sent = 0;
  #cutAt = 0;
  #timer = 0;
  #ticking = false;
  #links = new Map<Measured, Link>();

  attach(link: Measured) {
    this.#links.set(link, { base: Infinity, responses: 0 });
    if (!this.#timer) {
      this.#timer = window.setInterval(() => void this.#tick(), tickEvery);
    }
  }

  detach(link: Measured) {
    this.#links.delete(link);
    if (this.#links.size === 0) {
      window.clearInterval(this.#timer);
      this.#timer = 0;
      this.#rate = startRate;
      this.#sent = 0;
    }
  }

  async take(bytes: number) {
    const cost = Math.min(bytes, burst);
    for (;;) {
      const now = performance.now();
      this.#budget = Math.min(burst, this.#budget + ((now - this.#refilled) / 1000) * this.#rate);
      this.#refilled = now;
      if (this.#budget >= cost) {
        break;
      }
      const wait = ((cost - this.#budget) / this.#rate) * 1000;
      await new Promise((resolve) => window.setTimeout(resolve, Math.max(1, wait)));
    }
    this.#budget -= cost;
    this.#sent += bytes;
  }

  async #tick() {
    if (this.#ticking) {
      return;
    }
    this.#ticking = true;
    try {
      await this.#measure();
    } finally {
      this.#ticking = false;
    }
  }

  async #measure() {
    const sent = this.#sent;
    this.#sent = 0;
    let queue: number | null = null;
    for (const [link, state] of [...this.#links]) {
      const report = await link.stats().catch(() => null);
      const pair = report && selectedPair(report);
      const responses = pair?.responsesReceived ?? 0;
      if (!pair || pair.currentRoundTripTime === undefined || responses <= state.responses) {
        continue;
      }
      state.responses = responses;
      const rtt = pair.currentRoundTripTime * 1000;
      state.base = Math.min(state.base, rtt);
      queue = Math.max(queue ?? 0, rtt - state.base);
    }
    const now = performance.now();
    if (queue !== null && queue > crowdedQueue) {
      if (now - this.#cutAt >= cutGap) {
        this.#rate = Math.max(minRate, this.#rate * cutFactor);
        this.#cutAt = now;
      }
      return;
    }
    const busy = sent >= this.#rate * (tickEvery / 1000) * busyShare;
    if (busy && (queue === null || queue < calmQueue)) {
      this.#rate = Math.min(maxRate, this.#rate * riseFactor);
    }
  }
}

export const uploadPace = new UploadPace();
