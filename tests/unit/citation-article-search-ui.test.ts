import { describe, expect, it } from "vitest";
import { clientFlagView, shouldRenderCitationArticleSearchPanel } from "@/lib/flow-checks/progress";
import type { FlowFlag, LocatedSentence } from "@/lib/flow-checks/types";
import {
  appendCitationArticleSearchStamp,
  citationArticleSearchAllowed,
  countRecentCitationArticleSearches,
} from "@/lib/flow-checks/citation-article-rate-limit";

describe("citation article search UI mapping", () => {
  const sentences: LocatedSentence[] = [
    {
      globalIndex: 0,
      sectionKey: "body1",
      sectionTitle: "Body",
      sectionKind: "body",
      sentenceIndex: 0,
      text: "One large depression study found no difference in suicide rates between people given a placebo and people given fluoxetine.",
    },
  ];

  it("shows article search for snippet-bearing citation_claim even without Want help copy", () => {
    const flag: FlowFlag = {
      id: "citation_claim:body1:0",
      type: "citation_claim",
      sectionKey: "body1",
      sentenceIndex: 0,
      reason:
        "That's a good place for a citation from Are Placebo-Controlled Studies Ethical in Psychiatric Research — something like (Cadesky, 2001) could work.",
      conceptExample:
        '"no difference in suicide rate was found between a group given a placebo and a group given fluoxetine."',
    };
    const view = clientFlagView(flag, sentences);
    expect(view.exampleSentence?.startsWith('"')).toBe(true);
    expect(view.suggestion?.includes("Want help")).toBe(false);
    expect(shouldRenderCitationArticleSearchPanel(view)).toBe(true);
  });

  it("shows article search for citation_count flags", () => {
    const flag: FlowFlag = {
      id: "citation_count:paper:citations",
      type: "citation_count",
      sectionKey: "body1",
      sentenceIndex: 0,
      reason: "The assignment asks for at least 5 in-text citations, and I count 3 in your draft so far.",
    };
    const view = clientFlagView(flag, sentences);
    expect(shouldRenderCitationArticleSearchPanel(view)).toBe(true);
  });
});

describe("citation article search rate limit", () => {
  it("allows up to five searches per hour per paper", () => {
    const now = Date.now();
    let raw: string | null = null;
    for (let i = 0; i < 5; i++) {
      expect(citationArticleSearchAllowed(raw, now)).toBe(true);
      raw = appendCitationArticleSearchStamp(raw, now + i);
    }
    expect(citationArticleSearchAllowed(raw, now)).toBe(false);
    expect(countRecentCitationArticleSearches(raw, now)).toBe(5);
  });
});