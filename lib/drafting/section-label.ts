// SOP: coaching only, never generate submission text

const ORDINALS = ["one", "two", "three", "four", "five", "six", "seven", "eight"];

/** Label for advancing to the next plan section (1-based ordinals, never past plan length). */
export function readyForNextSectionLabel(plan: { kind: string }[], currentIndex: number): string | null {
  const nextIndex = currentIndex + 1;
  if (nextIndex >= plan.length) return null;
  const next = plan[nextIndex];
  if (next?.kind === "conclusion") return "Ready for your conclusion?";
  const ordinal = ORDINALS[nextIndex] ?? String(nextIndex + 1);
  return `Ready for section ${ordinal}?`;
}