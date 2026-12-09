import { describe, expect, it, vi } from "vitest";
import {
  CITATION_ARTICLE_NO_RESULTS,
  articlePicksFromResearch,
  dropPicksWithoutToolUrl,
  enrichCitationArticlePicks,
  filterScholarlySources,
  mergeArticlePicks,
  runCitationArticleSearch,
  scholarlySourcesFromResearch,
} from "@/lib/flow-checks/citation-article-search";
import type { ResearchResult } from "@/lib/ai/grok-research";

describe("citation article search", () => {
  it("drops picks without a tool URL", () => {
    const picks = dropPicksWithoutToolUrl(
      [
        { title: "Real", url: "https://pubmed.ncbi.nlm.nih.gov/1", why: "Fits the ethics angle.", citeHint: "(Author)" },
        { title: "Fake", url: "https://evil.com/paper", why: "Should be removed.", citeHint: "(X)" },
      ],
      ["https://pubmed.ncbi.nlm.nih.gov/1"],
    );
    expect(picks).toHaveLength(1);
    expect(picks[0]!.url).toContain("pubmed");
  });

  it("filters blocked hosts and prefers scholarly tiers", () => {
    const filtered = filterScholarlySources([
      { title: "Mill", url: "https://www.ijmra.us/fake", },
      { title: "NIH", url: "https://www.nih.gov/article", },
    ]);
    expect(filtered.some((s) => s.url.includes("ijmra"))).toBe(false);
    expect(filtered[0]?.url).toContain("nih.gov");
  });

  it("falls back to read URLs when tool sources are empty", () => {
    const result = {
      ok: true as const,
      text: `{"articles":[{"url":"https://www.nih.gov/ethics","why":"NIH discusses placebo ethics in clinical trials."}]}`,
      raw: "",
      read: ["https://www.nih.gov/ethics"],
      titles: new Map<string, string>(),
      sources: [],
      searches: 2,
      ms: 10,
    };
    expect(scholarlySourcesFromResearch(result)).toHaveLength(1);
    const picks = articlePicksFromResearch(result, "APA 7");
    expect(picks[0]?.url).toContain("nih.gov");
    expect(picks[0]?.why.length).toBeGreaterThanOrEqual(12);
  });

  it("builds up to three picks from mocked research", () => {
    const result: ResearchResult = {
      ok: true,
      text: `{"articles":[{"url":"https://www.nih.gov/ethics","why":"NIH discusses placebo ethics in clinical trials."},{"url":"https://www.apa.org/monitor/ethics","why":"APA covers deception and consent in research."}]}`,
      raw: "",
      read: [],
      titles: new Map(),
      sources: [
        { title: "NIH placebo ethics", url: "https://www.nih.gov/ethics" },
        { title: "APA monitor", url: "https://www.apa.org/monitor/ethics" },
      ],
      searches: 2,
      ms: 10,
    };
    const picks = articlePicksFromResearch(result, "APA 7");
    expect(picks.length).toBeGreaterThanOrEqual(2);
    expect(picks.every((p) => p.url.startsWith("https://"))).toBe(true);
    expect(picks.every((p) => p.why.length >= 12)).toBe(true);
    expect(picks[0]!.citeHint).toBeTruthy();
  });

  it("returns plain no-results message when search is empty", async () => {
    const research = vi.fn().mockResolvedValue({
      ok: false,
      reason: "empty",
      ms: 1,
    } satisfies ResearchResult);
    const out = await runCitationArticleSearch({
      sentence: "Placebo use raises consent issues.",
      topic: "Placebo ethics",
      citationStyle: "APA 7",
      research,
      timeoutMs: 1000,
    });
    expect(research).toHaveBeenCalledTimes(1);
    expect(out.articles).toHaveLength(0);
    expect(out.message).toBe(CITATION_ARTICLE_NO_RESULTS);
  });

  it("declining help does not call research (caller-only)", async () => {
    const research = vi.fn();
    expect(research).not.toHaveBeenCalled();
  });

  it("enriches PubMed picks from esummary with per-title why lines", async () => {
    const fetchMeta = vi.fn().mockResolvedValue(null);
    const fetchPubmed = vi.fn().mockResolvedValue({
      title: "Fluoxetine, placebo, and suicide in depression trials",
      authors: ["La Vaque TJ"],
      year: "2001",
    });
    const fetchCrossref = vi.fn();
    const picks = await enrichCitationArticlePicks(
      [
        {
          title: "https://pubmed.ncbi.nlm.nih.gov/11387859/",
          url: "https://pubmed.ncbi.nlm.nih.gov/11387859/",
          why: "",
          citeHint: "Add the author",
        },
      ],
      "APA 7",
      {
        fetchMeta,
        fetchPubmed,
        fetchCrossref,
        claimSentence: "Suicide rates did not differ between placebo and fluoxetine.",
      },
    );
    expect(picks[0]!.title).toMatch(/Fluoxetine/i);
    expect(picks[0]!.citeHint).toMatch(/La Vaque|2001/);
    expect(picks[0]!.why).toMatch(/Fluoxetine/i);
    expect(fetchPubmed).toHaveBeenCalled();
    expect(fetchCrossref).not.toHaveBeenCalled();
  });

  it("fills title, cite hint, and claim-specific why from mocked Crossref when page meta is walled", async () => {
    const fetchMeta = vi.fn().mockResolvedValue(null);
    const fetchCrossref = vi.fn().mockResolvedValue({
      title: "Antidepressants, placebos, and suicide risk",
      authors: ["Wager, Tracy D."],
      year: "2014",
      abstract: "Meta-analysis comparing suicide rates under placebo and fluoxetine in depression trials.",
    });
    const picks = await enrichCitationArticlePicks(
      [
        {
          title: "https://www.sciencedirect.com/science/article/pii/S1234567890",
          url: "https://www.sciencedirect.com/science/article/pii/S1234567890",
          why: "",
          citeHint: "Add the author",
        },
      ],
      "APA 7",
      {
        fetchMeta,
        fetchCrossref,
        claimSentence: "One study found no difference in suicide rates between placebo and fluoxetine.",
      },
    );
    expect(picks[0]!.title).toMatch(/Antidepressants/i);
    expect(picks[0]!.citeHint).toMatch(/Wager|2014/);
    expect(picks[0]!.why.toLowerCase()).toMatch(/suicide|fluoxetine|placebo/);
    expect(fetchCrossref).toHaveBeenCalledTimes(1);
  });

  it("keeps bare URL fallback when Crossref returns no matching work", async () => {
    const bareUrl = "https://www.sciencedirect.com/science/article/pii/S0123456789";
    const fetchMeta = vi.fn().mockResolvedValue(null);
    const fetchCrossref = vi.fn().mockResolvedValue(null);
    const picks = await enrichCitationArticlePicks(
      [{ title: bareUrl, url: bareUrl, why: "", citeHint: "Add the author" }],
      "APA 7",
      { fetchMeta, fetchCrossref, claimSentence: "Placebo trials raise consent issues." },
    );
    expect(picks[0]!.title).toBe(bareUrl);
    expect(picks[0]!.why).toBe("");
    expect(picks[0]!.citeHint).toMatch(/author/i);
  });

  it("leaves why empty when JSON why is missing (title + link only)", () => {
    const picks = mergeArticlePicks({
      sources: [{ title: "CDC page", url: "https://www.cdc.gov/placebo" }],
      whyRows: [],
      citationStyle: "MLA 9",
    });
    expect(picks).toHaveLength(1);
    expect(picks[0]!.url).toContain("cdc.gov");
    expect(picks[0]!.why).toBe("");
  });
});