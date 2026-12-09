import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import {
  applyReadingsToSections,
  bibliographyLine,
  buildFlowFormattingResult,
  inTextCitation,
} from "@/lib/flow-checks/formatting";
import { splitSentences } from "@/lib/text/sentences";
import { studentDocx } from "@/lib/papers/student-paper";

const paperAReadings = [
  {
    title: "Are Placebo-Controlled Studies Ethical in Psychiatric Research",
    author: "Eric Cadesky",
    year: "2001",
    notes: "McGill Journal of Medicine",
    url: "https://mjm.mcgill.ca/article/view/764",
  },
  {
    title: "The Ethical Use of Placebo Controls in Clinical Research: The Declaration of Helsinki",
    author: "T. J. La Vaque and T. Rossiter",
    year: "2001",
    url: "https://pubmed.ncbi.nlm.nih.gov/11387859/",
  },
];

const paperBReadings = [
  { title: "Civil Disobedience", author: "Henry David Thoreau", year: "1849" },
  { title: "Letter from Birmingham Jail", author: "Martin Luther King Jr.", year: "1963" },
];

const paperCReadings = [
  { title: "Gettysburg Address", author: "Abraham Lincoln", year: "1863" },
  {
    title: "Gettysburg Address: Online Exhibition",
    author: "Library of Congress",
    notes: "Online exhibition",
  },
];

