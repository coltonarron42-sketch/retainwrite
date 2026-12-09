// SOP: coaching only, never generate submission text

import type { CitationPageMeta } from "@/lib/flow-checks/citation-page-meta";
import { contentWords } from "@/lib/flow-checks/paraphrase-overlap";

const DEFAULT_TIMEOUT_MS = 3_500;
const CROSSREF_BASE = "https://api.crossref.org/works";
const CROSSREF_UA = "RetainWrite/1.0 (mailto:support@retainwrite.com)";

export type CrossrefCitationMeta = CitationPageMeta & { abstract: string | null };

type CrossrefAuthor = { family?: string; given?: string };
type CrossrefWork = {
  title?: string[];
  author?: CrossrefAuthor[];
  published?: { "date-parts"?: number[][] };
  "published-print"?: { "date-parts"?: number[][] };
  abstract?: string;
  DOI?: string;
  URL?: string;
  resource?: { primary?: { URL?: string } };
  link?: { URL?: string }[];
};

function normalizeUrlForMatch(raw: string): string {
  try {
    const u = new URL(raw.trim());
    u.hash = "";
    const host = u.hostname.replace(/^www\./i, "").toLowerCase();
    const path = u.pathname.replace(/\/$/, "") || "/";
    const search = u.search;
    return `${u.protocol}//${host}${path}${search}`.toLowerCase();
  } catch {
    return raw.trim().toLowerCase().replace(/\/$/, "");
  }
}

function normalizeDoiValue(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\/(?:dx\.)?doi\.org\//, "");
}

function workUrls(work: CrossrefWork): string[] {
  const out: string[] = [];
  if (work.URL) out.push(work.URL);
  if (work.resource?.primary?.URL) out.push(work.resource.primary.URL);
  for (const row of work.link ?? []) {
    if (row.URL) out.push(row.URL);
  }
  return out;
}

export function crossrefWorkMatchesPickUrl(work: CrossrefWork, pickUrl: string): boolean {
  const pickNorm = normalizeUrlForMatch(pickUrl);
  const pickDoi = doiFromUrl(pickUrl);
  const workDoi = work.DOI ? normalizeDoiValue(work.DOI) : null;
  if (pickDoi && workDoi && normalizeDoiValue(pickDoi) === workDoi) return true;
  for (const candidate of workUrls(work)) {
    if (normalizeUrlForMatch(candidate) === pickNorm) return true;
  }
  return false;
}

function stripJatsAbstract(raw: string | undefined): string | null {
  if (!raw?.trim()) return null;
  const t = raw.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  return t.length >= 24 ? t.slice(0, 600) : null;
}

function yearFromDateParts(work: CrossrefWork): string | null {
  const parts =
    work.published?.["date-parts"]?.[0] ?? work["published-print"]?.["date-parts"]?.[0] ?? [];
  const y = parts[0];
  return y && y >= 1800 && y <= 2100 ? String(y) : null;
}

function authorsFromWork(work: CrossrefWork): string[] {
  const out: string[] = [];
  for (const a of work.author ?? []) {
    const family = a.family?.trim() ?? "";
    const given = a.given?.trim() ?? "";
    if (family && given) out.push(`${family}, ${given}`);
    else if (family) out.push(family);
    else if (given) out.push(given);
  }
  return out;
}

function workToMeta(work: CrossrefWork): CrossrefCitationMeta | null {
  const title = work.title?.[0]?.replace(/\s+/g, " ").trim();
  if (!title) return null;
  return {
    title: title.slice(0, 240),
    authors: authorsFromWork(work),
    year: yearFromDateParts(work),
    abstract: stripJatsAbstract(work.abstract),
  };
}

