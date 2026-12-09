// SOP: coaching only, never generate submission text

import type { CitationPageMeta } from "@/lib/flow-checks/citation-page-meta";

const DEFAULT_TIMEOUT_MS = 2_500;
const ESUMMARY_BASE = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi";

export function pubmedIdFromCitationUrl(url: string): string | null {
  const m = url.match(/pubmed\.ncbi\.nlm\.nih\.gov\/(\d+)/i);
  return m?.[1] ?? null;
}

/** Numeric PMC id from PMC article URLs (no PMC prefix). */
export function pmcNumericIdFromCitationUrl(url: string): string | null {
  const m =
    url.match(/pmc\.ncbi\.nlm\.nih\.gov\/articles\/PMC(\d+)/i) ??
    url.match(/ncbi\.nlm\.nih\.gov\/pmc\/articles\/PMC(\d+)/i);
  return m?.[1] ?? null;
}

function yearFromPubDate(pubdate: string | undefined): string | null {
  if (!pubdate?.trim()) return null;
  const y = pubdate.match(/\b(19|20)\d{2}\b/);
  return y?.[0] ?? null;
}

type EsSummaryRecord = {
  title?: string;
  authors?: { name?: string; authtype?: string }[];
  pubdate?: string;
};

const AUTHOR_NAME_SUFFIX = /^(?:Jr|Sr|II|III|IV)\.?$/i;

/** PubMed esummary uses "Surname Initials"; cite hints need "Surname, Initials" for surnameFromCitationAuthor. */
export function normalizePubMedEsSummaryAuthor(name: string): string {
  const t = name.replace(/\s+/g, " ").trim();
  if (!t) return "";
  if (t.includes(",")) return t;
  const parts = [...t.split(" ")];
  while (parts.length >= 3 && AUTHOR_NAME_SUFFIX.test(parts[parts.length - 1] ?? "")) {
    parts.pop();
  }
  if (parts.length < 2) return t;
  const last = parts[parts.length - 1]!;
  if (!/^[A-Z]+([.'-][A-Z]+)*$/.test(last)) return t;
  const surname = parts.slice(0, -1).join(" ").trim();
  if (!surname) return t;
  return `${surname}, ${last}`;
}

export function parsePubMedEsSummaryJson(pmid: string, payload: unknown): CitationPageMeta | null {
  if (!payload || typeof payload !== "object") return null;
  const result = (payload as { result?: Record<string, unknown> }).result;
  if (!result) return null;
  const record = result[pmid] as EsSummaryRecord | undefined;
  if (!record?.title?.trim()) return null;
  const authors: string[] = [];
  for (const row of record.authors ?? []) {
    if (row.authtype && row.authtype !== "Author") continue;
    const name = row.name?.replace(/\s+/g, " ").trim();
    if (name) authors.push(normalizePubMedEsSummaryAuthor(name));
    if (authors.length >= 6) break;
  }
  return {
    title: record.title.replace(/\s+/g, " ").trim().slice(0, 240),
    authors,
    year: yearFromPubDate(record.pubdate),
  };
}

async function fetchNcbiEsSummaryCitationMeta(
  db: "pubmed" | "pmc",
  recordId: string,
  options?: { fetchImpl?: typeof fetch; timeoutMs?: number },
): Promise<CitationPageMeta | null> {
  const fetchImpl = options?.fetchImpl ?? fetch;
  const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const requestUrl = `${ESUMMARY_BASE}?db=${db}&id=${encodeURIComponent(recordId)}&retmode=json`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const res = await fetchImpl(requestUrl, {
      signal: controller.signal,
      headers: { "User-Agent": "RetainWrite/1.0 (flow-checks article meta)" },
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const json: unknown = await res.json();
    return parsePubMedEsSummaryJson(recordId, json);
  } catch {
    return null;
  }
}

export async function fetchPubMedCitationMeta(
  url: string,
  options?: { fetchImpl?: typeof fetch; timeoutMs?: number },
): Promise<CitationPageMeta | null> {
  const pmid = pubmedIdFromCitationUrl(url);
  if (!pmid) return null;
  return fetchNcbiEsSummaryCitationMeta("pubmed", pmid, options);
}

export async function fetchPmcCitationMeta(
  url: string,
  options?: { fetchImpl?: typeof fetch; timeoutMs?: number },
): Promise<CitationPageMeta | null> {
  const pmcId = pmcNumericIdFromCitationUrl(url);
  if (!pmcId) return null;
  return fetchNcbiEsSummaryCitationMeta("pmc", pmcId, options);
}