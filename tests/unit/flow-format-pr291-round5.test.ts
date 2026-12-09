import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { applyReadingsToSections, buildFlowFormattingResult } from "@/lib/flow-checks/formatting";
import { backfillReadingsFromContext } from "@/lib/flow-checks/reading-backfill";
import { cleanCapturedAuthor, cleanCapturedTitle } from "@/lib/stage1/author-cleanup";
import { readingsFromSourcesMessage } from "@/lib/stage1/source-capture";

const fixtureRoot = join(process.cwd(), "tests/fixtures/qa-prod-cit128/sources");

function loadSource(name: string): string {
  return readFileSync(join(fixtureRoot, name), "utf8");
}

const paperAReadings = [
  { title: "Are Placebo-Controlled Studies Ethical in Psychiatric Research", author: "Eric Cadesky", year: "2001" },
  {
    title: "The Ethical Use of Placebo Controls in Clinical Research: The Declaration of Helsinki",
    author: "T. J. La Vaque and T. Rossiter",
    year: "2001",
  },
];

const paperBReadings = [
  { title: "Civil Disobedience", author: "Henry David Thoreau", year: "1849" },
  { title: "Letter from Birmingham Jail", author: "Martin Luther King Jr.", year: "1963" },
];

const paperCReadings = [
  { title: "Gettysburg Address", author: "Abraham Lincoln", year: "1863" },
  { title: "Gettysburg Address: Online Exhibition", author: "Library of Congress", notes: "Online exhibition" },
];

function sourceMapA(): Map<string, string> {
  return new Map([
    [paperAReadings[0]!.title, loadSource("paper-a-cadesky.txt")],
    [paperAReadings[1]!.title, loadSource("paper-a-helsinki.txt")],
  ]);
}

function sourceMapB(): Map<string, string> {
  return new Map([
    [paperBReadings[0]!.title, loadSource("thoreau-civil-disobedience.txt")],
    [paperBReadings[1]!.title, loadSource("paper-b-king.txt")],
  ]);
}

function sourceMapC(): Map<string, string> {
  return new Map([
    [paperCReadings[0]!.title, loadSource("paper-c-lincoln.txt")],
    [paperCReadings[1]!.title, loadSource("paper-c-loc.txt")],
  ]);
}

const unjustLaw =
  "An unjust law is not really a law at all, and people have a moral duty to disobey it.";

describe("item 1 — B unjust law with source text", () => {
  const body = [
    'In "Civil Disobedience" Thoreau asks whether citizens should obey every law.',
    unjustLaw,
  ].join(" ");

  it("cites Thoreau without source texts (carry)", () => {
    const { drafts } = applyReadingsToSections({
      sections: [{ key: "body1", title: "Body", status: "confirmed" }],
      drafts: { body1: body },
      readings: paperBReadings,
      citationStyle: "MLA 9",
    });
    expect(drafts.body1).toMatch(/\(Thoreau\)/);
    expect(drafts.body1!.match(/\(Thoreau\)/g)?.length).toBeGreaterThanOrEqual(2);
  });

  it("still cites Thoreau when source texts are loaded", () => {
    const { drafts, uncertain } = applyReadingsToSections({
      sections: [{ key: "body1", title: "Body", status: "confirmed" }],
      drafts: { body1: body },
      readings: paperBReadings,
      citationStyle: "MLA 9",
      sourceTexts: sourceMapB(),
    });
    expect(drafts.body1).toMatch(/disobey it\s*\(Thoreau\)/);
    expect(uncertain.some((u) => u.sentence.includes("unjust law"))).toBe(false);
  });
});

describe("item 2 — A Cadesky also says", () => {
  const sentence = "Cadesky also says that informed consent is how a patient's autonomy gets respected.";

  it("cites without source text", () => {
    const { drafts } = applyReadingsToSections({
      sections: [{ key: "body1", title: "Body", status: "confirmed" }],
      drafts: { body1: sentence },
      readings: paperAReadings,
      citationStyle: "APA 7",
    });
    expect(drafts.body1).toMatch(/\(Cadesky, 2001\)/);
  });

  it("cites with Cadesky source text", () => {
    const { drafts, uncertain } = applyReadingsToSections({
      sections: [{ key: "body1", title: "Body", status: "confirmed" }],
      drafts: { body1: sentence },
      readings: paperAReadings,
      citationStyle: "APA 7",
      sourceTexts: sourceMapA(),
    });
    expect(drafts.body1).toMatch(/\(Cadesky, 2001\)/);
    expect(uncertain).toHaveLength(0);
  });
});

describe("item 3 — A sham sentence must not cite Cadesky", () => {
  const sham =
    "If a proven treatment already exists, researchers should compare a new therapy against that treatment instead of against a sham.";

  it("cites La Vaque with both sources, never Cadesky", () => {
    const body = `Cadesky also says that informed consent matters. ${sham}`;
    const { drafts, uncertain } = applyReadingsToSections({
      sections: [{ key: "body1", title: "Body", status: "confirmed" }],
      drafts: { body1: body },
      readings: paperAReadings,
      citationStyle: "APA 7",
      sourceTexts: sourceMapA(),
    });
    expect(drafts.body1).not.toMatch(/sham\.\s*\(Cadesky/i);
    const laVaque = /\(La Vaque[^)]*2001\)/.test(drafts.body1!);
    const flagged = uncertain.some((u) => /proven treatment/i.test(u.sentence));
    expect(laVaque || flagged).toBe(true);
  });
});

