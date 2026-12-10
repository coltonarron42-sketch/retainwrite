/** Population coefficient of variation: stddev / mean (0 when mean is 0). */
export function sentenceLengthCoefficientOfVariation(lengths: number[]): number {
  if (!lengths.length) return 0;
  const mean = lengths.reduce((a, b) => a + b, 0) / lengths.length;
  if (mean <= 0) return 0;
  const variance = lengths.reduce((sum, n) => sum + (n - mean) ** 2, 0) / lengths.length;
  const stddev = Math.sqrt(variance);
  return stddev / mean;
}

export function describeSentenceLengthVariation(cv: number): string {
  if (cv < 0.2) return "your sentence lengths stay fairly similar";
  if (cv < 0.35) return "your sentence lengths vary a moderate amount";
  return "your sentence lengths vary quite a bit";
}