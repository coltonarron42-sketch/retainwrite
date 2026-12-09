import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { emptyRequirements, type AssignmentRequirements } from "@/lib/assignment/schema";
import { readBackParas } from "@/lib/stage1/pau-pau";
import { citationCardValue, summaryCardFacts } from "@/lib/stage1/summary-card";

const paperASheet = readFileSync("tests/fixtures/qa-n131/paper-a-assignment.txt", "utf8");
function paperARequirements(): AssignmentRequirements {
  const base = emptyRequirements();
  const patch = JSON.parse(readFileSync("tests/fixtures/qa-n131/paper-a-requirements.json", "utf8")) as AssignmentRequirements;
  return { ...base, ...patch };
}

const paperAPlain = {
  ask: "Write a position paper that answers whether placebo trials in depression treatment studies are ethical. Use the readings listed for this topic.",
  mustInclude: [
    "Are placebo-controlled studies ethical in psychiatric research?",
    "Cruel and unusual treatment",
    "A Comment on La Vaque and Rossiter",
    "title page with the paper number and title",
  ],
  graded: ["format"],
};

const paperBSheet = readFileSync("tests/fixtures/qa-n131/paper-b-assignment.txt", "utf8");
const paperBPlain = {
  ask: 'You need to write a 1,200-word paper that researches the background of Dr. Martin Luther King\'s protests and Henry David Thoreau\'s essay "Civil Disobedience."',
  mustInclude: ["Letter from Birmingham Jail", "Civil Disobedience"],
  graded: [],
};

const paperCSheet = `Research one of the following famous persuasive moments and describe the circumstances - the historical situation, the issues at stake, the purpose of the argument - that make it so memorable.
1. Abraham Lincoln's Gettysburg Address (1863)`;

describe("QA n=131 paper A read-back", () => {
  it("keeps full UTSC course, APA 6th label, four readings, and format grading detail", () => {
    const paperAReq = paperARequirements();
    const paras = readBackParas(paperAReq, { plain: paperAPlain, sheetText: paperASheet, seed: "aaa9e75f" });
    const text = paras.join(" ");
    expect(text).toContain("(University of Toronto Scarborough)");
    expect(text).not.toMatch(/\(University of Toronto:\s+an /);
    expect(text).toMatch(/APA 6th format/);
    expect(text).not.toMatch(/\bAPA 7 format\b/);
    expect(text).toMatch(/one-point deduction/i);
    expect(text).not.toMatch(/It's graded on format\./);
    expect(text).toMatch(/La Vaque/i);
    expect(text).toMatch(/Cadesky|Elliott|Glaros/i);
    expect(text).not.toMatch(/title page with the paper number/i);
    expect(text).toMatch(/It's due Feb\. 11/);
    expect(citationCardValue(paperAReq.citationStyle.value, paperASheet)).toBe("APA 6th");
    expect(summaryCardFacts(paperAReq, paperASheet).citation).toBe("APA 6th");
  });
});

describe("QA n=131 read-back regressions B and C", () => {
  it("paper B stays clean (King protests, no s protests fragment)", () => {
    const req = paperARequirements();
    req.course = { value: "English 1010 Composition", source: "extracted", confirmed: true, confidence: 0.9 };
    req.citationStyle = { value: "MLA 9", source: "extracted", confirmed: true, confidence: 0.9 };
    req.length = {
      value: { wordsMin: 1200, wordsMax: 1200, raw: "1200 word" },
      source: "extracted",
      confirmed: true,
      confidence: 0.9,
    };
    req.paperType = { value: "essay", source: "extracted", confirmed: true, confidence: 0.9 };
    req.providedReadings = { value: [], source: "extracted", confirmed: true, confidence: 0 };
    req.providedSources = { value: [], source: "extracted", confirmed: true, confidence: 0 };
    const paras = readBackParas(req, { plain: paperBPlain, sheetText: paperBSheet, seed: "9e4aaf65" });
    const text = paras.join(" ");
    expect(text).toMatch(/Dr\. Martin Luther King's protests/);
    expect(text).not.toMatch(/background of s protests/i);
  });

  it("paper C card title stays the chosen Gettysburg option", () => {
    const req = paperARequirements();
    req.topic = { value: paperCSheet, source: "extracted", confirmed: true, confidence: 0.8 };
    const title = summaryCardFacts(req, paperCSheet).title;
    expect(title).toBe("Abraham Lincoln's Gettysburg Address (1863)");
  });
});