describe("item 4 — B conscience paraphrase", () => {
  const sentence = "A person should listen to conscience first and treat the government's rules second.";

  it("cites or flags with source texts", () => {
    const { drafts, uncertain } = applyReadingsToSections({
      sections: [{ key: "body1", title: "Body", status: "confirmed" }],
      drafts: { body1: sentence },
      readings: paperBReadings,
      citationStyle: "MLA 9",
      sourceTexts: sourceMapB(),
    });
    const cited = /\(Thoreau\)/.test(drafts.body1!);
    const flagged = uncertain.some((u) => /conscience/i.test(u.sentence));
    expect(cited || flagged).toBe(true);
  });
});

describe("item 5 — C Everett factual claim", () => {
  const sentence =
    "Edward Everett spoke for two hours before Lincoln stood up, and Everett later admitted Lincoln had reached the main idea faster.";

  it("cites LoC exhibition or flags uncertain", () => {
    const { drafts, uncertain } = applyReadingsToSections({
      sections: [{ key: "body1", title: "Body", status: "confirmed" }],
      drafts: { body1: sentence },
      readings: paperCReadings,
      citationStyle: "MLA 9",
      sourceTexts: sourceMapC(),
    });
    const cited =
      drafts.body1!.includes("Online Exhibition") || drafts.body1!.includes("(Lincoln)") || /\(Library/.test(drafts.body1!);
    const flagged = uncertain.some((u) => /Edward Everett/i.test(u.sentence));
    expect(cited || flagged).toBe(true);
  });
});

describe("items 6–8 — capture", () => {
  it("parses APA bibliography line for backfill", () => {
    const line =
      "Cadesky, E. (2001). Are placebo-controlled studies ethical in psychiatric research? McGill Journal of Medicine, 6, 56-60.";
    const rows = readingsFromSourcesMessage(line);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.author).toMatch(/Cadesky/);
    expect(rows[0]?.year).toBe("2001");
    expect(rows[0]?.title?.toLowerCase()).toMatch(/placebo-controlled/);
    const out = backfillReadingsFromContext({
      readings: [{ title: "Are placebo-controlled studies ethical in psychiatric research" }],
      assignmentText: line,
    });
    expect(out[0]?.author).toMatch(/Cadesky/);
    expect(out[0]?.year).toBe("2001");
  });

  it("splits My sources APA url list into two readings", () => {
    const text =
      "My sources: Cadesky, E. (2001) https://mjm.mcgill.ca/article/view/764 and La Vaque, T.J., & Rossiter, T. (2001) https://pubmed.ncbi.nlm.nih.gov/11387859/";
    const rows = readingsFromSourcesMessage(text);
    expect(rows).toHaveLength(2);
    expect(rows[0]?.author).toMatch(/Cadesky/);
    expect(rows[1]?.author).toMatch(/Rossiter/);
    expect(rows.some((r) => (r.title?.length ?? 0) > 80)).toBe(false);
  });

  it("strips parenthetical year from captured author", () => {
    expect(cleanCapturedAuthor("Martin Luther King Jr. (1963)")).toBe("Martin Luther King Jr.");
  });

  it("strips My sources are from title", () => {
    expect(cleanCapturedTitle("My sources are Civil Disobedience")).toBe("Civil Disobedience");
  });
});

describe("sample A/B/C for PR body", () => {
  it("prints formatting outputs", () => {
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
          "Cadesky also says that informed consent is how a patient's autonomy gets respected. If a proven treatment already exists, researchers should compare a new therapy against that treatment instead of against a sham.",
        conclusion: "Placebo trials in depression can be fair when people are informed and kept safe.",
      },
      readings: paperAReadings,
      sourceTexts: sourceMapA(),
    });
    const b = buildFlowFormattingResult({
      title: "Civil Disobedience Essay",
      citationStyle: "MLA 9",
      sections: [{ key: "body1", title: "Body", status: "confirmed" }],
      drafts: {
        body1: [
          'In "Civil Disobedience" Thoreau asks whether citizens should obey every law.',
          unjustLaw,
          "A person should listen to conscience first and treat the government's rules second.",
        ].join(" "),
      },
      readings: paperBReadings,
      sourceTexts: sourceMapB(),
    });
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
        body1:
          "The speech says the brave soldiers had already made the field holy with their courage. Edward Everett spoke for two hours before Lincoln stood up, and Everett later admitted Lincoln had reached the main idea faster.",
      },
      readings: paperCReadings,
      sourceTexts: sourceMapC(),
    });
    // eslint-disable-next-line no-console
    console.log(
      JSON.stringify({
        A: a.paper.sections.map((s) => s.text),
        uncertainA: a.uncertainCitations,
        refsA: a.bibliography.map((b) => b.line),
        B: b.paper.sections.map((s) => s.text),
        uncertainB: b.uncertainCitations,
        C: c.paper.sections.map((s) => s.text),
        uncertainC: c.uncertainCitations,
        refsC: c.bibliography.map((r) => r.line),
      }),
    );
    expect(a.paper.sections.length).toBe(3);
  });
});