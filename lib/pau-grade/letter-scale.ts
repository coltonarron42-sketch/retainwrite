export type LetterGradeBand = {
  letter: string;
  minPercent: number;
  maxPercent: number;
};

const BAND_LINE =
  /\b([A-F][+-]?)\s*[:=]?\s*(\d{1,3})\s*(?:%|percent)?\s*(?:-|to|–|—)\s*(\d{1,3})\s*%?/gi;

const SINGLE_CUTOFF =
  /\b([A-F][+-]?)\s*[:=]?\s*(?:≥|>=|at or above|above)\s*(\d{1,3})\s*%?/gi;

/** Pull letter bands from assignment text; null when no scale is stated. */
export function parseLetterGradeScale(textBlocks: string[]): LetterGradeBand[] | null {
  const joined = textBlocks.filter(Boolean).join("\n");
  if (!joined.trim()) return null;
  const bands: LetterGradeBand[] = [];
  let match: RegExpExecArray | null;
  BAND_LINE.lastIndex = 0;
  while ((match = BAND_LINE.exec(joined))) {
    const letter = match[1]!.trim();
    const min = Number(match[2]);
    const max = Number(match[3]);
    if (Number.isFinite(min) && Number.isFinite(max) && max >= min) {
      bands.push({ letter, minPercent: min, maxPercent: max });
    }
  }
  if (bands.length >= 2) {
    return bands.sort((a, b) => b.minPercent - a.minPercent);
  }
  const cutoff: LetterGradeBand[] = [];
  SINGLE_CUTOFF.lastIndex = 0;
  while ((match = SINGLE_CUTOFF.exec(joined))) {
    const letter = match[1]!.trim();
    const min = Number(match[2]);
    if (Number.isFinite(min)) {
      cutoff.push({ letter, minPercent: min, maxPercent: 100 });
    }
  }
  return cutoff.length >= 2 ? cutoff.sort((a, b) => b.minPercent - a.minPercent) : null;
}

export function letterGradeForPercent(percent: number, bands: LetterGradeBand[] | null): string | null {
  if (!bands?.length) return null;
  const p = Math.max(0, Math.min(100, Math.round(percent)));
  for (const band of bands) {
    if (p >= band.minPercent && p <= band.maxPercent) return band.letter;
  }
  const lowest = bands[bands.length - 1];
  if (lowest && p < lowest.minPercent) return lowest.letter;
  return bands[0]?.letter ?? null;
}

export function letterScaleSourceTexts(requirements: {
  formattingRules?: { value: string[] | null };
  otherInstructions?: { value: string | null };
  rubricCriteria?: { value: { notes?: string | null }[] | null };
} | null): string[] {
  if (!requirements) return [];
  const out: string[] = [];
  const rules = requirements.formattingRules?.value ?? [];
  out.push(...rules);
  const other = requirements.otherInstructions?.value?.trim();
  if (other) out.push(other);
  for (const row of requirements.rubricCriteria?.value ?? []) {
    if (row.notes?.trim()) out.push(row.notes);
  }
  return out;
}