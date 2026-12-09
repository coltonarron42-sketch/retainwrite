// SOP: coaching only, never generate submission text

import { doiFromUrl } from "@/lib/flow-checks/citation-crossref";
import { fetchCitationPageMeta } from "@/lib/flow-checks/citation-page-meta";
import {
  fetchPmcCitationMeta,
  fetchPubMedCitationMeta,
  pmcNumericIdFromCitationUrl,
  pubmedIdFromCitationUrl,
} from "@/lib/flow-checks/citation-pubmed-meta";
import { loadSourceTextForUrl, type FetchImpl } from "@/lib/flow-checks/source-text-loader";
import { pickIntakeSourceCacheTitle } from "@/lib/intake/source-check-label";
import { isLowQualitySourceText } from "@/lib/flow-checks/source-text-quality";
import {
  openAlexOaUrl,
  pmcArticleUrl,
  pubmedSummaryIds,
  semanticScholarPdfUrl,
  unpaywallOaUrl,
} from "@/lib/intake/open-access";
import { isAbstractOnlyHostUrl } from "@/lib/intake/source-check-hosts";
import type {
  IntakeSourceCheckEntry,
  IntakeSourceCheckStatus,
  IntakeSourceCheckVia,
} from "@/lib/intake/source-check-types";

export const INTAKE_SOURCE_CHECK_BUDGET_MS = 20_000;
const DIRECT_LOAD_MS = 12_000;

const SECTION_MARKER_RE = /\b(introduction|methods|results|discussion|references)\b/gi;

function scholarlySectionMarkerCount(body: string): number {
  const found = new Set<string>();
  for (const m of body.matchAll(SECTION_MARKER_RE)) {
    if (m[0]) found.add(m[0].toLowerCase());
  }
  return found.size;
}

/** Full article text — above abstract length; used for OA hits and uploads. */
export function isReadableFullSourceText(text: string | null | undefined): boolean {
  const body = text?.replace(/\s+/g, " ").trim() ?? "";
  if (!body || body.length < 80 || isLowQualitySourceText(body)) return false;
  if (body.length >= 6_000) return true;
  return body.length >= 3_000 && scholarlySectionMarkerCount(body) >= 2;
}

export function classifyIntakeSourceText(text: string | null | undefined): IntakeSourceCheckStatus {
  const body = text?.replace(/\s+/g, " ").trim() ?? "";
  if (!body || body.length < 80) return "unreadable";
  if (isReadableFullSourceText(body)) return "readable_full";
  if (isLowQualitySourceText(body) && body.length < 200) return "unreadable";
  if (body.length >= 80) return "abstract_only";
  return "unreadable";
}

/** Student-uploaded PDF: any non-empty extraction counts as full text for coaching. */
export function classifyIntakeUploadedSourceText(text: string | null | undefined): IntakeSourceCheckStatus {
  const body = text?.replace(/\s+/g, " ").trim() ?? "";
  if (!body) return "unreadable";
  return "readable_full";
}

export const INTAKE_UPLOAD_SHORT_TEXT_CHARS = 200;

