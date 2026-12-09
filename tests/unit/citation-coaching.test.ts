import { describe, expect, it } from "vitest";
import {
  citationCountGapMessage,
  countInTextCitations,
  draftCitationCoachMessage,
  passageSnippetFromSource,
  requiredCitationMinimum,
} from "@/lib/coaching/citation-coaching";
import { buildCitationCoachingFlags } from "@/lib/flow-checks/citation-coaching-flags";
import { emptyRequirements } from "@/lib/assignment/schema";
import type { LocatedSentence } from "@/lib/flow-checks/types";

describe("citation coaching", () => {
  it("names required vs found citation counts", () => {
    expect(citationCountGapMessage(5, 3)).toMatch(/asks for at least 5/i);
    expect(citationCountGapMessage(5, 3)).toMatch(/count 3/i);
    expect(citationCountGapMessage(5, 3)).toMatch(/2 more/i);
  });

  it("counts in-text citations in draft body", () => {
    const text =
      "Placebo trials raise ethics questions (Smith, 2020). King argued for change (King, 1963). Another point (Jones, 2019).";
    expect(countInTextCitations(text)).toBe(3);
  });

  it("reads required minimum from requirements and rubric", () => {
    const req = emptyRequirements();
    req.requiredSources = {
      value: { countMin: 5, types: "", notes: "", scholarlyRequired: false },
      source: "extracted",
      confidence: 0.9,
      confirmed: true,
    };
    expect(requiredCitationMinimum(req)).toBe(5);
    const rubric = emptyRequirements();
    rubric.rubricCriteria = {
      value: [{ name: "At least 5 citations in the body", weight: 10 }],
      source: "extracted",
      confidence: 0.9,
      confirmed: true,
    };
    expect(requiredCitationMinimum(rubric)).toBe(5);
  });

  it("builds a flow flag when citations are short of requirement", () => {
    const sentences: LocatedSentence[] = [
      {
        globalIndex: 0,
        sectionKey: "body1",
        sectionTitle: "Body",
        sectionKind: "body",
        sentenceIndex: 0,
        text: "Researchers found higher recovery rates in the treatment arm.",
      },
    ];
    const req = emptyRequirements();
    req.requiredSources = {
      value: { countMin: 5, types: "", notes: "", scholarlyRequired: false },
      source: "extracted",
      confidence: 0.9,
      confirmed: true,
    };
    const paper =
      "Smith (2001) noted higher recovery rates in the treatment arm. King (2002) agreed. Jones (2003) added a third view.";
    const flags = buildCitationCoachingFlags({
      sentences,
      paperText: paper,
      readings: [],
      sourceTexts: new Map(),
      citationStyle: "APA 7",
      requirements: req,
    });
    const countFlag = flags.find((f) => f.type === "citation_count");
    expect(countFlag?.reason).toMatch(/5/);
    expect(countFlag?.reason).toMatch(/3/);
  });

  it("nudges citeable draft sentences without changing text", () => {
    const sourceBody =
      "Placebo-controlled studies remain controversial in psychiatry. Cadesky argued that withholding proven treatment raises ethical concerns for patients.";
    const sentence = "Cadesky argued that withholding proven treatment raises ethical concerns for patients.";
    const msg = draftCitationCoachMessage({
      sentence,
      readings: [{ title: "Are placebo-controlled studies ethical in psychiatric research?", author: "Cadesky", year: "2001" }],
      sourceTexts: new Map([["Are placebo-controlled studies ethical in psychiatric research?", sourceBody]]),
      citationStyle: "APA 7",
      sourceIdeaIds: ["body1:0"],
    });
    expect(msg).toMatch(/citeable|cite/i);
    expect(msg).not.toMatch(/Here is a revised/i);
    const snippet = passageSnippetFromSource(sentence, sourceBody);
    expect(snippet).toContain("withholding proven treatment");
  });

  it("leaves opinion sentences alone", () => {
    const msg = draftCitationCoachMessage({
      sentence: "I think placebo trials are wrong in most depression studies.",
      readings: [{ title: "Ethics paper", author: "Cadesky", year: "2001" }],
      sourceTexts: new Map([["Ethics paper", "Placebo trials are debated in the literature."]]),
      citationStyle: "APA 7",
    });
    expect(msg).toBeNull();
  });

  it("does not invent a source when nothing matches", () => {
    const msg = draftCitationCoachMessage({
      sentence: "The fleet used steam turbines for the first crossing.",
      readings: [{ title: "Ethics paper", author: "Cadesky", year: "2001" }],
      sourceTexts: new Map([["Ethics paper", "Placebo trials are debated in psychiatry."]]),
      citationStyle: "APA 7",
    });
    expect(msg).toBeNull();
  });
});