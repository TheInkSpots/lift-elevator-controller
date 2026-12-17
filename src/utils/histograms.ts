import { SeededRNG } from '../engine/prng';

export interface HistogramBin {
  label: string;
  minVal: number;
  maxVal: number;
  count: number;
  isPlayerBin: boolean;
}

export interface HistogramData {
  title: string;
  unit: string;
  playerValue: number;
  percentileBetterThan: number; // e.g., 78 means better than 78% of global solutions (lower is better!)
  bins: HistogramBin[];
}

/**
 * Generates deterministic, realistic Zachtronics-style Pareto distribution histograms
 * (bimodal/skewed log-normal curves representing global players) for a given metric range.
 */
export function buildParetoHistogram(opts: {
  title: string;
  unit: string;
  range: [number, number];
  playerValue: number;
  seed: number;
  decimals?: number;
}): HistogramData {
  const { title, unit, range, playerValue, seed, decimals = 1 } = opts;
  const binCount = 14;

  const minBound = Math.min(range[0] * 0.72, playerValue * 0.85);
  const maxBound = Math.max(range[1] * 1.18, playerValue * 1.12);
  const span = Math.max(0.01, maxBound - minBound);
  const step = span / binCount;

  // Synthetic global sample of 600 solutions (skewed bell + Pareto tail)
  const rng = new SeededRNG(seed);
  const mean = (range[0] + range[1]) * 0.48;
  const std = (range[1] - range[0]) * 0.24;
  const samples: number[] = [];

  for (let i = 0; i < 600; i++) {
    // 70% primary cluster, 30% slightly slower/higher cluster (classic Zachtronics bimodal hump)
    const offset = rng.next() < 0.72 ? 0 : std * 1.15;
    const v = Math.max(minBound, Math.min(maxBound - 1e-4, rng.gaussian(mean + offset, std * 0.85)));
    samples.push(v);
  }

  let worseCount = 0;
  for (const s of samples) {
    if (s >= playerValue) worseCount++;
  }
  const percentileBetterThan = Math.round((worseCount / samples.length) * 100);

  const bins: HistogramBin[] = Array.from({ length: binCount }, (_, i) => {
    const bMin = minBound + i * step;
    const bMax = bMin + step;
    return {
      label: bMin.toFixed(decimals),
      minVal: bMin,
      maxVal: bMax,
      count: 0,
      isPlayerBin: false,
    };
  });

  for (const s of samples) {
    const idx = Math.max(0, Math.min(binCount - 1, Math.floor((s - minBound) / step)));
    bins[idx].count++;
  }

  const playerIdx = Math.max(
    0,
    Math.min(binCount - 1, Math.floor((playerValue - minBound) / step))
  );
  bins[playerIdx].isPlayerBin = true;

  return {
    title,
    unit,
    playerValue,
    percentileBetterThan,
    bins,
  };
}
