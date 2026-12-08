// SOP: coaching only, never generate submission text

export function normalizeExampleMatchText(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\u2026/g, " ")
    .replace(/[''‚‛`]/g, "'")
    .replace(/[""„‟]/g, '"')
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function wordCount(normalized: string): number {
  return normalized.split(/\s+/).filter(Boolean).length;
}

/** Block pasting (or submitting) text that matches a shown coaching example. */
export function textMatchesCoachingExample(draft: string, examples: string[]): boolean {
  const normalized = normalizeExampleMatchText(draft);
  if (!normalized) return false;
  return examples.some((example) => {
    const sample = normalizeExampleMatchText(example);
    if (!sample) return false;
    if (normalized === sample) return true;
    if (normalized.includes(sample)) return true;
    if (wordCount(normalized) >= 5 && sample.includes(normalized)) return true;
    return false;
  });
}