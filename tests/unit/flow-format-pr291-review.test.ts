import { describe, expect, it } from "vitest";
import { applyReadingsToSections, bibliographyLine, buildFlowFormattingResult } from "@/lib/flow-checks/formatting";
import { backfillReadingsFromContext, readingAppearsInDraftProse } from "@/lib/flow-checks/reading-backfill";
import { apaReferenceLead, mlaWorksCitedAuthor } from "@/lib/flow-checks/reading-details";
import {
  messageHasSourceCue,
  readingsFromSourcesMessage,
  readingsMentionedInStudentText,
} from "@/lib/stage1/source-capture";

const paperAReadings = [
  {
    title: "Are Placebo-Controlled Studies Ethical in Psychiatric Research",
    author: "Eric Cadesky",
    year: "2001",
  },
  {
    title: "The Ethical Use of Placebo Controls in Clinical Research: The Declaration of Helsinki.",
    author: "T. J. La Vaque and T. Rossiter",
    year: "2001",
    url: "https://pubmed.ncbi.nlm.nih.gov/11387859/",
  },
  { title: "Cruel and unusual treatment." },
];

const cadeskyBody =
  "Placebo controlled trials in psychiatry must respect autonomy and informed consent for participants in depression studies.";
const helsinkiBody =
  "When a proven treatment already exists researchers should compare a new therapy against that treatment instead of against a sham control.";

