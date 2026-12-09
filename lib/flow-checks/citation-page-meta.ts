// SOP: coaching only, never generate submission text

import { scholarlyArticleTitleOrNull } from "@/lib/flow-checks/citation-interstitial-title";
import { lastNameToken } from "@/lib/flow-checks/reading-details";

const META_TIMEOUT_MS = 5_000;
const MAX_HTML_BYTES = 180_000;

export type CitationPageMeta = {
  title: string | null;
  authors: string[];
  year: string | null;
};

function metaContent(html: string, name: string): string | null {
  const all = allMetaContents(html, name);
  return all[0] ?? null;
}

function allMetaContents(html: string, name: string): string[] {
  const out: string[] = [];
  const patterns = [
    new RegExp(`<meta[^>]+(?:name|property)=["']${name}["'][^>]+content=["']([^"']+)["']`, "gi"),
    new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:name|property)=["']${name}["']`, "gi"),
  ];
  for (const re of patterns) {
    for (const m of html.matchAll(re)) {
      const v = m[1]?.replace(/\s+/g, " ").trim();
      if (v) out.push(v);
    }
  }
  return out;
}

function titleTag(html: string): string | null {
  const m = html.match(/<title[^>]*>([^<]+)<\/title>/i);
  return m?.[1]?.replace(/\s+/g, " ").trim() ?? null;
}

/** Site name stripping for `<title>` / `og:title` only (spaced separators). */
function cleanBrowsingTitle(raw: string | null): string | null {
  if (!raw?.trim()) return null;
  const t = raw.replace(/\s+/g, " ").trim();
  const parts = t.split(/\s+\|\s+|\s+-\s+|\s+–\s+|\s+—\s+/);
  return (parts[0]?.trim() || t).slice(0, 240);
}

function cleanCitationTitle(raw: string | null): string | null {
  if (!raw?.trim()) return null;
  return raw.replace(/\s+/g, " ").trim().slice(0, 240);
}

function yearFromMeta(date: string | null): string | null {
  if (!date?.trim()) return null;
  const m = date.match(/\b(19|20)\d{2}\b/);
  return m?.[0] ?? null;
}

/** Surname for cite hints; citation_author is often "Last, First" — do not split on commas. */
export function surnameFromCitationAuthor(raw: string): string {
  const t = raw.replace(/\s+/g, " ").trim();
  if (!t) return "";
  if (t.includes(",")) {
    return t
      .split(",")[0]!
      .replace(/[^A-Za-z'-]/g, "")
      .trim();
  }
  return lastNameToken(t);
}

/** Parse scholarly head tags only — never invent fields. */
export function parseCitationPageMetaFromHtml(html: string): CitationPageMeta {
  const citationTitle = cleanCitationTitle(metaContent(html, "citation_title"));
  const ogTitle = cleanBrowsingTitle(metaContent(html, "og:title"));
  const rawTitle = citationTitle ?? ogTitle ?? cleanBrowsingTitle(titleTag(html));
  const title = scholarlyArticleTitleOrNull(rawTitle);
  const authors = [
    ...allMetaContents(html, "citation_author"),
    ...(allMetaContents(html, "citation_author").length ? [] : allMetaContents(html, "author")),
    ...(allMetaContents(html, "citation_author").length || allMetaContents(html, "author").length
      ? []
      : allMetaContents(html, "article:author")),
  ].filter((value, index, list) => list.indexOf(value) === index);
  const year =
    yearFromMeta(metaContent(html, "citation_publication_date")) ??
    yearFromMeta(metaContent(html, "citation_date")) ??
    yearFromMeta(metaContent(html, "article:published_time"));
  return { title, authors, year };
}

export async function fetchCitationPageMeta(
  url: string,
  timeoutMs = META_TIMEOUT_MS,
): Promise<CitationPageMeta | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { "User-Agent": "RetainWrite/1.0 (flow-checks article meta)" },
      redirect: "follow",
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    const slice = buf.byteLength > MAX_HTML_BYTES ? buf.slice(0, MAX_HTML_BYTES) : buf;
    const html = new TextDecoder("utf-8", { fatal: false }).decode(slice);
    return parseCitationPageMetaFromHtml(html);
  } catch {
    return null;
  }
}