describe("QA paper A APA citations", () => {
  const body = [
    'The article "Are Placebo-Controlled Studies Ethical in Psychiatric Research" points out that one large depression study found no difference in suicide rates between people given a placebo and people given fluoxetine.',
    "Cadesky also says that informed consent is how a patient's autonomy gets respected.",
    'The paper "The Ethical Use of Placebo Controls in Clinical Research: The Declaration of Helsinki" says placebo or sham controls are still acceptable when no effective treatment is available.',
    "If a proven treatment already exists, researchers should compare a new therapy against that treatment instead of against a sham.",
    "Personally, I think placebo arms are sometimes still necessary.",
  ].join(" ");

  it("inserts (Cadesky, 2001) and (La Vaque & Rossiter, 2001) without citing opinions", () => {
    const { drafts, inserted } = applyReadingsToSections({
      sections: [{ key: "body1", title: "Body", status: "confirmed" }],
      drafts: { body1: body },
      readings: paperAReadings,
      citationStyle: "APA 7",
    });
    expect(drafts.body1).toMatch(/\(Cadesky, 2001\)/);
    expect(drafts.body1).toMatch(/\(La Vaque & Rossiter, 2001\)/);
    expect(drafts.body1).not.toMatch(/Personally.*\(Cadesky/i);
    expect(inserted.length).toBeGreaterThanOrEqual(3);
  });

  it("builds alphabetical references from cited sources only", () => {
    const result = buildFlowFormattingResult({
      title: "Position Paper #2",
      citationStyle: "APA 7",
      sections: [{ key: "body1", title: "Body", status: "confirmed" }],
      drafts: { body1: body },
      readings: paperAReadings,
      formattingRules: ["double-spaced", "Times New Roman 12 pt"],
    });
    expect(result.bibliography).toHaveLength(2);
    expect(result.bibliography[0]!.readingTitle).toMatch(/Cadesky|Placebo-Controlled/i);
    expect(result.paper.referenceLines?.join("\n")).not.toMatch(/add author/i);
    const zip = unzipSync(studentDocx(result.paper));
    const xml = new TextDecoder().decode(zip["word/document.xml"]!);
    expect(xml).toContain("Times New Roman");
    expect(xml).not.toContain("APA 7");
    expect(xml).not.toContain("Introduction");
  });
});

describe("QA paper B MLA citations", () => {
  const body = [
    'In "Civil Disobedience" Thoreau asks whether citizens should obey every law.',
    "An unjust law is not really a law at all, and people have a moral duty to disobey it.",
    'King writes in "Letter from Birmingham Jail" that injustice anywhere is a threat to justice everywhere.',
  ].join(" ");

  it("uses MLA author-only parentheticals", () => {
    expect(inTextCitation(paperBReadings[0]!, "MLA 9")).toBe("(Thoreau)");
    const { drafts, inserted } = applyReadingsToSections({
      sections: [{ key: "body1", title: "Body", status: "confirmed" }],
      drafts: { body1: body },
      readings: paperBReadings,
      citationStyle: "MLA 9",
    });
    expect(drafts.body1).toMatch(/\(Thoreau\)/);
    expect(drafts.body1).toMatch(/\(King\)/);
    expect(inserted.length).toBeGreaterThanOrEqual(3);
  });

  it("orders Works Cited with King before Thoreau", () => {
    const result = buildFlowFormattingResult({
      title: "Civil Disobedience Essay",
      citationStyle: "MLA 9",
      sections: [{ key: "body1", title: "Body", status: "confirmed" }],
      drafts: { body1: body },
      readings: paperBReadings,
    });
    expect(result.paper.referenceTitle).toBe("Works Cited");
    expect(result.bibliography[0]!.readingTitle).toMatch(/Birmingham/i);
  });
});

describe("QA paper C MLA citations", () => {
  const body = [
    "The speech says the brave soldiers had already made the field holy with their courage.",
    "It ends with the hope that government of the people, by the people, for the people, shall not perish.",
    'The Library of Congress exhibition "Gettysburg Address: Online Exhibition" says Lincoln spoke for only a few minutes.',
    "Edward Everett spoke for two hours before Lincoln stood up.",
  ].join(" ");

  it("cites Lincoln and the Library of Congress exhibition", () => {
    const { drafts } = applyReadingsToSections({
      sections: [{ key: "body1", title: "Body", status: "confirmed" }],
      drafts: { body1: body },
      readings: paperCReadings,
      citationStyle: "MLA 9",
    });
    expect(drafts.body1).toMatch(/\(Lincoln\)/);
    expect(drafts.body1).toMatch(/Gettysburg Address: Online Exhibition/);
  });

  it("includes Works Cited when sources exist", () => {
    const result = buildFlowFormattingResult({
      title: "Gettysburg Address Analysis",
      citationStyle: "MLA 9",
      assignmentText: "Include a Works Cited page.",
      sections: [{ key: "body1", title: "Body", status: "confirmed" }],
      drafts: { body1: body },
      readings: paperCReadings,
    });
    expect((result.paper.referenceLines ?? []).length).toBeGreaterThan(0);
  });
});

describe("citation regressions (PR review)", () => {
  it("does not carry citations onto student voice (A conclusion, B intro/body/conclusion, C intro)", () => {
    const apa = applyReadingsToSections({
      sections: [{ key: "conclusion", title: "Conclusion", status: "confirmed" }],
      drafts: {
        conclusion:
          "Placebo trials in depression can be fair when people are informed and kept safe (La Vaque & Rossiter, 2001). Researchers just need to match the study design to the situation.",
      },
      readings: paperAReadings,
      citationStyle: "APA 7",
    });
    expect(apa.drafts.conclusion).not.toMatch(/Researchers just need.*\(La Vaque/i);

    const mlaSections = [
      {
        key: "intro",
        text: "Henry David Thoreau and Martin Luther King Jr. both wrote about when a person should refuse to follow the law.",
      },
      {
        key: "body1",
        text: "Honestly, I think protest is most powerful when ordinary people feel like they can join in.",
      },
      {
        key: "conclusion",
        text: "Thoreau and King both believed that conscience should come before obedience.",
      },
    ];
    for (const row of mlaSections) {
      const { drafts } = applyReadingsToSections({
        sections: [{ key: row.key, title: row.key, status: "confirmed" }],
        drafts: { [row.key]: row.text },
        readings: paperBReadings,
        citationStyle: "MLA 9",
      });
      expect(drafts[row.key]).not.toMatch(/\(Thoreau\)|\(King\)/);
    }

    const cIntro = applyReadingsToSections({
      sections: [{ key: "intro", title: "Intro", status: "confirmed" }],
      drafts: {
        intro:
          "The Gettysburg Address is one of the most famous speeches in American history. It was short, but it explained what the Civil War was really about.",
      },
      readings: paperCReadings,
      citationStyle: "MLA 9",
    });
    expect(cIntro.drafts.intro).not.toMatch(/\(Lincoln\)/);
  });

  it("picks exhibition over Lincoln; cites the speech; MLA Works Cited avoids doubled periods", () => {
    const body =
      'The speech says the brave soldiers had already made the field holy with their courage. The Library of Congress exhibition "Gettysburg Address: Online Exhibition" says Lincoln spoke at the dedication of the cemetery.';
    const locBody =
      "Edward Everett spoke for two hours on the platform before Abraham Lincoln delivered the Gettysburg Address.";
    const { drafts } = applyReadingsToSections({
      sections: [{ key: "body1", title: "Body", status: "confirmed" }],
      drafts: { body1: body },
      readings: paperCReadings,
      citationStyle: "MLA 9",
      sourceTexts: new Map([
        [paperCReadings[1]!.title, locBody],
        [paperCReadings[0]!.title, "Four score and seven years ago brave soldiers consecrated the field."],
      ]),
    });
    expect(drafts.body1).toMatch(/\(Lincoln\)/);
    expect(drafts.body1).toMatch(/Gettysburg Address: Online Exhibition/);
    expect(drafts.body1).not.toMatch(/exhibition says Lincoln spoke[^\n]*\(Lincoln\)/);

    const mla = bibliographyLine(paperBReadings[1]!, "MLA 9", { forExport: true });
    expect(mla.line).toMatch(/King, Martin Luther, Jr\./);
    expect(mla.line).not.toMatch(/Jr\.\./);
  });
});

describe("docx export paragraphs", () => {
  it("puts each reference line in its own paragraph", () => {
    const result = buildFlowFormattingResult({
      title: "Test",
      citationStyle: "APA 7",
      sections: [{ key: "body1", title: "Body", status: "confirmed" }],
      drafts: { body1: "Body sentence." },
      readings: paperAReadings.slice(0, 1),
    });
    const zip = unzipSync(studentDocx(result.paper));
    const doc = new TextDecoder().decode(zip["word/document.xml"]!);
    const refLines = result.paper.referenceLines ?? [];
    for (const line of refLines) {
      expect(doc).toContain(line.slice(0, 24));
    }
    expect(splitSentences("ok").length).toBe(1);
  });
});