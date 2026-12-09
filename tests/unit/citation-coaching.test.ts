import { describe, expect, it } from "vitest";
import {
  citationCountGapMessage,
  countInTextCitations,
  draftCitationCoachMessage,
  extractMlaParentheticalCitations,
  passageSnippetFromSource,
  requiredInTextCitationMinimum,
  requiredSourceCountMinimum,
  sentenceHasMlaCitation,
  sourceCountGapMessage,
} from "@/lib/coaching/citation-coaching";
import { mergeUploadedReadingBodies, sourceTextMap } from "@/lib/flow-checks/source-text";
import { buildCitationCoachingFlags } from "@/lib/flow-checks/citation-coaching-flags";
import { emptyRequirements } from "@/lib/assignment/schema";
import type { LocatedSentence } from "@/lib/flow-checks/types";

const paperAReadings = [
  { title: "Are placebo-controlled studies ethical in psychiatric research?", author: "Cadesky", year: "2001" },
  { title: "Cruel and unusual treatment", author: "Elliott & Weijer", year: "1995" },
];

describe("citation coaching", () => {
  it("names required vs found citation counts (5 vs 3)", () => {
    expect(citationCountGapMessage(5, 3)).toMatch(/in-text citations/i);
    expect(citationCountGapMessage(5, 3)).toMatch(/\b5\b/);
    expect(citationCountGapMessage(5, 3)).toMatch(/\b3\b/);
    expect(citationCountGapMessage(5, 3)).toMatch(/2 more/i);
  });

  it("uses source wording for countMin, not citation wording", () => {
    const req = emptyRequirements();
    req.requiredSources = {
      value: { countMin: 2, types: "", notes: "", scholarlyRequired: false },
      source: "extracted",
      confidence: 0.9,
      confirmed: true,
    };
    expect(requiredSourceCountMinimum(req)).toBe(2);
    expect(requiredInTextCitationMinimum(req, "At least two sources")).toBeNull();
    expect(sourceCountGapMessage(2, 0)).toMatch(/at least 2 sources/i);
    expect(sourceCountGapMessage(2, 0)).not.toMatch(/in-text citations/i);
  });

  it("builds citation flag for 5 citations required and 3 found", () => {
    const sentences: LocatedSentence[] = [
      {
        globalIndex: 0,
        sectionKey: "body1",
        sectionTitle: "Body",
        sectionKind: "body",
        sentenceIndex: 0,
        text: "A claim here.",
      },
    ];
    const req = emptyRequirements();
    req.rubricCriteria = {
      value: [{ name: "At least 5 citations in the body", weight: 10 }],
      source: "extracted",
      confidence: 0.9,
      confirmed: true,
    };
    const paper = "Smith (2001) noted one. King (2002) agreed. Jones (2003) added.";
    const flags = buildCitationCoachingFlags({
      sentences,
      paperText: paper,
      readings: [],
      sourceTexts: new Map(),
      citationStyle: "APA 7",
      requirements: req,
    });
    expect(flags.find((f) => f.type === "citation_count")?.reason).toMatch(/in-text citations/i);
  });

  it("does not nudge unrelated sentences even with ghost sourceIdeaIds", () => {
    for (const sentence of [
      "The weather in Toronto is cold in February.",
      "Researchers disagree about whether giving patients a sugar pill is fair.",
    ]) {
      expect(
        draftCitationCoachMessage({
          sentence,
          readings: paperAReadings,
          sourceTexts: new Map(),
          citationStyle: "APA 7",
          sourceIdeaIds: ["body:0"],
        }),
      ).toBeNull();
    }
  });

  it("nudges when sentence overlaps cached source text", () => {
    const sourceBody =
      "Placebo-controlled studies remain controversial in psychiatry. Cadesky argued that withholding proven treatment raises ethical concerns for patients.";
    const sentence = "Cadesky argued that withholding proven treatment raises ethical concerns for patients.";
    const msg = draftCitationCoachMessage({
      sentence,
      readings: [paperAReadings[0]!],
      sourceTexts: new Map([[paperAReadings[0]!.title, sourceBody]]),
      citationStyle: "APA 7",
    });
    expect(msg).toMatch(/citeable|cite/i);
    const snippet = passageSnippetFromSource(sentence, sourceBody);
    expect(snippet).toContain("withholding proven treatment");
  });

  it("leaves opinion sentences alone", () => {
    expect(
      draftCitationCoachMessage({
        sentence: "I think placebo trials are wrong in most depression studies.",
        readings: [paperAReadings[0]!],
        sourceTexts: new Map([["x", "Placebo trials are debated."]]),
        citationStyle: "APA 7",
      }),
    ).toBeNull();
  });

  it("does not flag paper C Gettysburg sentences without source text overlap", () => {
    const readings = [
      { title: "Gettysburg Address (Abraham Lincoln, 1863)" },
      { title: "Gettysburg Address: Online Exhibition (the Library of Congress, 1995)" },
    ];
    const sentences: LocatedSentence[] = [
      "Lincoln spoke at Gettysburg in 1863.",
      "The speech reframed the war as a test of equality.",
      "He honored the soldiers who died there.",
    ].map((text, sentenceIndex) => ({
      globalIndex: sentenceIndex,
      sectionKey: "body1",
      sectionTitle: "Body",
      sectionKind: "body",
      sentenceIndex,
      text,
    }));
    const flags = buildCitationCoachingFlags({
      sentences,
      paperText: sentences.map((s) => s.text).join(" "),
      readings,
      sourceTexts: new Map(),
      citationStyle: "MLA 9",
      requirements: emptyRequirements(),
    });
    expect(flags.filter((f) => f.type === "citation_claim")).toHaveLength(0);
  });

  it("counts in-text citations in draft body", () => {
    const text =
      "Placebo trials raise ethics questions (Smith, 2020). King argued for change (King, 1963). Another point (Jones, 2019).";
    expect(countInTextCitations(text)).toBe(3);
  });

  it("counts MLA parenthetical citations for Papers B and C", () => {
    for (const cite of ["(Thoreau 5)", "(King 3)", "(Lincoln)", "(Civil Disobedience 4)"]) {
      expect(extractMlaParentheticalCitations(`Text here ${cite}.`).length).toBeGreaterThanOrEqual(1);
    }
    const body = "A (Thoreau 5). B (King 3). C (Lincoln). D (Civil Disobedience 4). E (Thoreau 5; King 3).";
    expect(countInTextCitations(body, "MLA 9")).toBe(6);
    expect(sentenceHasMlaCitation("He honored them (Lincoln).", "MLA 9")).toBe(true);
  });

  it("nudges placebo claims when source text comes from paper_context uploads, not flow cache", () => {
    const title = "Are placebo-controlled studies ethical in psychiatric research?";
    const uploaded =
      "Placebo controls protect internal validity but raise consent concerns. Using placebos in psychiatric research raises ethical concerns about informed consent and deception.";
    const sourceTexts = sourceTextMap(
      mergeUploadedReadingBodies({
        readings: [{ title, author: "Cadesky", year: "2001" }],
        cache: null,
        uploaded: [{ title, text: uploaded }],
      }),
    );
    expect(sourceTexts.size).toBe(1);
    for (const sentence of [
      "Placebo controls protect internal validity but raise consent concerns.",
      "Using placebos in psychiatric research raises ethical concerns about informed consent and deception.",
    ]) {
      expect(
        draftCitationCoachMessage({
          sentence,
          readings: [{ title, author: "Cadesky", year: "2001" }],
          sourceTexts,
          citationStyle: "APA 7",
        }),
      ).toMatch(/cite|citeable|good place/i);
    }
  });
});