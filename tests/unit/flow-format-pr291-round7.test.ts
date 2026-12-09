import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { applyReadingsToSections, buildFlowFormattingResult } from "@/lib/flow-checks/formatting";
import { backfillReadingsFromContext } from "@/lib/flow-checks/reading-backfill";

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

const helsinkiNext =
  'The paper "The Ethical Use of Placebo Controls in Clinical Research: The Declaration of Helsinki" says placebo or sham controls are still acceptable when no effective treatment is available.';

function sourceMapCadeskyOnly(): Map<string, string> {
  return new Map([[paperAReadings[0]!.title, loadSource("cadesky_2001_mjm.txt")]]);
}

describe("item 1 — sham sentence with Cadesky text only", () => {
  const bodyBase = `Cadesky also says that informed consent is how a patient's autonomy gets respected. ${shamSentence}`;

  it("does not cite Cadesky when only Cadesky source text is loaded", () => {
    const body = `${bodyBase} ${helsinkiNext}`;
    const { drafts, uncertain } = applyReadingsToSections({
      sections: [{ key: "body1", title: "Body", status: "confirmed" }],
      drafts: { body1: body },
      readings: paperAReadings,
      citationStyle: "APA 7",
      sourceTexts: sourceMapCadeskyOnly(),
    });
    expect(drafts.body1).not.toMatch(/sham\.\s*\(Cadesky/i);
    expect(uncertain.some((u) => /proven treatment/i.test(u.sentence))).toBe(true);
  });

  it("does not cite Cadesky without any source text", () => {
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
});

describe("item 3 — Ruiz continuation must not reach student lines", () => {
  const body =
    "Ruiz found that curbside pickup raised recycling rates by 20 percent. Cities should make recycling easy for residents. Many towns now use single-stream bins.";
  const readings = [
    { title: "Curbside Recycling and Pickup Programs", author: "Ana Ruiz", year: "2020" },
    { title: "Recycling Participation in Cities", author: "Jordan Cole", year: "2019" },
  ];

  it("cites Ruiz once and never on the third sentence", () => {
    const { drafts } = applyReadingsToSections({
      sections: [{ key: "body1", title: "Body", status: "confirmed" }],
      drafts: { body1: body },
      readings,
      citationStyle: "APA 7",
    });
    expect(drafts.body1).toMatch(/20 percent\s*\(Ruiz, 2020\)/);
    expect(drafts.body1).not.toMatch(/single-stream bins\s*\(Ruiz/i);
    expect((drafts.body1!.match(/\(Ruiz, 2020\)/g) ?? []).length).toBe(1);
  });
});

describe("item 4 — merge author-only APA url capture", () => {
  const saved = [
    { title: "Are Placebo-Controlled Studies Ethical in Psychiatric Research" },
    { title: "The Ethical Use of Placebo Controls in Clinical Research: The Declaration of Helsinki" },
    {
      title: "https://www.ncbi.nlm.nih.gov/pmc/articles/PMC176565/",
      url: "https://www.ncbi.nlm.nih.gov/pmc/articles/PMC176565/",
    },
  ];
  const student =
    "My sources: Cadesky, E. (2001) https://www.ncbi.nlm.nih.gov/pmc/articles/PMC176565/ and La Vaque, T.J., & Rossiter, T. (2001) https://pubmed.ncbi.nlm.nih.gov/11387859/";

  it("merges into two titled readings with urls", () => {
    const out = backfillReadingsFromContext({ readings: saved, confirmTurns: [{ role: "student", text: student }] });
    expect(out).toHaveLength(2);
    expect(out.some((r) => /^Cadesky, E\./i.test(r.title))).toBe(false);
    expect(out.some((r) => /^La Vaque/i.test(r.title) && !/Helsinki/i.test(r.title))).toBe(false);
    const cadesky = out.find((r) => /Placebo-Controlled Studies Ethical/i.test(r.title));
    expect(cadesky?.url).toMatch(/ncbi\.nlm\.nih\.gov/);
    const laVaque = out.find((r) => /Helsinki/i.test(r.title));
    expect(laVaque?.url).toMatch(/pubmed/);
  });
});

describe("PR sample output round 7", () => {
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
      sourceTexts: new Map([
        [paperAReadings[0]!.title, loadSource("cadesky_2001_mjm.txt")],
        [paperAReadings[1]!.title, loadSource("la_vaque_2001.txt")],
      ]),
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
      sourceTexts: new Map([
        [paperBReadings[0]!.title, loadSource("thoreau_pg71.txt")],
        [paperBReadings[1]!.title, loadSource("king_letter_upenn.txt")],
      ]),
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
        body1: [
          "The speech says the brave soldiers had already made the field holy with their courage.",
          'The Library of Congress exhibition "Gettysburg Address: Online Exhibition" says Lincoln spoke for only a few minutes.',
          "Edward Everett spoke for two hours before Lincoln stood up, and Everett later admitted Lincoln had reached the main idea faster.",
        ].join(" "),
      },
      readings: paperCReadings,
      sourceTexts: new Map([
        [paperCReadings[0]!.title, loadSource("gettysburg_avalon.txt")],
        [paperCReadings[1]!.title, loadSource("gettysburg_loc.txt")],
      ]),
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
  });
});