function directLoadStatus(url: string, direct: string | null | undefined): IntakeSourceCheckStatus {
  const trimmed = direct?.replace(/\s+/g, " ").trim() ?? "";
  if (isAbstractOnlyHostUrl(url)) {
    if (!trimmed || trimmed.length < 80) return "unreadable";
    return "abstract_only";
  }
  return classifyIntakeSourceText(direct);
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
  if (pmid && Date.now() < deadline) {
    const ids = await pubmedSummaryIds(pmid, {
      fetchImpl,
      timeoutMs: Math.min(3_500, remainingMs(deadline)),
    });
    if (!resolvedDoi) resolvedDoi = ids.doi;
    if (ids.pmcid) out.push({ via: "pmc", url: pmcArticleUrl(ids.pmcid) });
  }
  if (resolvedDoi && Date.now() < deadline) {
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

async function resolveIntakeSourceCacheTitle(
  url: string,
  fetchImpl: FetchImpl,
  deadline: number,
  options?: {
    fetchPageMeta?: typeof fetchCitationPageMeta;
    fetchPubmed?: typeof fetchPubMedCitationMeta;
    fetchPmc?: typeof fetchPmcCitationMeta;
    fetchImplProvided?: boolean;
  },
): Promise<string> {
  const fetchPageMeta =
    options?.fetchPageMeta ??
    (options?.fetchImplProvided ? async () => null : fetchCitationPageMeta);
  const fetchPubmed = options?.fetchPubmed ?? fetchPubMedCitationMeta;
  const fetchPmc = options?.fetchPmc ?? fetchPmcCitationMeta;
  let ncbiTitle: string | null = null;
  const pmcId = pmcNumericIdFromCitationUrl(url);
  const pmid = pubmedIdFromCitationUrl(url);
  const metaTimeout = Math.min(2_500, remainingMs(deadline));
  if (pmcId) {
    ncbiTitle = (await fetchPmc(url, { fetchImpl, timeoutMs: metaTimeout }))?.title ?? null;
  } else if (pmid) {
    ncbiTitle = (await fetchPubmed(url, { fetchImpl, timeoutMs: metaTimeout }))?.title ?? null;
  }
  let pageTitle: string | null = null;
  if (!ncbiTitle && Date.now() < deadline) {
    pageTitle = (await fetchPageMeta(url, Math.min(2_500, remainingMs(deadline))))?.title ?? null;
  }
  return pickIntakeSourceCacheTitle({ url, pageTitle, ncbiTitle });
}

function entryWithTitle(
  base: Omit<IntakeSourceCheckEntry, "cacheTitle"> & { cacheTitle?: string },
  cacheTitle: string,
): IntakeSourceCheckEntry {
  return { ...base, cacheTitle };
}

export async function runIntakeSourceCheckForUrl(
  url: string,
  options?: {
    fetchImpl?: FetchImpl;
    budgetMs?: number;
    fetchPageMeta?: typeof fetchCitationPageMeta;
    fetchPubmed?: typeof fetchPubMedCitationMeta;
    fetchPmc?: typeof fetchPmcCitationMeta;
    /** Pre-extracted upload text (skips fetching). */
    uploadedText?: string | null;
    uploadedVia?: IntakeSourceCheckVia;
  },
): Promise<IntakeSourceCheckResult> {
  const fetchImpl = options?.fetchImpl ?? fetch;
  const checkedAt = new Date().toISOString();
  const deadline = Date.now() + (options?.budgetMs ?? INTAKE_SOURCE_CHECK_BUDGET_MS);
  const labelOpts = {
    fetchPageMeta: options?.fetchPageMeta,
    fetchPubmed: options?.fetchPubmed,
    fetchPmc: options?.fetchPmc,
    fetchImplProvided: Boolean(options?.fetchImpl),
  };

  if (options?.uploadedText?.trim()) {
    const body = options.uploadedText.replace(/\s+/g, " ").trim().slice(0, 120_000);
    const status = classifyIntakeUploadedSourceText(body);
    const via = options.uploadedVia ?? "upload";
    const cacheTitle = await resolveIntakeSourceCacheTitle(url, fetchImpl, deadline, labelOpts);
    logIntakeSourceCheck(status, via, url);
    return {
      entry: entryWithTitle({ url, status, via, charCount: body.length, checkedAt }, cacheTitle),
      text: status === "readable_full" ? body : null,
      needsPdf: false,
    };
  }

  let text: string | null = null;
  let status: IntakeSourceCheckStatus = "unreadable";
  let via: IntakeSourceCheckVia = "direct";

  const [direct, cacheTitle] = await Promise.all([
    loadWithBudget(url, deadline, fetchImpl),
    resolveIntakeSourceCacheTitle(url, fetchImpl, deadline, labelOpts),
  ]);
  status = directLoadStatus(url, direct);
  if (status === "readable_full" && direct) {
    text = direct;
    logIntakeSourceCheck(status, via, url);
    return {
      entry: entryWithTitle({ url, status, via, charCount: direct.length, checkedAt }, cacheTitle),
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
          entry: entryWithTitle({ url, status, via, charCount: oaText.length, checkedAt }, cacheTitle),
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
    entry: entryWithTitle(
      { url, status, via, charCount: (text ?? partial).length, checkedAt },
      cacheTitle,
    ),
    text: status === "readable_full" ? text : status === "abstract_only" ? text ?? partial : null,
    needsPdf: status !== "readable_full",
  };
}

export async function runIntakeSourceChecksInParallel(
  items: { url: string }[],
  options?: { fetchImpl?: FetchImpl; budgetMs?: number },
): Promise<IntakeSourceCheckResult[]> {
  return Promise.all(
    items.map((item) =>
      runIntakeSourceCheckForUrl(item.url, {
        fetchImpl: options?.fetchImpl,
        budgetMs: options?.budgetMs,
      }),
    ),
  );
}