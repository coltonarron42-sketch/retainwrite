// SOP: coaching only, never generate submission text

import { isLowQualitySourceText } from "@/lib/flow-checks/source-text-quality";

const MAX_BYTES = 120_000;
const DEFAULT_TIMEOUT_MS = 8_000;

export type FetchImpl = typeof fetch;

function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeBody(text: string | null | undefined): string | null {
  if (!text?.trim()) return null;
  const cleaned = text.replace(/\s+/g, " ").trim().slice(0, MAX_BYTES);
  if (!cleaned || isLowQualitySourceText(cleaned)) return null;
  return cleaned;
}

export function pubmedIdFromUrl(url: string): string | null {
  const m = url.match(/pubmed\.ncbi\.nlm\.nih\.gov\/(\d+)/i);
  return m?.[1] ?? null;
}

export function isOjsArticleViewUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return /\/article\/view\/\d+/i.test(u.pathname);
  } catch {
    return false;
  }
}

/** First PDF/galley href on an OJS article landing page. */
export function ojsPdfHrefFromHtml(html: string, pageUrl: string): string | null {
  const patterns = [
    /href="([^"]*\/article\/view\/\d+\/\d+\/pdf)"/i,
    /href="([^"]*\/article\/download\/\d+\/\d+\/\d+)"/i,
    /href="([^"]*\/article\/view\/\d+\/\d+)"/i,
  ];
  for (const re of patterns) {
    const m = html.match(re);
    if (!m?.[1]) continue;
    try {
      return new URL(m[1], pageUrl).href;
    } catch {
      continue;
    }
  }
  return null;
}

export async function fetchPubMedAbstract(
  pmid: string,
  fetchImpl: FetchImpl = fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<string | null> {
  const url = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pubmed&id=${encodeURIComponent(pmid)}&rettype=abstract&retmode=text`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const res = await fetchImpl(url, {
      signal: controller.signal,
      headers: { "User-Agent": "RetainWrite/1.0 (flow-checks source match)" },
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const text = (await res.text()).trim();
    return normalizeBody(text);
  } catch {
    return null;
  }
}

async function fetchBinaryAsText(
  url: string,
  fetchImpl: FetchImpl,
  timeoutMs: number,
): Promise<string | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const res = await fetchImpl(url, {
      signal: controller.signal,
      headers: { "User-Agent": "RetainWrite/1.0 (flow-checks source match)" },
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    const slice = buf.byteLength > MAX_BYTES ? buf.slice(0, MAX_BYTES) : buf;
    const bytes = new Uint8Array(slice);
    if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) {
      return await extractPdfText(bytes);
    }
    const text = new TextDecoder("utf-8", { fatal: false }).decode(slice);
    return normalizeBody(stripHtml(text) || text);
  } catch {
    return null;
  }
}

async function extractPdfText(bytes: Uint8Array): Promise<string | null> {
  try {
    const pdfjs = await import("pdfjs-dist");
    pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
    const doc = await pdfjs.getDocument({ data: bytes }).promise;
    const parts: string[] = [];
    const limit = Math.min(doc.numPages, 18);
    for (let pageNum = 1; pageNum <= limit; pageNum += 1) {
      const page = await doc.getPage(pageNum);
      const content = await page.getTextContent();
      const line = content.items
        .map((item) => ("str" in item ? String(item.str) : ""))
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      if (line) parts.push(line);
    }
    return normalizeBody(parts.join(" "));
  } catch {
    return null;
  }
}

export async function fetchHtmlPage(
  url: string,
  fetchImpl: FetchImpl = fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<{ html: string; finalUrl: string } | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const res = await fetchImpl(url, {
      signal: controller.signal,
      headers: { "User-Agent": "RetainWrite/1.0 (flow-checks source match)" },
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    const slice = buf.byteLength > MAX_BYTES ? buf.slice(0, MAX_BYTES) : buf;
    const html = new TextDecoder("utf-8", { fatal: false }).decode(slice);
    return { html, finalUrl: res.url || url };
  } catch {
    return null;
  }
}

/** Resolve scholarly body text for a reading URL (PubMed abstract, OJS PDF, or guarded HTML). */
export async function loadSourceTextForUrl(
  url: string,
  options?: { fetchImpl?: FetchImpl; timeoutMs?: number },
): Promise<string | null> {
  const fetchImpl = options?.fetchImpl ?? fetch;
  const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const pmid = pubmedIdFromUrl(url);
  if (pmid) {
    const abstract = await fetchPubMedAbstract(pmid, fetchImpl, timeoutMs);
    if (abstract) return abstract;
  }
  const page = await fetchHtmlPage(url, fetchImpl, timeoutMs);
  if (!page) return null;
  if (isOjsArticleViewUrl(url) || isOjsArticleViewUrl(page.finalUrl)) {
    const pdfHref = ojsPdfHrefFromHtml(page.html, page.finalUrl);
    if (pdfHref) {
      const pdfText = await fetchBinaryAsText(pdfHref, fetchImpl, timeoutMs);
      if (pdfText) return pdfText;
    }
  }
  return normalizeBody(stripHtml(page.html));
}