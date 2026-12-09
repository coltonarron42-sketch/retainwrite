// SOP: coaching only, never generate submission text

const META_TIMEOUT_MS = 5_000;
const MAX_HTML_BYTES = 180_000;

export type CitationPageMeta = {
  title: string | null;
  authors: string[];
  year: string | null;
};

function metaContent(html: string, name: string): string | null {
  const re = new RegExp(
    `<meta[^>]+(?:name|property)=["']${name}["'][^>]+content=["']([^"']+)["']`,
    "i",
  );
  const m = html.match(re);
  return m?.[1]?.replace(/\s+/g, " ").trim() ?? null;
}

function titleTag(html: string): string | null {
  const m = html.match(/<title[^>]*>([^<]+)<\/title>/i);
  return m?.[1]?.replace(/\s+/g, " ").trim() ?? null;
}

function cleanTitle(raw: string | null): string | null {
  if (!raw?.trim()) return null;
  const t = raw.replace(/\s+/g, " ").trim();
  const cut = t.split(/\s*[|\-–—]\s*/)[0]?.trim();
  return (cut || t).slice(0, 240);
}

function yearFromMeta(date: string | null): string | null {
  if (!date?.trim()) return null;
  const m = date.match(/\b(19|20)\d{2}\b/);
  return m?.[0] ?? null;
}

/** Parse scholarly head tags only — never invent fields. */
export function parseCitationPageMetaFromHtml(html: string): CitationPageMeta {
  const citationTitle = cleanTitle(metaContent(html, "citation_title"));
  const ogTitle = cleanTitle(metaContent(html, "og:title"));
  const title = citationTitle ?? ogTitle ?? cleanTitle(titleTag(html));
  const authorRaw =
    metaContent(html, "citation_author") ??
    metaContent(html, "author") ??
    metaContent(html, "article:author");
  const authors = authorRaw
    ? authorRaw
        .split(/[;,]|(?:\s+and\s+)/i)
        .map((part) => part.replace(/\s+/g, " ").trim())
        .filter((part) => part.length > 1)
        .slice(0, 4)
    : [];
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