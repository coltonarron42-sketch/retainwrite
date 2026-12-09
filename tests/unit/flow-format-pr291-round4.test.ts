import { describe, expect, it } from "vitest";
import { applyReadingsToSections, bibliographyLine, buildFlowFormattingResult } from "@/lib/flow-checks/formatting";
import { apaReferenceLead } from "@/lib/flow-checks/reading-details";
import { cleanCapturedAuthor } from "@/lib/stage1/author-cleanup";
import { readingsFromSourcesMessage } from "@/lib/stage1/source-capture";

const thoreauKingLine =
  "Civil Disobedience by Henry David Thoreau, 1849, https://www.gutenberg.org/ebooks/71 and Letter from Birmingham Jail by Martin Luther King Jr., 1963, https://www.africa.upenn.edu/Articles_Gen/mlk_ltr.htm";

describe("item 1 — author year not swallowed", () => {
  it("parses Thoreau/King without year in author", () => {
    const rows = readingsFromSourcesMessage(thoreauKingLine);
    expect(rows[0]?.author).toBe("Henry David Thoreau");
    expect(rows[0]?.year).toBe("1849");
    expect(cleanCapturedAuthor("Henry David Thoreau, 1849")).toBe("Henry David Thoreau");
  });

  it("formats MLA in-text without empty parentheses", () => {
    const readings = readingsFromSourcesMessage(thoreauKingLine).map((r) => ({
      title: r.title!,
      author: r.author,
      year: r.year,
    }));
    const body =
      'In "Civil Disobedience" Thoreau asks whether people should keep obeying unjust laws. King writes in "Letter from Birmingham Jail" that injustice anywhere is a threat to justice everywhere.';
    const { drafts } = applyReadingsToSections({
      sections: [{ key: "body1", title: "Body", status: "confirmed" }],
      drafts: { body1: body },
      readings,
      citationStyle: "MLA 9",
    });
    expect(drafts.body1).toMatch(/\(Thoreau\)/);
    expect(drafts.body1).toMatch(/\(King\)/);
    expect(drafts.body1).not.toMatch(/\(\s*\)/);
    expect(drafts.body1).not.toMatch(/Letter from Birmingham Jail"\)/);
    const wc = bibliographyLine(readings[0]!, "MLA 9", { forExport: true });
    expect(wc.line).toMatch(/Thoreau, Henry David/);
    expect(wc.line).not.toMatch(/1849, Henry David Thoreau/);
  });
});

describe("item 3 — sham sentence evidence not Cadesky carry", () => {
  const readings = [
    {
      title: "Are Placebo-Controlled Studies Ethical in Psychiatric Research",
      author: "Eric Cadesky",
      year: "2001",
    },
    {
      title: "The Ethical Use of Placebo Controls in Clinical Research: The Declaration of Helsinki",
      author: "T. J. La Vaque and T. Rossiter",
      year: "2001",
    },
  ];
  const helsinkiBody =
    "When a proven treatment already exists, researchers should compare a new therapy against that treatment instead of against a sham control arm.";

  it("cites La Vaque or marks uncertain, never Cadesky on sham-only overlap", () => {
    const body = [
      "Cadesky also says that informed consent is how a patient autonomy gets respected.",
      "If a proven treatment already exists, researchers should compare a new therapy against that treatment instead of against a sham.",
    ].join(" ");
    const { drafts, uncertain } = applyReadingsToSections({
      sections: [{ key: "body1", title: "Body", status: "confirmed" }],
      drafts: { body1: body },
      readings,
      citationStyle: "APA 7",
      sourceTexts: new Map([[readings[1]!.title, helsinkiBody]]),
    });
    expect(drafts.body1).not.toMatch(/sham\.\s*\(Cadesky/i);
    const laVaque = /\(La Vaque[^)]*2001\)/.test(drafts.body1!);
    const flagged = uncertain.some((u) => /proven treatment/i.test(u.sentence));
    expect(laVaque || flagged).toBe(true);
  });
});

describe("item 4 — APA single-author initials", () => {
  it("prints Cadesky, E. (2001).", () => {
    expect(apaReferenceLead("Eric Cadesky")).toBe("Cadesky, E.");
    const line = bibliographyLine(
      { title: "Are Placebo-Controlled Studies Ethical in Psychiatric Research", author: "Eric Cadesky", year: "2001" },
      "APA 7",
      { forExport: true },
    );
    expect(line.line).toMatch(/Cadesky, E\. \(2001\)/);
  });
});

describe("general topic — ocean acidification", () => {
  const readings = [
    { title: "Ocean Acidification and Marine Food Webs", author: "Jane Rivera", year: "2018" },
    { title: "Coral Bleaching Under Rising CO2", author: "Samuel Ortiz", year: "2020" },
  ];

  it("cites Rivera when sentence overlaps Rivera source text only", () => {
    const riveraBody =
      "Ocean acidification weakens plankton at the base of marine food webs and threatens shell formation in larvae.";
    const ortizBody = "Coral bleaching events accelerate when sustained heat stress combines with nutrient runoff.";
    const sentence =
      "Ocean acidification weakens plankton at the base of marine food webs and threatens shell formation.";
    const { drafts } = applyReadingsToSections({
      sections: [{ key: "body1", title: "Body", status: "confirmed" }],
      drafts: { body1: sentence },
      readings,
      citationStyle: "APA 7",
      sourceTexts: new Map([
        [readings[0]!.title, riveraBody],
        [readings[1]!.title, ortizBody],
      ]),
    });
    expect(drafts.body1).toMatch(/\(Rivera, 2018\)/);
    expect(drafts.body1).not.toMatch(/Ortiz/);
  });
});

describe("sample A/B/C section text", () => {
  it("prints fixture outputs for PR evidence", () => {
    const texts = new Map([
      [
        "The Ethical Use of Placebo Controls in Clinical Research: The Declaration of Helsinki",
        "When a proven treatment already exists researchers should compare a new therapy against that treatment instead of against a sham.",
      ],
    ]);
    const a = buildFlowFormattingResult({
      title: "Position Paper",
      citationStyle: "APA 7",
      sections: [
        { key: "intro", title: "Introduction", status: "confirmed" },
        { key: "body1", title: "Body", status: "confirmed" },
        { key: "conclusion", title: "Conclusion", status: "confirmed" },
      ],
      drafts: {
        intro: "Placebo trials in depression research raise a hard question about fairness to patients.",
        body1:
          'Cadesky also says that informed consent matters. If a proven treatment already exists, researchers should compare a new therapy against that treatment instead of against a sham.',
        conclusion: "Placebo trials in depression can be fair when people are informed and kept safe.",
      },
      readings: [
        { title: "Are Placebo-Controlled Studies Ethical in Psychiatric Research", author: "Eric Cadesky", year: "2001" },
        {
          title: "The Ethical Use of Placebo Controls in Clinical Research: The Declaration of Helsinki",
          author: "T. J. La Vaque and T. Rossiter",
          year: "2001",
        },
      ],
      sourceTexts: texts,
    });
    const b = buildFlowFormattingResult({
      title: "Civil Disobedience Essay",
      citationStyle: "MLA 9",
      sections: [{ key: "body1", title: "Body", status: "confirmed" }],
      drafts: {
        body1:
          'In "Civil Disobedience" Thoreau asks whether citizens should obey every law. King writes in "Letter from Birmingham Jail" that injustice anywhere is a threat to justice everywhere.',
      },
      readings: readingsFromSourcesMessage(thoreauKingLine).map((r) => ({
        title: r.title!,
        author: r.author,
        year: r.year,
      })),
    });
    expect(a.paper.sections.map((s) => s.text).join("|")).toBeTruthy();
    expect(b.paper.sections[0]?.text).toMatch(/\(Thoreau\)/);
    const cBody = [
      "The speech says the brave soldiers had already made the field holy with their courage.",
      "It ends with the hope that government of the people, by the people, for the people, shall not perish.",
      'The Library of Congress exhibition "Gettysburg Address: Online Exhibition" says Lincoln spoke for only a few minutes.',
    ].join(" ");
    const c = buildFlowFormattingResult({
      title: "Gettysburg Address Analysis",
      citationStyle: "MLA 9",
      sections: [
        { key: "intro", title: "Introduction", status: "confirmed" },
        { key: "body1", title: "Body", status: "confirmed" },
      ],
      drafts: {
        intro:
          "The Gettysburg Address is one of the most famous speeches in American history. It was short, but it explained what the Civil War was really about.",
        body1: cBody,
      },
      readings: [
        { title: "Gettysburg Address", author: "Abraham Lincoln", year: "1863" },
        { title: "Gettysburg Address: Online Exhibition", author: "Library of Congress", notes: "Online exhibition" },
      ],
    });
    // eslint-disable-next-line no-console
    console.log("A sections:", a.paper.sections.map((s) => s.text));
    // eslint-disable-next-line no-console
    console.log("B sections:", b.paper.sections.map((s) => s.text));
    // eslint-disable-next-line no-console
    console.log("C sections:", c.paper.sections.map((s) => s.text));
  });
});