// SOP: coaching only, never generate submission text

import type { CitationPageMeta } from "@/lib/flow-checks/citation-page-meta";

const DEFAULT_TIMEOUT_MS = 2_500;
const ESUMMARY_BASE = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi";

export function pubmedIdFromCitationUrl(url: string): string | null {
  const m = url.match(/pubmed\.ncbi\.nlm\.nih\.gov\/(\d+)/i);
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
    if (name) authors.push(name);
    if (authors.length >= 6) break;
  }
  return {
    title: record.title.replace(/\s+/g, " ").trim().slice(0, 240),
    authors,
    year: yearFromPubDate(record.pubdate),
  };
}

export async function fetchPubMedCitationMeta(
  url: string,
  options?: { fetchImpl?: typeof fetch; timeoutMs?: number },
): Promise<CitationPageMeta | null> {
  const pmid = pubmedIdFromCitationUrl(url);
  if (!pmid) return null;
  const fetchImpl = options?.fetchImpl ?? fetch;
  const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const requestUrl = `${ESUMMARY_BASE}?db=pubmed&id=${encodeURIComponent(pmid)}&retmode=json`;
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
    return parsePubMedEsSummaryJson(pmid, json);
  } catch {
    return null;
  }
}