describe("PR review item 1 — overlap must not cite topic framing", () => {
  it("does not cite placebo intro/conclusion framing when only topic words overlap", () => {
    const texts = new Map([
      [paperAReadings[0]!.title, cadeskyBody],
      [paperAReadings[1]!.title, helsinkiBody],
    ]);
    const { drafts: intro } = applyReadingsToSections({
      sections: [{ key: "intro", title: "Introduction", status: "confirmed" }],
      drafts: {
        intro: "Placebo trials in depression research raise a hard question about fairness to patients.",
      },
      readings: paperAReadings,
      citationStyle: "APA 7",
      sourceTexts: texts,
    });
    expect(intro.intro).not.toMatch(/\(Cadesky/);

    const { drafts: concl } = applyReadingsToSections({
      sections: [{ key: "conclusion", title: "Conclusion", status: "confirmed" }],
      drafts: {
        conclusion: "Placebo trials in depression can be fair when people are informed and kept safe.",
      },
      readings: paperAReadings,
      citationStyle: "APA 7",
      sourceTexts: texts,
    });
    expect(concl.conclusion).not.toMatch(/\(Cadesky/);
  });
});

describe("PR review item 2 — sham comparison claim in A", () => {
  it("cites or flags the proven-treatment/sham sentence", () => {
    const body = [
      'The paper "The Ethical Use of Placebo Controls in Clinical Research: The Declaration of Helsinki" says placebo or sham controls are still acceptable when no effective treatment is available.',
      "If a proven treatment already exists, researchers should compare a new therapy against that treatment instead of against a sham.",
    ].join(" ");
    const { drafts, inserted, uncertain } = applyReadingsToSections({
      sections: [{ key: "body1", title: "Body", status: "confirmed" }],
      drafts: { body1: body },
      readings: paperAReadings,
      citationStyle: "APA 7",
      sourceTexts: new Map([[paperAReadings[1]!.title, helsinkiBody]]),
    });
    const cited =
      drafts.body1!.includes("(La Vaque") ||
      drafts.body1!.includes("(Vaque") ||
      inserted.length >= 2;
    const flagged = uncertain.some((u) => /proven treatment/i.test(u.sentence));
    expect(cited || flagged).toBe(true);
  });
});

describe("PR review items 3–4 — capture regressions", () => {
  it("ignores casual chat that contains and", () => {
    expect(messageHasSourceCue("I want to write about how Thoreau and King inspired later protests.")).toBe(false);
    expect(readingsMentionedInStudentText("Looks good, the topic is fine and I think I can start writing now.")).toEqual([]);
  });

  it("parses two APA lines without splitting La Vaque and Rossiter", () => {
    const text =
      '"Are Placebo-Controlled Studies Ethical in Psychiatric Research" by Eric Cadesky, 2001, McGill Journal of Medicine. https://mjm.mcgill.ca/article/view/764\n"The Ethical Use of Placebo Controls in Clinical Research: The Declaration of Helsinki" by T. J. La Vaque and T. Rossiter, 2001. https://pubmed.ncbi.nlm.nih.gov/11387859/';
    const rows = readingsFromSourcesMessage(text);
    expect(rows).toHaveLength(2);
    expect(rows[1]?.author).toMatch(/Rossiter/);
    expect(rows[1]?.author).toMatch(/La Vaque/);
    expect(rows[1]?.title).not.toMatch(/^T\. Rossiter/);
  });
});

describe("PR review item 5 — backfill A", () => {
  it("fills Helsinki period title and drops url-only duplicate title", () => {
    const chat =
      '"The Ethical Use of Placebo Controls in Clinical Research: The Declaration of Helsinki" by T. J. La Vaque and T. Rossiter, 2001. https://pubmed.ncbi.nlm.nih.gov/11387859/';
    const out = backfillReadingsFromContext({
      readings: [
        { title: "The Ethical Use of Placebo Controls in Clinical Research: The Declaration of Helsinki." },
        { title: "https://pubmed.ncbi.nlm.nih.gov/11387859/", url: "https://pubmed.ncbi.nlm.nih.gov/11387859/" },
      ],
      confirmTurns: [{ role: "student", text: chat }],
    });
    expect(out).toHaveLength(1);
    expect(out[0]?.author).toMatch(/Rossiter/);
    expect(out[0]?.year).toBe("2001");
    expect(out[0]?.url).toMatch(/pubmed/);
  });

  it("does not list unused assignment readings as missing details", () => {
    const result = buildFlowFormattingResult({
      title: "Paper",
      citationStyle: "APA 7",
      sections: [{ key: "body1", title: "Body", status: "confirmed" }],
      drafts: { body1: "Cadesky also says that informed consent matters." },
      readings: paperAReadings,
    });
    expect(result.missingDetails).not.toContain("Cruel and unusual treatment.");
    expect(readingAppearsInDraftProse("Cruel and unusual treatment.", { body1: "Cadesky also says." })).toBe(false);
  });
});

describe("PR review item 6 — reference lines", () => {
  it("keeps Library of Congress and APA two-author order", () => {
    expect(mlaWorksCitedAuthor("Library of Congress")).toBe("Library of Congress");
    expect(apaReferenceLead("T. J. La Vaque and T. Rossiter")).toBe("La Vaque, T. J., & Rossiter, T.");
    const line = bibliographyLine(
      {
        title: "The Ethical Use of Placebo Controls in Clinical Research: The Declaration of Helsinki",
        author: "T. J. La Vaque and T. Rossiter",
        year: "2001",
      },
      "APA 7",
      { forExport: true },
    );
    expect(line.line).toMatch(/La Vaque, T\. J\., & Rossiter, T\. \(2001\)/);
  });
});

describe("PR review item 7 — C intro not uncertain", () => {
  it("skips It was short framing for uncertain list", () => {
    const { uncertain } = applyReadingsToSections({
      sections: [{ key: "intro", title: "Introduction", status: "confirmed" }],
      drafts: {
        intro:
          "The Gettysburg Address is one of the most famous speeches in American history. It was short, but it explained what the Civil War was really about.",
      },
      readings: [
        { title: "Gettysburg Address", author: "Abraham Lincoln", year: "1863" },
        { title: "Gettysburg Address: Online Exhibition", author: "Library of Congress" },
      ],
      citationStyle: "MLA 9",
    });
    expect(uncertain.some((u) => /It was short/i.test(u.sentence))).toBe(false);
  });
});