import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { emptyRequirements, type AssignmentRequirements } from "@/lib/assignment/schema";
import { gradedLinesForReadback, readBackParas } from "@/lib/stage1/pau-pau";
import { gradedSentence } from "@/lib/stage1/readback-tidy";
import { parseApaReferenceLine, readbackReadingPhrase } from "@/lib/stage1/readback-reading-label";
import { summaryCardFacts } from "@/lib/stage1/summary-card";

const paperASheet = readFileSync("tests/fixtures/qa-n132/paper-a-assignment.txt", "utf8");
const paperBSheet = readFileSync("tests/fixtures/qa-n132/paper-b-assignment.txt", "utf8");

function paperAReqN132(): AssignmentRequirements {
  const base = emptyRequirements();
  const patch = JSON.parse(readFileSync("tests/fixtures/qa-n132/paper-a-requirements.json", "utf8")) as AssignmentRequirements;
  return { ...base, ...patch };
}

const paperAPlainN132 = {
  ask: "You are writing a position paper that answers the prompt: Are placebo trials in depression treatment studies ethical?",
  mustInclude: [
    "Cadesky, E. (2001). Are placebo-controlled studies ethical in psychiatric research?",
    "Elliott, C., & Weijer, C. (1995). Cruel and unusual treatment",
    "the assigned reading: Glaros, A.G. (2001). A Comment on La Vaque and Rossiter",
    "La Vaque, T.J., & Rossiter, T. (2001). The ethical use of placebo controls in clinical research: the Declaration of Helsinki",
  ],
  graded: [] as string[],
};

const paperBPlainN132 = {
  ask: "Write a 1,200-word paper about Dr. Martin Luther King's protests and Henry David Thoreau's essay 'Civil Disobedience.'",
  mustInclude: [
    "Letter from Birmingham Jail",
    "Civil Disobedience",
    "research the background of Dr. Martin Luther King's protests",
  ],
  graded: [] as string[],
};

function paperAGradingSentence(req: AssignmentRequirements, graded: string[]): string {
  const items = gradedLinesForReadback(req, graded, paperASheet);
  return gradedSentence(items);
}

describe("QA n=132 paper A read-back", () => {
  it("adds sheet format grading when stored rubric and graded are empty", () => {
    const req = paperAReqN132();
    expect(paperAGradingSentence(req, [])).toMatch(/graded so that.*one-point deduction/i);
    const text = readBackParas(req, { plain: paperAPlainN132, sheetText: paperASheet, seed: "16961f2b" }).join(" ");
    expect(text).toMatch(/graded so that|graded on/i);
    expect(text).toMatch(/one-point deduction/i);
    expect(text).not.toMatch(/graded on format\b/i);
  });

  it("replaces lone stored graded format with sheet detail (n=131 shape)", () => {
    const req = paperAReqN132();
    expect(paperAGradingSentence(req, ["format"])).toMatch(/graded so that.*one-point deduction/i);
    expect(paperAGradingSentence(req, ["format"])).not.toMatch(/graded on format\b/i);
    expect(gradedLinesForReadback(req, ["format"], paperASheet)).toEqual([
      "any deviation from the required formatting costs a one-point deduction for each format deviation",
    ]);
  });

  it("uses graded so that when stored graded already holds the detail", () => {
    const req = paperAReqN132();
    const detail = "one-point deduction for each format deviation";
    const sentence = paperAGradingSentence(req, [detail]);
    expect(sentence).toMatch(/^It's graded so that any deviation from the required formatting costs/i);
    expect(sentence).not.toMatch(/graded on one-point deduction/i);
    expect(gradedLinesForReadback(req, [detail], paperASheet)).toHaveLength(1);
  });

  it("lists four readings as titles without citation strings or assigned-reading labels", () => {
    const req = paperAReqN132();
    const text = readBackParas(req, { plain: paperAPlainN132, sheetText: paperASheet, seed: "16961f2b" }).join(" ");
    expect(text).toMatch(/La Vaque/i);
    expect(text).toMatch(/Glaros/i);
    expect(text).toMatch(/Cruel and unusual treatment/i);
    expect(text).toMatch(/placebo-controlled studies ethical in psychiatric research/i);
    expect(text).not.toMatch(/the assigned reading:/i);
    expect(text).not.toMatch(/Cadesky,\s*E\.\s*\(2001\)/);
    expect(text).not.toMatch(/research\?,/i);
    expect(text).toContain("(University of Toronto Scarborough)");
    expect(text).toMatch(/APA 6th format/);
    expect(text).toMatch(/You'll write an 8-page/i);
  });

  it("parses APA reference lines from production wording", () => {
    const parsed = parseApaReferenceLine(
      "Cadesky, E. (2001). Are placebo-controlled studies ethical in psychiatric research?",
    );
    expect(parsed?.title).toMatch(/placebo-controlled studies/i);
    expect(readbackReadingPhrase("the assigned reading: Glaros, A.G. (2001). A Comment on La Vaque and Rossiter")).toBe(
      "A Comment on La Vaque and Rossiter (Glaros, 2001)",
    );
  });
});

describe("QA n=132 paper B read-back", () => {
  it("drops task phrases from strong-answer list", () => {
    const req = paperAReqN132();
    req.course = { value: "English 1010 Composition", source: "extracted", confirmed: true, confidence: 0.9 };
    req.topic = { value: "THE PROTEST MOVEMENT", source: "extracted", confirmed: true, confidence: 0.8 };
    req.citationStyle = { value: "MLA 9", source: "extracted", confirmed: true, confidence: 0.9 };
    req.length = {
      value: { wordsMin: 1200, wordsMax: 1200, raw: "1200 word" },
      source: "extracted",
      confirmed: true,
      confidence: 0.9,
    };
    req.paperType = { value: "essay", source: "extracted", confirmed: true, confidence: 0.9 };
    req.providedReadings = { value: [], source: "extracted", confirmed: true, confidence: 0 };
    req.structuralRequirements = { value: ["works cited"], source: "extracted", confirmed: true, confidence: 0.9 };
    req.dueDate = { value: null, source: "extracted", confirmed: false, confidence: 0 };
    const text = readBackParas(req, { plain: paperBPlainN132, sheetText: paperBSheet, seed: "ba555906" }).join(" ");
    expect(text).toMatch(/Dr\. Martin Luther King's protests/);
    expect(text).toMatch(/Works Cited page/);
    expect(text).toMatch(/A strong answer needs Letter from Birmingham Jail and Civil Disobedience/);
    expect(text).not.toMatch(/research the background/i);
    expect(summaryCardFacts(req, paperBSheet).title).toBe("The Protest Movement");
  });
});