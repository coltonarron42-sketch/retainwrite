// SOP: coaching only, never generate submission text

import {
  RESEARCH_SEARCH_CALLS,
  grokResearch,
  type ResearchResult,
  type ResearchSource,
} from "@/lib/ai/grok-research";
import { isDiscoveryHost, passes, sourcePlace, sourcePlaceRank } from "@/lib/coach/source-quality";
import { inTextCitationForReading } from "@/lib/flow-checks/citation-claims";
import {
  articleWhyFromCrossrefMeta,
  fetchCrossrefMetadataForUrl,
  pageMetaLooksLikeUrlOnly,
} from "@/lib/flow-checks/citation-crossref";
import {
  fetchCitationPageMeta,
  surnameFromCitationAuthor,
  type CitationPageMeta,
} from "@/lib/flow-checks/citation-page-meta";
import { scholarlyArticleTitleOrNull } from "@/lib/flow-checks/citation-interstitial-title";
import {
  fetchPmcCitationMeta,
  fetchPubMedCitationMeta,
  pmcNumericIdFromCitationUrl,
  pubmedIdFromCitationUrl,
} from "@/lib/flow-checks/citation-pubmed-meta";
import { normalizeSavedReading } from "@/lib/flow-checks/reading-details";

export type CitationArticlePick = {
  title: string;
  url: string;
  why: string;
  citeHint: string;
};

export const CITATION_ARTICLE_NO_RESULTS =
  "I couldn't find scholarly articles with real links for that claim. Try your library database or a source you already have.";

export const CITATION_ARTICLE_HELP_PROMPT = "Want help locating a passage?";

export type GrokResearchFn = typeof grokResearch;

const URL_IN_JSON = /https?:\/\/[^\s"'<>]+/g;

function parseWhyJson(text: string, allowed: Set<string>): { url: string; why: string }[] {
  const out: { url: string; why: string }[] = [];
  const blob = text.trim();
  const fence = blob.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1] ?? blob;
  try {
    const parsed = JSON.parse(fence) as { articles?: unknown; picks?: unknown };
    const rows: unknown[] = Array.isArray(parsed.articles)
      ? parsed.articles
      : Array.isArray(parsed.picks)
        ? parsed.picks
        : [];
    for (const row of rows) {
      if (!row || typeof row !== "object") continue;
      const url = String((row as { url?: string }).url ?? "").trim();
      const why = String((row as { why?: string; reason?: string }).why ?? (row as { reason?: string }).reason ?? "")
        .replace(/\s+/g, " ")
        .trim();
      if (!allowed.has(url) || why.length < 12 || why.length > 220) continue;
      out.push({ url, why });
    }
  } catch {
    /* fall through */
  }
  if (out.length) return out.slice(0, 3);
  for (const url of [...allowed]) {
    const esc = url.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const m = blob.match(new RegExp(`${esc}[^\\n]{0,80}?[—-]\\s*([^\\n.!?]{12,200})`, "i"));
    if (m) out.push({ url, why: m[1]!.trim() });
  }
  return out.slice(0, 3);
}

