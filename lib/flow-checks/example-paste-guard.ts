// SOP: coaching only, never generate submission text

export function normalizeExampleMatchText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Block pasting (or submitting) text that matches a shown coaching example. */
export function textMatchesCoachingExample(draft: string, examples: string[]): boolean {
  const normalized = normalizeExampleMatchText(draft);
  if (!normalized) return false;
  return examples.some((example) => {
    const sample = normalizeExampleMatchText(example);
    if (!sample) return false;
    return normalized === sample || normalized.includes(sample) || sample.includes(normalized);
  });
}