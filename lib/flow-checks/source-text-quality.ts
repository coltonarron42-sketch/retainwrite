// SOP: coaching only, never generate submission text

/** OJS article/view landing: site chrome and title, little or no article body. */
export function looksLikeOjsLandingScrape(text: string): boolean {
  const body = text.replace(/\s+/g, " ").trim();
  const navChrome =
    /\b(Register|Login|Current|Archives|Make a Submission|Journal Help)\b/i.test(body) ||
    /Skip to main|User menu/i.test(body);
  const scholarlyBody =
    /\b(Although|However|Therefore|Introduction|Abstract|informed consent|patients|placebo|depression|autonomy)\b/i.test(
      body,
    );
  const titleOnlyShell =
    /Are Placebo-Controlled Studies Ethical/i.test(body) && !/Although the general use of placebos/i.test(body);
  if (navChrome && !scholarlyBody) return true;
  if (titleOnlyShell && navChrome) return true;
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
    const hasScholarlyProse = /\b(the|and|that|which|patients|study|research|placebo|depression)\b/i.test(body.slice(0, 1200));
    if (!hasScholarlyProse) return true;
  }
  return false;
}