export function filterScholarlySources(sources: ResearchSource[]): ResearchSource[] {
  return sources
    .filter((s) => /^https?:\/\//i.test(s.url) && passes(s.url) && !isDiscoveryHost(s.url))
    .sort((a, b) => sourcePlaceRank(sourcePlace(b.url)) - sourcePlaceRank(sourcePlace(a.url)));
}

function titleForReadUrl(url: string, titles: Map<string, string>): string {
  const fromMap = titles.get(url);
  if (fromMap?.trim()) return fromMap.trim().slice(0, 140);
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** Tool citations first; fall back to read URLs that pass source-quality rules. */
export function scholarlySourcesFromResearch(result: ResearchResult): ResearchSource[] {
  if (!result.ok) return [];
  const fromSources = filterScholarlySources(result.sources);
  if (fromSources.length) return fromSources;
  const readUrls = result.read.filter((url) => /^https?:\/\//i.test(url) && passes(url) && !isDiscoveryHost(url));
  const unique = [...new Set(readUrls)];
  return unique
    .map((url) => ({ url, title: titleForReadUrl(url, result.titles) }))
    .sort((a, b) => sourcePlaceRank(sourcePlace(b.url)) - sourcePlaceRank(sourcePlace(a.url)));
}

export function citeHintFromPageMeta(meta: CitationPageMeta, citationStyle: string | null): string {
  const surnames = meta.authors.map(surnameFromCitationAuthor).filter(Boolean);
  if (!surnames.length) return "Add the author and publication year from the article when you cite it.";
  const style = (citationStyle ?? "APA").toUpperCase();
  if (style.includes("MLA")) {
    if (surnames.length === 1) return `(${surnames[0]})`;
    if (surnames.length === 2) return `(${surnames[0]} and ${surnames[1]})`;
    return `(${surnames[0]} et al.)`;
  }
  if (!meta.year) return "Add the author and publication year from the article when you cite it.";
  if (surnames.length === 1) return `(${surnames[0]}, ${meta.year})`;
  if (surnames.length === 2) return `(${surnames[0]} & ${surnames[1]}, ${meta.year})`;
  return `(${surnames[0]} et al., ${meta.year})`;
}

export function citeHintForArticleTitle(title: string, citationStyle: string | null, meta?: CitationPageMeta | null): string {
  if (meta?.authors.length) return citeHintFromPageMeta(meta, citationStyle);
  const reading = normalizeSavedReading({ title: title.replace(/\s+/g, " ").trim(), author: meta?.authors[0], year: meta?.year ?? undefined });
  const hint = inTextCitationForReading(reading, citationStyle);
  if (hint && !/^https?:\/\//i.test(hint)) return hint;
  return "Add the author and publication year from the article when you cite it.";
}

/** Per-article why from a verified title (not shared generic copy). */
export function articleWhyFromPickTitle(title: string, claimSentence: string): string {
  const clean = title.replace(/\s+/g, " ").trim();
  if (!clean || /^https?:\/\//i.test(clean)) return "";
  const shortTitle = clean.length > 110 ? `${clean.slice(0, 107)}…` : clean;
  const claim = claimSentence.replace(/\s+/g, " ").trim();
  if (!claim) return `This article: “${shortTitle}”.`;
  const snippet = claim.length > 80 ? `${claim.slice(0, 77)}…` : claim;
  return `“${shortTitle}” might speak to: ${snippet}`;
}

export function mergeArticlePicks(input: {
  sources: ResearchSource[];
  whyRows: { url: string; why: string }[];
  citationStyle: string | null;
}): CitationArticlePick[] {
  const whyByUrl = new Map(input.whyRows.map((row) => [row.url, row.why]));
  return filterScholarlySources(input.sources)
    .slice(0, 3)
    .map((src) => {
      const rawTitle = src.title.replace(/\s+/g, " ").trim();
      const title = scholarlyArticleTitleOrNull(rawTitle) ?? src.url;
      return {
        title,
        url: src.url,
        why: whyByUrl.get(src.url) ?? "",
        citeHint: citeHintForArticleTitle(title, input.citationStyle),
      };
    });
}

export async function enrichCitationArticlePicks(
  picks: CitationArticlePick[],
  citationStyle: string | null,
  options?: {
    fetchMeta?: typeof fetchCitationPageMeta;
    fetchCrossref?: typeof fetchCrossrefMetadataForUrl;
    fetchPubmed?: typeof fetchPubMedCitationMeta;
    fetchPmc?: typeof fetchPmcCitationMeta;
    timeoutMs?: number;
    claimSentence?: string;
  },
): Promise<CitationArticlePick[]> {
  const fetchMeta = options?.fetchMeta ?? fetchCitationPageMeta;
  const fetchCrossref = options?.fetchCrossref ?? fetchCrossrefMetadataForUrl;
  const fetchPubmed = options?.fetchPubmed ?? fetchPubMedCitationMeta;
  const fetchPmc = options?.fetchPmc ?? fetchPmcCitationMeta;
  const budgetMs = options?.timeoutMs ?? 4_500;
  const perPickMs = Math.max(2_500, Math.floor(budgetMs / Math.max(picks.length, 1)));
  const claimSentence = options?.claimSentence?.replace(/\s+/g, " ").trim() ?? "";

  const enriched = await Promise.all(
    picks.map(async (pick) => {
      const pageMeta = await fetchMeta(pick.url, perPickMs);
      let meta: CitationPageMeta | null = pageMeta;
      let crossref = null as Awaited<ReturnType<typeof fetchCrossrefMetadataForUrl>> | null;
      let ncbiMeta: CitationPageMeta | null = null;
      const pmcId = pmcNumericIdFromCitationUrl(pick.url);
      const pmid = pubmedIdFromCitationUrl(pick.url);
      if (pmcId) {
        ncbiMeta = await fetchPmc(pick.url, { timeoutMs: perPickMs });
        if (scholarlyArticleTitleOrNull(ncbiMeta?.title)) meta = ncbiMeta;
      } else if (pmid) {
        ncbiMeta = await fetchPubmed(pick.url, { timeoutMs: perPickMs });
        if (scholarlyArticleTitleOrNull(ncbiMeta?.title)) meta = ncbiMeta;
      } else {
        const pageTitleOk = scholarlyArticleTitleOrNull(pageMeta?.title);
        if (pageTitleOk && pageMeta) {
          meta = { ...pageMeta, title: pageTitleOk };
        } else if (pageMeta) {
          meta = { ...pageMeta, title: null };
        }
        const needsCrossref = !pageTitleOk || pageMetaLooksLikeUrlOnly(pageMeta, pick.title);
        if (needsCrossref) {
          crossref = await fetchCrossref(pick.url, { timeoutMs: perPickMs });
          if (crossref && scholarlyArticleTitleOrNull(crossref.title)) {
            meta = { title: crossref.title, authors: crossref.authors, year: crossref.year };
          }
        }
      }
      const title =
        scholarlyArticleTitleOrNull(ncbiMeta?.title) ??
        scholarlyArticleTitleOrNull(crossref?.title) ??
        scholarlyArticleTitleOrNull(meta?.title) ??
        scholarlyArticleTitleOrNull(pick.title);
      if (!title) return null;
      const hintMeta: CitationPageMeta = {
        title,
        authors: meta?.authors ?? ncbiMeta?.authors ?? crossref?.authors ?? [],
        year: meta?.year ?? ncbiMeta?.year ?? crossref?.year ?? null,
      };
      let why = pick.why.trim();
      if (!why && claimSentence) {
        if (crossref && scholarlyArticleTitleOrNull(crossref.title)) {
          why = articleWhyFromCrossrefMeta(claimSentence, crossref);
        } else if (hintMeta.title) {
          why = articleWhyFromCrossrefMeta(claimSentence, { ...hintMeta, abstract: null });
        }
      }
      if (!why && hintMeta.title) {
        why = articleWhyFromPickTitle(hintMeta.title, claimSentence);
      }
      return {
        ...pick,
        title,
        why: why.slice(0, 220),
        citeHint: citeHintForArticleTitle(title, citationStyle, hintMeta),
      };
    }),
  );
  return enriched.filter((row): row is CitationArticlePick => row !== null);
}

export function articlePicksFromResearch(
  result: ResearchResult,
  citationStyle: string | null,
): CitationArticlePick[] {
  if (!result.ok) return [];
  const allowed = scholarlySourcesFromResearch(result);
  if (!allowed.length) return [];
  const allowedUrls = new Set(allowed.map((s) => s.url));
  const whyRows = parseWhyJson(result.text ?? result.raw, allowedUrls);
  return mergeArticlePicks({ sources: allowed, whyRows, citationStyle });
}

export async function runCitationArticleSearch(input: {
  sentence: string;
  topic: string;
  citationStyle: string | null;
  research?: GrokResearchFn;
  timeoutMs?: number;
}): Promise<{ articles: CitationArticlePick[]; message: string | null }> {
  const research = input.research ?? grokResearch;
  const sentence = input.sentence.replace(/\s+/g, " ").trim().slice(0, 500);
  const topic = input.topic.replace(/\s+/g, " ").trim().slice(0, 400);
  const system = `You help a student find real scholarly articles to cite (coaching only; never write their paper sentence).
Search the web for peer-reviewed or institutional sources that could support the flagged claim.
End with ONLY a JSON object: {"articles":[{"url":"https://...","why":"one plain sentence on why it fits the claim"}]}.
Use at most 3 articles. Each why must be specific to that url's topic — do not reuse the same sentence for two urls.
Every url MUST be a real https URL from your search results — never invent links, titles, authors, years, or quotes.`;
  const user = JSON.stringify({
    paperTopic: topic || "the assignment topic",
    claimSentence: sentence,
    task: "Find 1-3 scholarly sources that could support this claim; explain briefly why each fits.",
  });
  const r = await research({
    system,
    user,
    effort: "low",
    search: true,
    maxSearches: RESEARCH_SEARCH_CALLS,
    timeoutMs: input.timeoutMs ?? 25_000,
    topic: topic || sentence.slice(0, 80),
  });
  const sourceCount = r.ok ? r.sources.length : 0;
  const readCount = r.ok ? r.read.length : (r.read?.length ?? 0);
  if (r.ok) {
    console.warn(`[citation-article-search] research ok sources=${sourceCount} read=${readCount}`);
  } else {
    console.warn(`[citation-article-search] research failed: ${r.reason} sources=${sourceCount} read=${readCount}`);
  }
  let articles = articlePicksFromResearch(r, input.citationStyle);
  if (r.ok) {
    articles = dropPicksWithoutToolUrl(articles, [
      ...r.sources.map((s) => s.url),
      ...r.read,
      ...urlsMentionedInResearch(r),
    ]);
  }
  if (articles.length) {
    articles = await enrichCitationArticlePicks(articles, input.citationStyle, {
      claimSentence: sentence,
      timeoutMs: 4_000,
    });
  }
  if (!articles.length) {
    return { articles: [], message: CITATION_ARTICLE_NO_RESULTS };
  }
  const teach =
    "Here are real pages you can check — read them yourself and put the idea in your own words; I won't add anything to your draft.";
  return { articles, message: teach };
}

/** Drop any pick whose url was not present in tool output. */
export function dropPicksWithoutToolUrl(picks: CitationArticlePick[], toolUrls: string[]): CitationArticlePick[] {
  const allowed = new Set(toolUrls.filter((u) => /^https?:\/\//i.test(u)));
  return picks.filter((p) => allowed.has(p.url));
}

export function urlsMentionedInResearch(result: ResearchResult): string[] {
  if (!result.ok) return [];
  const extra = (result.text ?? "").match(URL_IN_JSON) ?? [];
  return [...new Set([...result.sources.map((s) => s.url), ...extra])];
}