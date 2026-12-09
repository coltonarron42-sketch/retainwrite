// SOP: coaching only, never generate submission text

/** Reject nav shells, CSS cookie walls, and reference-only scrape junk before caching. */
export function isLowQualitySourceText(text: string): boolean {
  const body = text.replace(/\s+/g, " ").trim();
  if (body.length < 280) return true;
  if (/cookies-required|We use cookies|javascript is disabled|enable javascript/i.test(body)) return true;
  const braceCount = (body.match(/[{}]/g) ?? []).length;
  if (braceCount >= 12 && braceCount / body.length > 0.008) return true;
  if (/min-height:\s*100%|position:\s*fixed|z-index:\s*\d{3,}/i.test(body) && braceCount >= 6) return true;
  if (/Skip to (main|content)|User menu|Search form|breadcrumb/i.test(body) && !/\b(abstract|introduction|methods|results|discussion)\b/i.test(body)) {
    const hasScholarlyProse = /\b(the|and|that|which|patients|study|research|placebo|depression)\b/i.test(body.slice(0, 1200));
    if (!hasScholarlyProse) return true;
  }
  return false;
}