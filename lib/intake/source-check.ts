// SOP: coaching only, never generate submission text

import { doiFromUrl } from "@/lib/flow-checks/citation-crossref";
import { pubmedIdFromCitationUrl } from "@/lib/flow-checks/citation-pubmed-meta";
import { loadSourceTextForUrl, type FetchImpl } from "@/lib/flow-checks/source-text-loader";
import { isLowQualitySourceText } from "@/lib/flow-checks/source-text-quality";
import {
  openAlexOaUrl,
  pmcArticleUrl,
  pubmedSummaryIds,
  semanticScholarPdfUrl,
  unpaywallOaUrl,
} from "@/lib/intake/open-access";
import type {
  IntakeSourceCheckEntry,
  IntakeSourceCheckStatus,
  IntakeSourceCheckVia,
} from "@/lib/intake/source-check-types";

export const INTAKE_SOURCE_CHECK_BUDGET_MS = 20_000;
const DIRECT_LOAD_MS = 12_000;

function proseLooksSubstantial(body: string): boolean {
  const normalized = body.replace(/\s+/g, " ").trim();
  if (normalized.length >= 2_800) return true;
  const sentenceBreaks = normalized.match(/\.\s+[A-Z("]/g) ?? [];
  if (sentenceBreaks.length >= 3 && normalized.length >= 900) return true;
  if (/\b(abstract|introduction|methods|results|discussion|conclusion|references)\b/i.test(normalized) && normalized.length >= 1_200) {
    return true;
  }
  return false;
}

export function classifyIntakeSourceText(text: string | null | undefined): IntakeSourceCheckStatus {
  const body = text?.replace(/\s+/g, " ").trim() ?? "";
  if (!body || body.length < 80) return "unreadable";
  if (!isLowQualitySourceText(body) && (body.length >= 2_000 || proseLooksSubstantial(body))) {
    return "readable_full";
  }
  if (isLowQualitySourceText(body) && body.length < 200) return "unreadable";
  if (body.length >= 80) return "abstract_only";
  return "unreadable";
}

function logIntakeSourceCheck(status: IntakeSourceCheckStatus, via: IntakeSourceCheckVia, url: string) {
  console.info(`[intake-source-check] ${status} via=${via} url=${url.slice(0, 120)}`);
}

function remainingMs(deadline: number): number {
  return Math.max(500, deadline - Date.now());
}

async function loadWithBudget(
  url: string,
  deadline: number,
  fetchImpl: FetchImpl,
): Promise<string | null> {
  return loadSourceTextForUrl(url, {
    fetchImpl,
    timeoutMs: Math.min(DIRECT_LOAD_MS, remainingMs(deadline)),
  });
}

type OaAttempt = { via: IntakeSourceCheckVia; url: string };

async function openAccessAttempts(doi: string | null, pmid: string | null, fetchImpl: FetchImpl, deadline: number): Promise<OaAttempt[]> {
  const out: OaAttempt[] = [];
  let resolvedDoi = doi;
  if (pmid && !resolvedDoi && Date.now() < deadline) {
    const ids = await pubmedSummaryIds(pmid, {
      fetchImpl,
      timeoutMs: Math.min(3_500, remainingMs(deadline)),
    });
    resolvedDoi = ids.doi;
    if (ids.pmcid) out.push({ via: "pmc", url: pmcArticleUrl(ids.pmcid) });
  }
  if (resolvedDoi) {
    const ms = Math.min(4_500, remainingMs(deadline));
    const uw = await unpaywallOaUrl(resolvedDoi, { fetchImpl, timeoutMs: ms });
    if (uw) out.push({ via: "unpaywall", url: uw });
    const oa = await openAlexOaUrl(resolvedDoi, { fetchImpl, timeoutMs: Math.min(4_500, remainingMs(deadline)) });
    if (oa) out.push({ via: "openalex", url: oa });
    const s2 = await semanticScholarPdfUrl(resolvedDoi, { fetchImpl, timeoutMs: Math.min(4_500, remainingMs(deadline)) });
    if (s2) out.push({ via: "s2", url: s2 });
  }
  return out;
}

export type IntakeSourceCheckResult = {
  entry: IntakeSourceCheckEntry;
  text: string | null;
  needsPdf: boolean;
};

export function cacheTitleForUrl(url: string, title?: string | null): string {
  const t = title?.replace(/\s+/g, " ").trim();
  return t || url.trim();
}

export async function runIntakeSourceCheckForUrl(
  url: string,
  options?: {
    title?: string | null;
    fetchImpl?: FetchImpl;
    budgetMs?: number;
    /** Pre-extracted upload text (skips fetching). */
    uploadedText?: string | null;
    uploadedVia?: IntakeSourceCheckVia;
  },
): Promise<IntakeSourceCheckResult> {
  const fetchImpl = options?.fetchImpl ?? fetch;
  const cacheTitle = cacheTitleForUrl(url, options?.title);
  const checkedAt = new Date().toISOString();
  const deadline = Date.now() + (options?.budgetMs ?? INTAKE_SOURCE_CHECK_BUDGET_MS);

  if (options?.uploadedText?.trim()) {
    const body = options.uploadedText.replace(/\s+/g, " ").trim().slice(0, 120_000);
    const status = classifyIntakeSourceText(body);
    const via = options.uploadedVia ?? "upload";
    logIntakeSourceCheck(status, via, url);
    return {
      entry: { url, status, via, charCount: body.length, cacheTitle, checkedAt },
      text: status === "readable_full" ? body : status === "abstract_only" ? body : null,
      needsPdf: status !== "readable_full",
    };
  }

  let text: string | null = null;
  let status: IntakeSourceCheckStatus = "unreadable";
  let via: IntakeSourceCheckVia = "direct";

  const direct = await loadWithBudget(url, deadline, fetchImpl);
  status = classifyIntakeSourceText(direct);
  if (status === "readable_full" && direct) {
    text = direct;
    logIntakeSourceCheck(status, via, url);
    return {
      entry: { url, status, via, charCount: direct.length, cacheTitle, checkedAt },
      text: direct,
      needsPdf: false,
    };
  }

  const partial = direct?.replace(/\s+/g, " ").trim() ?? "";
  const doi = doiFromUrl(url);
  const pmid = pubmedIdFromCitationUrl(url);

  if ((status === "abstract_only" || status === "unreadable") && (doi || pmid) && Date.now() < deadline) {
    const attempts = await openAccessAttempts(doi, pmid, fetchImpl, deadline);
    for (const attempt of attempts) {
      if (Date.now() >= deadline) break;
      const oaText = await loadWithBudget(attempt.url, deadline, fetchImpl);
      const oaStatus = classifyIntakeSourceText(oaText);
      if (oaStatus === "readable_full" && oaText) {
        status = oaStatus;
        via = attempt.via;
        text = oaText;
        logIntakeSourceCheck(status, via, url);
        return {
          entry: { url, status, via, charCount: oaText.length, cacheTitle, checkedAt },
          text: oaText,
          needsPdf: false,
        };
      }
    }
  }

  if (partial && status === "abstract_only") {
    text = partial;
  } else if (partial && status === "unreadable" && partial.length >= 120) {
    status = "abstract_only";
    text = partial;
  }

  logIntakeSourceCheck(status, via, url);
  return {
    entry: { url, status, via, charCount: (text ?? partial).length, cacheTitle, checkedAt },
    text: status === "readable_full" ? text : status === "abstract_only" ? text ?? partial : null,
    needsPdf: status !== "readable_full",
  };
}

export async function runIntakeSourceChecksInParallel(
  items: { url: string; title?: string | null }[],
  options?: { fetchImpl?: FetchImpl; budgetMs?: number },
): Promise<IntakeSourceCheckResult[]> {
  return Promise.all(
    items.map((item) =>
      runIntakeSourceCheckForUrl(item.url, {
        title: item.title,
        fetchImpl: options?.fetchImpl,
        budgetMs: options?.budgetMs,
      }),
    ),
  );
}