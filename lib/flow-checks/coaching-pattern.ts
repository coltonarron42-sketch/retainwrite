// SOP: coaching only, never generate submission text

const PATTERNS: Record<string, string> = {
  thesis_support: "Because ___, this shows ___ in your own words.",
  repeated_idea: "Instead of repeating ___, add ___ or merge the ideas.",
  logic_fit: "First ___, then however ___ — in your own words.",
  choppy_order: "Expand with ___ so the line connects to the one before.",
  transition: "After ___, this section can open with ___ …",
};

export function partialCoachingPattern(type: string, raw?: string | null): string | null {
  const pattern = PATTERNS[type];
  if (pattern) return pattern;
  if (!raw?.trim()) return null;
  if (/\b___\b/.test(raw)) return raw.trim();
  return null;
}