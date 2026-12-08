// SOP: coaching only, never generate submission text

export type ModeledSectionRow = {
  sectionKey: string;
  scorePercent: number;
  note: string;
  improvementExample?: string;
};

export function lookupModeledSectionRow(
  sectionKey: string,
  index: number,
  rows: ModeledSectionRow[],
  byKey: Map<string, ModeledSectionRow>,
): { row: ModeledSectionRow | undefined; matchedBy: "key" | "index" | "none" } {
  const keyed = byKey.get(sectionKey);
  if (keyed) return { row: keyed, matchedBy: "key" };
  const atIndex = rows[index];
  if (atIndex) return { row: atIndex, matchedBy: "index" };
  return { row: undefined, matchedBy: "none" };
}