/** DOI from a publisher URL or doi.org redirect link. */
export function doiFromUrl(url: string): string | null {
  try {
    const u = new URL(url);
    if (/^doi\.org$/i.test(u.hostname.replace(/^www\./, ""))) {
      const path = u.pathname.replace(/^\//, "");
      return path ? decodeURIComponent(path) : null;
    }
  } catch {
    return null;
  }
  const slashDoi = url.match(/\/doi\/((?:10\.\d{4,9})\/[^\s?#]+)/i)?.[1];
  if (slashDoi) return decodeURIComponent(slashDoi);
  const embedded = url.match(/(10\.\d{4,9}\/[^\s?#"']+)/i)?.[1];
  return embedded ? decodeURIComponent(embedded.replace(/[),.]+$/g, "")) : null;
}

export function doiFromHtmlLinks(html: string): string | null {
  const m =
    html.match(/href="https?:\/\/(?:dx\.)?doi\.org\/(10\.[^"]+)"/i) ??
    html.match(/href='https?:\/\/(?:dx\.)?doi\.org\/(10\.[^']+)'/i);
  return m?.[1] ? decodeURIComponent(m[1]) : null;
}

async function crossrefJson<T>(
  path: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<T | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const res = await fetchImpl(`${CROSSREF_BASE}${path}`, {
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        "User-Agent": CROSSREF_UA,
      },
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export async function fetchCrossrefWorkByDoi(
  doi: string,
  options?: { fetchImpl?: typeof fetch; timeoutMs?: number },
): Promise<CrossrefCitationMeta | null> {
  const enc = encodeURIComponent(doi);
  const payload = await crossrefJson<{ message?: CrossrefWork }>(
    `/${enc}`,
    options?.fetchImpl ?? fetch,
    options?.timeoutMs ?? DEFAULT_TIMEOUT_MS,
  );
  if (!payload?.message) return null;
  return workToMeta(payload.message);
}

export async function searchCrossrefByUrl(
  url: string,
  options?: { fetchImpl?: typeof fetch; timeoutMs?: number },
): Promise<CrossrefCitationMeta | null> {
  const query = encodeURIComponent(url.slice(0, 200));
  const payload = await crossrefJson<{ message?: { items?: CrossrefWork[] } }>(
    `?query=${query}&rows=3`,
    options?.fetchImpl ?? fetch,
    options?.timeoutMs ?? DEFAULT_TIMEOUT_MS,
  );
  const items = payload?.message?.items ?? [];
  for (const item of items) {
    if (!crossrefWorkMatchesPickUrl(item, url)) continue;
    return workToMeta(item);
  }
  return null;
}

export async function fetchCrossrefMetadataForUrl(
  url: string,
  options?: { fetchImpl?: typeof fetch; timeoutMs?: number; pageHtml?: string | null },
): Promise<CrossrefCitationMeta | null> {
  const doi =
    doiFromUrl(url) ?? (options?.pageHtml ? doiFromHtmlLinks(options.pageHtml) : null);
  if (doi) {
    const byDoi = await fetchCrossrefWorkByDoi(doi, options);
    if (byDoi) return byDoi;
  }
  return searchCrossrefByUrl(url, options);
}

/** Coaching why line from Crossref title/abstract vs the flagged claim (never invents facts). */
export function articleWhyFromCrossrefMeta(claimSentence: string, meta: CrossrefCitationMeta): string {
  const claim = claimSentence.replace(/\s+/g, " ").trim();
  const title = meta.title?.trim();
  const abstract = meta.abstract?.trim() ?? "";
  const claimSnippet = claim.length > 100 ? `${claim.slice(0, 97)}…` : claim;
  if (abstract) {
    const lower = abstract.toLowerCase();
    const hits = [...contentWords(claim)].filter((w) => lower.includes(w));
    if (hits.length >= 2) {
      const terms = hits.slice(0, 3).join(", ");
      return `The abstract mentions ${terms}, which may support your point: ${claimSnippet}`;
    }
    const lead = abstract.length > 140 ? `${abstract.slice(0, 137)}…` : abstract;
    return `Abstract preview: ${lead}`;
  }
  if (title) {
    const shortTitle = title.length > 110 ? `${title.slice(0, 107)}…` : title;
    return `“${shortTitle}” may relate to: ${claimSnippet}`;
  }
  return "";
}

export function pageMetaLooksLikeUrlOnly(meta: CitationPageMeta | null, pickTitle: string): boolean {
  if (!meta?.title?.trim()) return true;
  if (/^https?:\/\//i.test(meta.title)) return true;
  if (/^https?:\/\//i.test(pickTitle)) return true;
  return false;
}