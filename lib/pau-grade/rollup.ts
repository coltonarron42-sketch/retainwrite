/** Deterministic mean roll-up of section scores (0–100 integers). */
export function rollupSectionScores(sectionScores: number[]): number {
  if (!sectionScores.length) return 0;
  const sum = sectionScores.reduce((total, score) => total + Math.max(0, Math.min(100, Math.round(score))), 0);
  return Math.round(sum / sectionScores.length);
}