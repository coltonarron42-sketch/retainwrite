// SOP: coaching only, never generate submission text

const MAX_SEARCHES_PER_HOUR = 5;
const WINDOW_MS = 60 * 60 * 1000;

export function citationArticleSearchLogKey(paperId: string): string {
  return `flow_checks:article_search_log:${paperId}`;
}

export function countRecentCitationArticleSearches(
  raw: string | null | undefined,
  now = Date.now(),
): number {
  if (!raw?.trim()) return 0;
  try {
    const stamps = JSON.parse(raw) as unknown;
    if (!Array.isArray(stamps)) return 0;
    const cutoff = now - WINDOW_MS;
    return stamps.filter((t) => typeof t === "number" && t >= cutoff).length;
  } catch {
    return 0;
  }
}

export function appendCitationArticleSearchStamp(raw: string | null | undefined, now = Date.now()): string {
  const cutoff = now - WINDOW_MS;
  let stamps: number[] = [];
  if (raw?.trim()) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        stamps = parsed.filter((t): t is number => typeof t === "number" && t >= cutoff);
      }
    } catch {
      stamps = [];
    }
  }
  stamps.push(now);
  return JSON.stringify(stamps.slice(-MAX_SEARCHES_PER_HOUR * 2));
}

export function citationArticleSearchAllowed(raw: string | null | undefined, now = Date.now()): boolean {
  return countRecentCitationArticleSearches(raw, now) < MAX_SEARCHES_PER_HOUR;
}