import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { applyReadingsToSections, buildFlowFormattingResult } from "@/lib/flow-checks/formatting";
import { backfillReadingsFromContext } from "@/lib/flow-checks/reading-backfill";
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

const shamSentence =
  "If a proven treatment already exists, researchers should compare a new therapy against that treatment instead of against a sham.";

function sourceMapA(): Map<string, string> {
  return new Map([
    [paperAReadings[0]!.title, loadSource("cadesky_2001_mjm.txt")],
    [paperAReadings[1]!.title, loadSource("la_vaque_2001.txt")],
  ]);
}

function sourceMapB(): Map<string, string> {
  return new Map([
    [paperBReadings[0]!.title, loadSource("thoreau_pg71.txt")],
    [paperBReadings[1]!.title, loadSource("king_letter_upenn.txt")],
  ]);
}

function sourceMapC(): Map<string, string> {
  return new Map([
    [paperCReadings[0]!.title, loadSource("gettysburg_avalon.txt")],
    [paperCReadings[1]!.title, loadSource("gettysburg_loc.txt")],
  ]);
}

describe("item 1 — A sham sentence must not carry Cadesky", () => {
  const bodyBase = `Cadesky also says that informed consent is how a patient's autonomy gets respected. ${shamSentence}`;
  const helsinkiNext =
    'The paper "The Ethical Use of Placebo Controls in Clinical Research: The Declaration of Helsinki" says placebo or sham controls are still acceptable when no effective treatment is available.';

  it("flags or cites La Vaque without source text", () => {
    const body = `${bodyBase} ${helsinkiNext}`;
    const { drafts, uncertain } = applyReadingsToSections({
      sections: [{ key: "body1", title: "Body", status: "confirmed" }],
      drafts: { body1: body },
      readings: paperAReadings,
      citationStyle: "APA 7",
    });
    expect(drafts.body1).not.toMatch(/sham\.\s*\(Cadesky/i);
    const laVaque = /\(La Vaque[^)]*2001\)/.test(drafts.body1!);
    const flagged = uncertain.some((u) => /proven treatment/i.test(u.sentence));
    expect(laVaque || flagged).toBe(true);
  });

  it("does not attach Cadesky with real source texts", () => {
    const body = `${bodyBase} ${helsinkiNext}`;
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

describe("item 2 — Title by Author (Year) capture", () => {
  it("parses Letter from Birmingham Jail by Martin Luther King Jr. (1963)", () => {
    const rows = readingsFromSourcesMessage("Letter from Birmingham Jail by Martin Luther King Jr. (1963)");
    expect(rows[0]?.title).toBe("Letter from Birmingham Jail");
    expect(rows[0]?.author).toBe("Martin Luther King Jr.");
    expect(rows[0]?.year).toBe("1963");
  });

  it("parses Civil Disobedience by Henry David Thoreau (1849)", () => {
    const rows = readingsFromSourcesMessage("Civil Disobedience by Henry David Thoreau (1849)");
    expect(rows[0]?.title).toBe("Civil Disobedience");
    expect(rows[0]?.author).toBe("Henry David Thoreau");
    expect(rows[0]?.year).toBe("1849");
  });

  it('parses Sources: quoted "Letter from Birmingham Jail" by Martin Luther King Jr. (1963)', () => {
    const text = 'Sources: "Letter from Birmingham Jail" by Martin Luther King Jr. (1963)';
    const rows = readingsFromSourcesMessage(text);
    expect(rows[0]?.title).toBe("Letter from Birmingham Jail");
    expect(rows[0]?.author).toBe("Martin Luther King Jr.");
    expect(rows[0]?.year).toBe("1963");
  });
});

describe("item 5 — Ruiz found cites", () => {
  const sentence = "Ruiz found that curbside pickup raised recycling rates by 20 percent.";
  const reading = {
    title: "Curbside Recycling and Pickup Programs",
    author: "Ana Ruiz",
    year: "2020",
  };

  it("cites Ruiz without source text", () => {
    const { drafts } = applyReadingsToSections({
      sections: [{ key: "body1", title: "Body", status: "confirmed" }],
      drafts: { body1: sentence },
      readings: [reading],
      citationStyle: "APA 7",
    });
    expect(drafts.body1).toMatch(/\(Ruiz, 2020\)/);
  });
});

describe("ocean acidification — unrelated topic", () => {
  const readings = [
    { title: "Ocean Acidification and Marine Food Webs", author: "Jane Rivera", year: "2018" },
    { title: "Coral Bleaching Under Rising CO2", author: "Samuel Ortiz", year: "2020" },
  ];

  it("cites Rivera from real-style body overlap", () => {
    const riveraBody =
      "Ocean acidification weakens plankton at the base of marine food webs and threatens shell formation in marine larvae across coastal food webs.";
    const ortizBody = "Coral bleaching accelerates when sustained heat combines with nutrient runoff in reef ecosystems.";
    const sentence =
      "Ocean acidification weakens plankton at the base of marine food webs and threatens shell formation in larvae.";
    const { drafts } = applyReadingsToSections({
      sections: [{ key: "body1", title: "Body", status: "confirmed" }],
      drafts: { body1: sentence },
      readings,
      citationStyle: "APA 7",
      sourceTexts: new Map([
        [readings[0]!.title, "Ocean acidification weakens plankton at the base of marine food webs and threatens shell formation in marine larvae across food webs."],
        [readings[1]!.title, ortizBody],
      ]),
    });
    expect(drafts.body1).toMatch(/\(Rivera, 2018\)/);
    expect(drafts.body1).not.toMatch(/Ortiz/);
  });
});

describe("PR sample output", () => {
  it("prints A/B/C with real fixtures", () => {
    const unjustLaw =
      "An unjust law is not really a law at all, and people have a moral duty to disobey it.";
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
        body1: `Cadesky also says that informed consent is how a patient's autonomy gets respected. ${shamSentence} The paper "The Ethical Use of Placebo Controls in Clinical Research: The Declaration of Helsinki" says placebo controls may remain acceptable when no effective treatment is available.`,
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
          'King writes in "Letter from Birmingham Jail" that injustice anywhere is a threat to justice everywhere.',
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
        refsA: a.bibliography.map((r) => r.line),
        B: b.paper.sections.map((s) => s.text),
        uncertainB: b.uncertainCitations,
        C: c.paper.sections.map((s) => s.text),
        uncertainC: c.uncertainCitations,
        refsC: c.bibliography.map((r) => r.line),
      }),
    );
    expect(a.paper.sections.length).toBe(3);
    const aBody = a.paper.sections.find((s) => /body/i.test(s.title))?.text ?? "";
    expect(aBody).not.toMatch(/sham\.\s*\(Cadesky/i);
  });
});