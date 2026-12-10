function wordBoundaryTruncate(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  const cut = text.slice(0, maxLen - 1).replace(/\s+\S*$/, "").trimEnd();
  return cut ? `${cut}…` : `${text.slice(0, maxLen - 1)}…`;
}

/** Shorten text for parentheticals; never leave an opening quote without a closing one. */
export function truncateCriterionSnippet(text: string, maxLen: number): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (normalized.length <= maxLen) return normalized;

  const firstQuote = normalized.indexOf('"');
  const lastQuote = normalized.lastIndexOf('"');
  if (firstQuote >= 0 && lastQuote > firstQuote) {
    const prefix = normalized.slice(0, firstQuote + 1);
    const inner = normalized.slice(firstQuote + 1, lastQuote);
    const innerMax = Math.max(8, maxLen - prefix.length - 2);
    if (prefix.length + inner.length + 1 <= maxLen) {
      return wordBoundaryTruncate(normalized, maxLen);
    }
    let shortInner = inner.slice(0, innerMax).replace(/\s+\S*$/, "").trimEnd();
    if (!shortInner) shortInner = inner.slice(0, Math.min(inner.length, innerMax));
    return `${prefix}${shortInner}…"`;
  }

  return wordBoundaryTruncate(normalized, maxLen);
}