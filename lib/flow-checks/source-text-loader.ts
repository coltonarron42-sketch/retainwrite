// SOP: coaching only, never generate submission text

import { isLowQualitySourceText } from "@/lib/flow-checks/source-text-quality";
import { extractPdfTextServer } from "@/lib/papers/pdf-extract-server";

const MAX_BYTES = 120_000;
const DEFAULT_TIMEOUT_MS = 8_000;
const OJS_LANDING_TIMEOUT_MS = 6_000;
const OJS_GALLEY_TIMEOUT_MS = 8_000;
const OJS_PDF_TIMEOUT_MS = 28_000;

export type FetchImpl = typeof fetch;

export type OjsLoadBudgets = {
  landingMs?: number;
  galleyMs?: number;
  pdfMs?: number;
};

function warnSourceLoadFailure(stage: string, err: unknown) {
  const name = err instanceof Error ? err.name : "Error";
  console.warn(`[source-text-loader] ${stage} failed: ${name}`);
}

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

function hrefFromHtml(html: string, pageUrl: string, pattern: RegExp): string | null {
  const m = html.match(pattern);
  if (!m?.[1]) return null;
  try {
    return new URL(m[1], pageUrl).href;
  } catch {
    return null;
  }
}

/** First galley or PDF href on an OJS article landing page. */
export function ojsGalleyHrefFromLanding(html: string, pageUrl: string): string | null {
  return (
    hrefFromHtml(html, pageUrl, /href="([^"]*\/article\/view\/\d+\/\d+\/pdf)"/i) ??
    hrefFromHtml(html, pageUrl, /href="([^"]*\/article\/download\/\d+\/\d+\/\d+)"/i) ??
    hrefFromHtml(html, pageUrl, /href="([^"]*\/article\/view\/\d+\/\d+)"/i)
  );
}

/** PDF download URL inside an OJS HTML galley (pdf.js viewer). */
export function ojsPdfUrlFromGalleyHtml(html: string, galleyUrl: string): string | null {
  const download =
    hrefFromHtml(html, galleyUrl, /href="([^"]*\/article\/download\/\d+\/\d+\/\d+)"/i) ??
    hrefFromHtml(html, galleyUrl, /href='([^']*\/article\/download\/\d+\/\d+\/\d+)'/i);
  if (download) return download;
  const fileParam = html.match(/[?&]file=([^"'&\s]+)/i)?.[1];
  if (fileParam) {
    try {
      return new URL(decodeURIComponent(fileParam), galleyUrl).href;
    } catch {
      /* ignore */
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
  } catch (err) {
    warnSourceLoadFailure("pubmed_fetch", err);
    return null;
  }
}

async function fetchBytes(
  url: string,
  fetchImpl: FetchImpl,
  timeoutMs: number,
  stage: string,
): Promise<Uint8Array | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const res = await fetchImpl(url, {
      signal: controller.signal,
      headers: { "User-Agent": "RetainWrite/1.0 (flow-checks source match)" },
    });
    clearTimeout(timer);
    if (!res.ok) {
      console.warn(`[source-text-loader] ${stage} failed: HttpError`);
      return null;
    }
    const buf = await res.arrayBuffer();
    const slice = buf.byteLength > MAX_BYTES ? buf.slice(0, MAX_BYTES) : buf;
    return new Uint8Array(slice);
  } catch (err) {
    warnSourceLoadFailure(stage, err);
    return null;
  }
}

function isPdfBytes(bytes: Uint8Array): boolean {
  return bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
}

async function textFromFetchedBytes(bytes: Uint8Array, stage: string): Promise<string | null> {
  if (isPdfBytes(bytes)) {
    const extracted = await extractPdfTextServer(bytes);
    if (!extracted) console.warn(`[source-text-loader] ${stage} failed: PdfExtractEmpty`);
    return normalizeBody(extracted);
  }
  const html = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  return normalizeBody(stripHtml(html));
}

async function fetchDocumentText(
  url: string,
  fetchImpl: FetchImpl,
  timeoutMs: number,
  stage: string,
): Promise<string | null> {
  const bytes = await fetchBytes(url, fetchImpl, timeoutMs, stage);
  if (!bytes) return null;
  return textFromFetchedBytes(bytes, stage);
}

async function loadOjsArticleViaGalley(
  landingHtml: string,
  landingUrl: string,
  fetchImpl: FetchImpl,
  budgets: OjsLoadBudgets,
): Promise<string | null> {
  const galleyMs = budgets.galleyMs ?? OJS_GALLEY_TIMEOUT_MS;
  const pdfMs = budgets.pdfMs ?? OJS_PDF_TIMEOUT_MS;

  const galleyHref = ojsGalleyHrefFromLanding(landingHtml, landingUrl);
  if (!galleyHref) {
    console.warn("[source-text-loader] ojs_galley_resolve failed: GalleyHrefMissing");
    return null;
  }

  const galleyBytes = await fetchBytes(galleyHref, fetchImpl, galleyMs, "ojs_galley_fetch");
  if (!galleyBytes) return null;

  if (isPdfBytes(galleyBytes)) {
    return textFromFetchedBytes(galleyBytes, "ojs_galley_pdf_extract");
  }

  const galleyHtml = new TextDecoder("utf-8", { fatal: false }).decode(galleyBytes);
  const pdfUrl = ojsPdfUrlFromGalleyHtml(galleyHtml, galleyHref);
  if (pdfUrl) {
    const pdfText = await fetchDocumentText(pdfUrl, fetchImpl, pdfMs, "ojs_pdf_fetch");
    if (pdfText) return pdfText;
  }

  const fromGalleyHtml = normalizeBody(stripHtml(galleyHtml));
  if (!fromGalleyHtml) {
    console.warn("[source-text-loader] ojs_galley_html failed: LowQualityText");
  }
  return fromGalleyHtml;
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
  } catch (err) {
    warnSourceLoadFailure("html_page_fetch", err);
    return null;
  }
}

/** Resolve scholarly body text for a reading URL (PubMed abstract, OJS PDF, or guarded HTML). */
export async function loadSourceTextForUrl(
  url: string,
  options?: { fetchImpl?: FetchImpl; timeoutMs?: number; ojsBudgets?: OjsLoadBudgets },
): Promise<string | null> {
  const fetchImpl = options?.fetchImpl ?? fetch;
  const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const ojsBudgets = options?.ojsBudgets ?? {};
  const landingMs = ojsBudgets.landingMs ?? OJS_LANDING_TIMEOUT_MS;
  const pmid = pubmedIdFromUrl(url);
  if (pmid) {
    const abstract = await fetchPubMedAbstract(pmid, fetchImpl, timeoutMs);
    if (abstract) return abstract;
  }
  const page = await fetchHtmlPage(url, fetchImpl, timeoutMs);
  if (!page) return null;
  const ojs = isOjsArticleViewUrl(url) || isOjsArticleViewUrl(page.finalUrl);
  if (ojs) {
    const landingBody = normalizeBody(stripHtml(page.html));
    if (!landingBody) {
      console.warn("[source-text-loader] ojs_landing_text failed: LowQualityText");
    }
    const fromGalley = await loadOjsArticleViaGalley(page.html, page.finalUrl, fetchImpl, {
      landingMs,
      galleyMs: ojsBudgets.galleyMs,
      pdfMs: ojsBudgets.pdfMs,
    });
    if (fromGalley) return fromGalley;
    return null;
  }
  return normalizeBody(stripHtml(page.html));
}