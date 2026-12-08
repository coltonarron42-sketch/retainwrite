// SOP: coaching only, never generate submission text

const HINT_FIELD_NAMES = new Set([
  "exampleSentence",
  "example",
  "hint",
  "text",
  "improvementExample",
  "conceptExample",
  "transitionHint",
  "suggestion",
  "leadIn",
]);

function looksLikeCoachingExample(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length < 12) return false;
  const words = trimmed.split(/\s+/).filter(Boolean);
  return words.length >= 5 || /[.!?…]$/.test(trimmed);
}

export function coachingExampleStringsFromValue(value: unknown, out: Set<string>, depth = 0): void {
  if (depth > 5) return;
  if (typeof value === "string") {
    if (looksLikeCoachingExample(value)) out.add(value.trim());
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) coachingExampleStringsFromValue(item, out, depth + 1);
    return;
  }
  if (!value || typeof value !== "object") return;
  const record = value as Record<string, unknown>;
  for (const [key, child] of Object.entries(record)) {
    if (HINT_FIELD_NAMES.has(key) || key === "improvementHint") {
      coachingExampleStringsFromValue(child, out, depth + 1);
    }
  }
}

export function coachingExampleStringsFromSection(section: unknown): string[] {
  const out = new Set<string>();
  if (!section || typeof section !== "object") return [];
  const record = section as Record<string, unknown>;
  coachingExampleStringsFromValue(record.improvementHint, out);
  for (const key of ["improvementExample", "hint", "example", "text"] as const) {
    coachingExampleStringsFromValue(record[key], out);
  }
  return [...out];
}