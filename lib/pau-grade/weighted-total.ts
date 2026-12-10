/** Weighted mean of criterion scores (weights need not sum to 100). */
export function weightedTotalPercent(
  rows: { scorePercent: number; weight: number }[],
): number {
  if (!rows.length) return 0;
  let weighted = 0;
  let weightSum = 0;
  for (const row of rows) {
    const w = Math.max(0, row.weight);
    if (w <= 0) continue;
    const score = Math.max(0, Math.min(100, Math.round(row.scorePercent)));
    weighted += score * w;
    weightSum += w;
  }
  if (weightSum <= 0) return 0;
  return Math.round(weighted / weightSum);
}

/** Normalize rubric weights; equal split when all missing. */
export function normalizeRubricWeights(weights: (number | undefined)[]): number[] {
  if (!weights.length) return [];
  const raw = weights.map((w) => (w != null && w > 0 ? w : null));
  const explicit = raw.every((w) => w != null);
  if (explicit) {
    return raw.map((w) => w!);
  }
  return weights.map(() => 1);
}