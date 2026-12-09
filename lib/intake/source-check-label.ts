// SOP: coaching only, never generate submission text

import { coachTitlePresentation } from "@/lib/coaching/citation-coaching";
import {
  isCitationInterstitialTitle,
  scholarlyArticleTitleOrNull,
} from "@/lib/flow-checks/citation-interstitial-title";
import { messageHasSourceCue } from "@/lib/stage1/source-capture";
import { SOURCE_TEXT_URL_PREFIX } from "@/lib/intake/source-text-storage";

/** Readable host + short path (never the student's chat text). */
export function hostPathLabelForUrl(url: string): string {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./i, "");
    const segments = u.pathname.replace(/\/$/, "").split("/").filter(Boolean);
    const tail = segments.slice(-2).join("/");
    return tail ? `${host}/${tail}` : host;
  } catch {
    return url.replace(/\s+/g, " ").trim().slice(0, 120);
  }
}

export function isRejectedIntakeSourceLabel(label: string | null | undefined): boolean {
  const t = label?.replace(/\s+/g, " ").trim() ?? "";
  if (!t) return true;
  if (t.startsWith(SOURCE_TEXT_URL_PREFIX)) return false;
  if (/^untitled source$/i.test(t)) return true;
  if (/^untitled$/i.test(t)) return true;
  if (isCitationInterstitialTitle(t)) return true;
  if (/^i can read these in full:/i.test(t)) return true;
  if (/^i read these sources/i.test(t)) return true;
  if (/these sources:?\.?$/i.test(t)) return true;
  if (/^i (only have|couldn't open|can read)/i.test(t)) return true;
  if (t.endsWith(":") && t.split(/\s+/).length >= 5) return true;
  if (messageHasSourceCue(t) && !/^https?:\/\//i.test(t) && t.length > 24) return true;
  return false;
}

export function pickIntakeSourceCacheTitle(input: {
  url: string;
  pageTitle?: string | null;
  ncbiTitle?: string | null;
}): string {
  const page = scholarlyArticleTitleOrNull(input.pageTitle);
  if (page) return page;
  const ncbi = scholarlyArticleTitleOrNull(input.ncbiTitle);
  if (ncbi) return ncbi;
  return hostPathLabelForUrl(input.url);
}

export function intakeSourceCheckDisplayLabel(entry: { url: string; cacheTitle: string }): string {
  const t = entry.cacheTitle.replace(/\s+/g, " ").trim();
  if (!isRejectedIntakeSourceLabel(t) && t !== entry.url) {
    const scholarly = scholarlyArticleTitleOrNull(t) ?? t;
    const shown = coachTitlePresentation(scholarly);
    return shown.length > 72 ? `${shown.slice(0, 69)}…` : shown;
  }
  return hostPathLabelForUrl(entry.url);
}