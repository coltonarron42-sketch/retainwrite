// SOP: coaching only, never generate submission text

import {
  isCitationInterstitialTitle,
  scholarlyArticleTitleOrNull,
} from "@/lib/flow-checks/citation-interstitial-title";
import { SOURCE_TEXT_URL_PREFIX } from "@/lib/intake/source-text-storage";
import {
  genericUploadFilenameStem,
  isJunkPdfDocumentTitle,
} from "@/lib/stage1/generic-source-upload-title";
import { messageHasSourceCue } from "@/lib/stage1/source-capture";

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

/** Host/path labels and raw URLs stay as written (example.com/nope-404-xyz). */
export function isHostOrUrlLabel(label: string | null | undefined, url?: string | null): boolean {
  const t = label?.replace(/\s+/g, " ").trim() ?? "";
  if (!t) return false;
  if (/^https?:\/\//i.test(t)) return true;
  if (url) {
    const host = hostPathLabelForUrl(url);
    if (t === host || t.toLowerCase() === host.toLowerCase()) return true;
  }
  return !/\s/.test(t) && /^[a-z0-9.-]+\.[a-z]{2,}(?:\/\S+)?$/i.test(t);
}

/** Title-case only when every letter is lowercase. Mixed case and host labels stay put. */
export function properCaseIfAllLowercase(title: string): string {
  const base = title.replace(/\s+/g, " ").trim();
  if (!base || base !== base.toLowerCase()) return base;
  if (isHostOrUrlLabel(base)) return base;
  const cap = (word: string) =>
    word
      .split("-")
      .map((part) => (part ? part.charAt(0).toUpperCase() + part.slice(1).toLowerCase() : part))
      .join("-");
  return base
    .split(/\s+/)
    .map((word, index) => {
      if (!word) return word;
      const lower = word.toLowerCase();
      if (index > 0 && lower.length <= 3 && /^(of|in|on|the|and|for|a|an|to)$/.test(lower)) return lower;
      return cap(lower);
    })
    .join(" ");
}

function tidyDisplayPunctuation(title: string): string {
  return title.replace(/\.+$/g, "").trim();
}

function titleMatchesGenericUploadFilename(title: string, fileName: string): boolean {
  const stem = genericUploadFilenameStem(fileName);
  const normalized = genericUploadFilenameStem(title);
  if (normalized && stem && normalized === stem) return true;
  const rawStem = fileName.replace(/\.[^.]+$/i, "").trim();
  return Boolean(rawStem && title.trim() === rawStem);
}

function looksLikeGenericUploadFilenameTitle(title: string, fileName?: string | null): boolean {
  const t = title.replace(/\s+/g, " ").trim();
  if (!t) return false;
  if (fileName && titleMatchesGenericUploadFilename(t, fileName)) return true;
  if (isHostOrUrlLabel(t)) return false;
  if (isRejectedIntakeSourceLabel(t)) return false;
  if (t.includes("_")) return true;
  const literal = genericUploadFilenameStem(t);
  if (
    literal === t &&
    /\d/.test(t) &&
    !/[.!?]/.test(t) &&
    t.split(/\s+/).length <= 4 &&
    !/\b(?:of|the|and|for|with|from|about|studies|research|ethical|ethics)\b/i.test(t)
  ) {
    return true;
  }
  return false;
}

function genericUploadLiteralDisplayTitle(title: string): string {
  return tidyDisplayPunctuation(genericUploadFilenameStem(title));
}

/**
 * Shared display title for the nudge, Saved sources, Flow flags, and the formatting dropdown.
 * Prefers a scholarly source-check title. Keeps a trailing ? or !. Does not add a period.
 */
export function sourceDisplayTitle(input: {
  title?: string | null;
  url?: string | null;
  cacheTitle?: string | null;
  /** When the saved title came from a generic file upload (filename stem). */
  uploadFileName?: string | null;
  uploadDocumentTitle?: string | null;
}): string {
  const title = input.title?.replace(/\s+/g, " ").trim() ?? "";
  const cache = input.cacheTitle?.replace(/\s+/g, " ").trim() ?? "";
  const url = input.url?.trim() || null;
  const uploadFileName = input.uploadFileName?.trim() || null;

  if (
    uploadFileName &&
    title &&
    looksLikeGenericUploadFilenameTitle(title, uploadFileName)
  ) {
    const doc =
      input.uploadDocumentTitle?.replace(/\s+/g, " ").trim() ||
      (cache && !isJunkPdfDocumentTitle(cache) ? cache : "");
    if (doc && !isJunkPdfDocumentTitle(doc)) {
      const scholarly = scholarlyArticleTitleOrNull(doc);
      if (scholarly) return properCaseIfAllLowercase(tidyDisplayPunctuation(scholarly));
      return tidyDisplayPunctuation(doc);
    }
    return genericUploadLiteralDisplayTitle(title || uploadFileName);
  }
  if (title && looksLikeGenericUploadFilenameTitle(title)) {
    return genericUploadLiteralDisplayTitle(title);
  }
  const cacheScholarly =
    cache && !isRejectedIntakeSourceLabel(cache) && !isHostOrUrlLabel(cache, url) && cache !== (url ?? "")
      ? scholarlyArticleTitleOrNull(cache)
      : null;
  const titleScholarly =
    title && !isRejectedIntakeSourceLabel(title) && !isHostOrUrlLabel(title, url)
      ? scholarlyArticleTitleOrNull(title)
      : null;
  const scholarly = cacheScholarly || titleScholarly;
  if (scholarly) return properCaseIfAllLowercase(tidyDisplayPunctuation(scholarly));
  if (title && isHostOrUrlLabel(title, url)) return title;
  if (cache && isHostOrUrlLabel(cache, url)) return cache;
  if (url && /^https?:\/\//i.test(url)) return hostPathLabelForUrl(url);
  return properCaseIfAllLowercase(tidyDisplayPunctuation(title));
}

export function intakeSourceCheckDisplayLabel(entry: { url: string; cacheTitle: string }): string {
  const shown = sourceDisplayTitle({ title: entry.cacheTitle, url: entry.url, cacheTitle: entry.cacheTitle });
  if (!shown) return hostPathLabelForUrl(entry.url);
  return shown.length > 72 ? `${shown.slice(0, 69)}…` : shown;
}