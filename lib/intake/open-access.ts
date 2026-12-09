// SOP: coaching only, never generate submission text

import type { FetchImpl } from "@/lib/flow-checks/source-text-loader";

const UNPAYWALL_EMAIL = "support@retainwrite.com";
const OA_TIMEOUT_MS = 4_500;

async function oaJson<T>(
  url: string,
  fetchImpl: FetchImpl,
  timeoutMs: number,
): Promise<T | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const res = await fetchImpl(url, {
      signal: controller.signal,
      headers: { Accept: "application/json", "User-Agent": "RetainWrite/1.0 (intake source check)" },
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export async function unpaywallOaUrl(
  doi: string,
  options?: { fetchImpl?: FetchImpl; timeoutMs?: number },
): Promise<string | null> {
  const fetchImpl = options?.fetchImpl ?? fetch;
  const enc = encodeURIComponent(doi);
  const data = await oaJson<{
    best_oa_location?: { url_for_pdf?: string | null; url?: string | null } | null;
  }>(`https://api.unpaywall.org/v2/${enc}?email=${encodeURIComponent(UNPAYWALL_EMAIL)}`, fetchImpl, options?.timeoutMs ?? OA_TIMEOUT_MS);
  const loc = data?.best_oa_location;
  const pick = loc?.url_for_pdf?.trim() || loc?.url?.trim();
  return pick && /^https?:\/\//i.test(pick) ? pick : null;
}

export async function openAlexOaUrl(
  doi: string,
  options?: { fetchImpl?: FetchImpl; timeoutMs?: number },
): Promise<string | null> {
  const fetchImpl = options?.fetchImpl ?? fetch;
  const enc = encodeURIComponent(doi);
  const data = await oaJson<{ open_access?: { oa_url?: string | null } | null }>(
    `https://api.openalex.org/works/doi:${enc}`,
    fetchImpl,
    options?.timeoutMs ?? OA_TIMEOUT_MS,
  );
  const url = data?.open_access?.oa_url?.trim();
  return url && /^https?:\/\//i.test(url) ? url : null;
}

export async function semanticScholarPdfUrl(
  doi: string,
  options?: { fetchImpl?: FetchImpl; timeoutMs?: number },
): Promise<string | null> {
  const fetchImpl = options?.fetchImpl ?? fetch;
  const enc = encodeURIComponent(doi);
  const data = await oaJson<{ openAccessPdf?: { url?: string | null } | null }>(
    `https://api.semanticscholar.org/graph/v1/paper/DOI:${enc}?fields=openAccessPdf`,
    fetchImpl,
    options?.timeoutMs ?? OA_TIMEOUT_MS,
  );
  const url = data?.openAccessPdf?.url?.trim();
  return url && /^https?:\/\//i.test(url) ? url : null;
}

export function pmcArticleUrl(pmcid: string): string {
  const id = pmcid.replace(/^PMC/i, "").trim();
  return `https://pmc.ncbi.nlm.nih.gov/articles/PMC${id}/`;
}

type PubMedSummaryIds = { doi: string | null; pmcid: string | null };

export async function pubmedSummaryIds(
  pmid: string,
  options?: { fetchImpl?: FetchImpl; timeoutMs?: number },
): Promise<PubMedSummaryIds> {
  const fetchImpl = options?.fetchImpl ?? fetch;
  const url = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&id=${encodeURIComponent(pmid)}&retmode=json`;
  const data = await oaJson<{
    result?: Record<string, { articleids?: { idtype?: string; value?: string }[] }>;
  }>(url, fetchImpl, options?.timeoutMs ?? OA_TIMEOUT_MS);
  const record = data?.result?.[pmid];
  const ids = record?.articleids ?? [];
  const pmcid = ids.find((row) => row.idtype?.toLowerCase() === "pmc" && row.value?.trim())?.value?.trim() ?? null;
  const doi =
    ids.find((row) => row.idtype?.toLowerCase() === "doi" && row.value?.trim())?.value?.trim() ??
    null;
  return { doi, pmcid };
}

export async function pmcidFromPubMedSummary(
  pmid: string,
  options?: { fetchImpl?: FetchImpl; timeoutMs?: number },
): Promise<string | null> {
  const { pmcid } = await pubmedSummaryIds(pmid, options);
  return pmcid;
}