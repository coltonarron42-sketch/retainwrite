// SOP: coaching only, never generate submission text

function proseLooksScholarly(body: string): boolean {
  const normalized = body.replace(/\s+/g, " ").trim();
  if (normalized.length >= 2_800) return true;
  const sentenceBreaks = normalized.match(/\.\s+[A-Z("]/g) ?? [];
  if (sentenceBreaks.length >= 3) return true;
  if (/\b(abstract|introduction|methods|results|discussion|conclusion|references)\b/i.test(normalized)) {
    return true;
  }
  if (normalized.length >= 900 && (normalized.match(/\b(the|and|that|which|were|was|their|these|with)\b/gi) ?? []).length >= 12) {
    return true;
  }
  return false;
}

/** OJS article/view landing: site chrome and title, little or no article body. */
export function looksLikeOjsLandingScrape(text: string): boolean {
  const body = text.replace(/\s+/g, " ").trim();
  const navChrome =
    /\b(Register|Login|Current|Archives|Make a Submission|Journal Help)\b/i.test(body) ||
    /Skip to main|User menu/i.test(body);
  const scholarlyBody = proseLooksScholarly(body);
  const shortChromeShell = body.length < 1_800 && navChrome && !scholarlyBody;
  if (navChrome && !scholarlyBody) return true;
  if (shortChromeShell) return true;
  const refBlock = /\bReferences\b/i.test(body) && (body.match(/\bVol\.\s*\d+/gi) ?? []).length >= 2;
  if (refBlock && navChrome && body.length < 9_000 && !scholarlyBody) return true;
  return false;
}

/** Reject nav shells, CSS cookie walls, and reference-only scrape junk before caching. */
export function isLowQualitySourceText(text: string): boolean {
  const body = text.replace(/\s+/g, " ").trim();
  if (body.length < 280) return true;
  if (looksLikeOjsLandingScrape(body)) return true;
  if (/cookies-required|We use cookies|javascript is disabled|enable javascript/i.test(body)) return true;
  const braceCount = (body.match(/[{}]/g) ?? []).length;
  if (braceCount >= 12 && braceCount / body.length > 0.008) return true;
  if (/min-height:\s*100%|position:\s*fixed|z-index:\s*\d{3,}/i.test(body) && braceCount >= 6) return true;
  if (/Skip to (main|content)|User menu|Search form|breadcrumb/i.test(body) && !/\b(abstract|introduction|methods|results|discussion)\b/i.test(body)) {
    const hasScholarlyProse =
      proseLooksScholarly(body) ||
      (body.length >= 900 && (body.match(/\b(the|and|that|which|were|was|their|these|with)\b/gi) ?? []).length >= 10);
    if (!hasScholarlyProse) return true;
  }
  return false;
}