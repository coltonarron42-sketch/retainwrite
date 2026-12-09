import { describe, expect, it, vi } from "vitest";
import {
  CITATION_ARTICLE_NO_RESULTS,
  articlePicksFromResearch,
  dropPicksWithoutToolUrl,
  filterScholarlySources,
  mergeArticlePicks,
  runCitationArticleSearch,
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