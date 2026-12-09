import { describe, expect, it, vi } from "vitest";
import { enrichCitationArticlePicks } from "@/lib/flow-checks/citation-article-search";
import {
  isCitationInterstitialTitle,
  scholarlyArticleTitleOrNull,
} from "@/lib/flow-checks/citation-interstitial-title";
import { parseCitationPageMetaFromHtml } from "@/lib/flow-checks/citation-page-meta";

describe("citation interstitial titles", () => {
  it("detects bot-wall and CDN page titles", () => {
    expect(isCitationInterstitialTitle("Client Challenge")).toBe(true);
    expect(isCitationInterstitialTitle("Just a moment...")).toBe(true);
    expect(isCitationInterstitialTitle("Verify you are human")).toBe(true);
    expect(isCitationInterstitialTitle("Checking your browser")).toBe(true);
    expect(isCitationInterstitialTitle("Please wait")).toBe(true);
    expect(isCitationInterstitialTitle("One moment, please")).toBe(true);
    expect(isCitationInterstitialTitle("DDoS protection by Cloudflare")).toBe(true);
    expect(isCitationInterstitialTitle("Request unsuccessful")).toBe(true);
    expect(isCitationInterstitialTitle("Pardon our interruption")).toBe(true);
    expect(isCitationInterstitialTitle("Bot verification")).toBe(true);
    expect(isCitationInterstitialTitle("Complete the CAPTCHA")).toBe(true);
    expect(scholarlyArticleTitleOrNull("Access Denied")).toBeNull();
    expect(scholarlyArticleTitleOrNull("Real article on placebo ethics")).toMatch(/placebo/i);
  });

  it("drops interstitial page-meta titles from parsed HTML", () => {
    const html = `<html><head><title>Client Challenge</title><meta property="og:title" content="Client Challenge" /></head></html>`;
    expect(parseCitationPageMetaFromHtml(html).title).toBeNull();
  });

  it("falls back to Crossref title when page meta is a wall, or drops the pick", async () => {
    const fetchMeta = vi.fn().mockResolvedValue({
      title: "Just a moment...",
      authors: [],
      year: null,
    });
    const fetchCrossref = vi.fn().mockResolvedValue({
      title: "Placebo use in psychiatric trials",
      authors: ["Smith, A."],
      year: "2018",
      abstract: null,
    });
    const picks = await enrichCitationArticlePicks(
      [
        {
          title: "Client Challenge",
          url: "https://www.jstor.org/stable/12345",
          why: "",
          citeHint: "Add the author",
        },
      ],
      "APA 7",
      { fetchMeta, fetchCrossref, claimSentence: "Placebo trials need clear consent." },
    );
    expect(picks).toHaveLength(1);
    expect(picks[0]!.title).toMatch(/Placebo use in psychiatric trials/i);
    const dropped = await enrichCitationArticlePicks(
      [
        {
          title: "Attention Required",
          url: "https://www.jstor.org/stable/99999",
          why: "",
          citeHint: "Add the author",
        },
      ],
      "APA 7",
      {
        fetchMeta,
        fetchCrossref: vi.fn().mockResolvedValue(null),
        claimSentence: "Placebo trials need clear consent.",
      },
    );
    expect(dropped).toHaveLength(0);
  });
});