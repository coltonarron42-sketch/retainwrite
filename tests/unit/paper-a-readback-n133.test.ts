import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { emptyRequirements, type AssignmentRequirements } from "@/lib/assignment/schema";
import { pauPauNextAsk, readBackParas } from "@/lib/stage1/pau-pau";
import { readbackReadingPhraseFromRow, stripApaBibliographicTail } from "@/lib/stage1/readback-reading-label";
import { assignmentSectionsFromRequirements } from "@/lib/stage1/assignment-sections";
import { citationCardValue, summaryCardFacts } from "@/lib/stage1/summary-card";

const paperASheet = readFileSync("tests/fixtures/qa-n133/paper-a-assignment.txt", "utf8");
const paperBSheet = readFileSync("tests/fixtures/qa-n133/paper-b-assignment.txt", "utf8");
const paperCSheet = readFileSync("tests/fixtures/qa-n133/paper-c-assignment.txt", "utf8");

function reqA(): AssignmentRequirements {
  return {
    ...emptyRequirements(),
    ...JSON.parse(readFileSync("tests/fixtures/qa-n133/paper-a-requirements.json", "utf8")),
  };
}

function reqC(): AssignmentRequirements {
  return {
    ...emptyRequirements(),
    ...JSON.parse(readFileSync("tests/fixtures/qa-n133/paper-c-requirements.json", "utf8")),
  };
}

const apaCadesky =
  "Cadesky, E. (2001). Are placebo-controlled studies ethical in psychiatric research? McGill Journal of Medicine, 6, 56-60.";

describe("QA n=133 paper A strong-answer readings", () => {
  it("strips journal and pages from full APA lines", () => {
    expect(stripApaBibliographicTail("Are placebo-controlled studies ethical in psychiatric research? McGill Journal of Medicine, 6, 56-60")).toBe(
      "Are placebo-controlled studies ethical in psychiatric research?",
    );
    expect(readbackReadingPhraseFromRow({ title: apaCadesky })).toBe(
      "Are placebo-controlled studies ethical in psychiatric research (Cadesky, 2001)",
    );
  });

  it("read-back lists four title-first readings without journal tails", () => {
    const req = reqA();
    const plain = {
      ask: "You are writing a position paper that answers the prompt: Are placebo trials in depression treatment studies ethical?",
      mustInclude: req.providedReadings.value!.map((r) => r.title!),
      graded: [] as string[],
    };
    const text = readBackParas(req, { plain, sheetText: paperASheet, seed: "16961f2b" }).join(" ");
    expect(text).not.toMatch(/McGill Journal|Saturday Night|Applied Psychophysiology/i);
    expect(text).toMatch(/placebo-controlled studies ethical in psychiatric research \(Cadesky, 2001\)/i);
    expect(text).toMatch(/Declaration of Helsinki \(La Vaque/i);
    expect(text).toMatch(/graded so that any deviation from the required formatting costs/i);
    expect(text).toMatch(/APA 6th format/);
    expect(citationCardValue(req.citationStyle.value, paperASheet)).toBe("APA 6th");
  });
});

describe("QA n=133 paper C topic and sections", () => {
  it("does not ask for topic when the sheet lists exactly one numbered option", () => {
    const req = reqC();
    expect(plausibleTopicFails(req)).toBe(true);
    expect(pauPauNextAsk(req, new Set(), paperCSheet)).not.toBe("topic");
  });

  it("sections card and plan keep only the three analysis parts", () => {
    const req = reqC();
    const sections = assignmentSectionsFromRequirements(req, { sheetText: paperCSheet }).map((s) => s.title);
    expect(sections).toHaveLength(3);
    expect(sections.join(" ")).toMatch(/historical context/i);
    expect(sections.join(" ")).not.toMatch(/Works Cited|At least one paraphrase/i);
    const card = summaryCardFacts(req, paperCSheet);
    expect(card.title).toBe("Abraham Lincoln's Gettysburg Address (1863)");
    expect(card.sections).toHaveLength(3);
  });

  it("read-back still calls for two sources and Works Cited page line", () => {
    const req = reqC();
    const plain = {
      ask: "You will research Abraham Lincoln's Gettysburg Address and describe the historical situation, the issues at stake, and the purpose of the argument that make it memorable.",
      mustInclude: [] as string[],
      graded: [] as string[],
    };
    const text = readBackParas(req, { plain, sheetText: paperCSheet, seed: "08c54889" }).join(" ");
    expect(text).toMatch(/at least two sources/i);
    expect(text).toMatch(/Works Cited page/);
    expect(text).toMatch(/historical context section/i);
    expect(text).not.toMatch(/At least one paraphrase/i);
  });
});

describe("QA n=133 paper B regression", () => {
  it("strong answer stays readings-only with King protests in ask", () => {
    const req = reqA();
    req.course = { value: "English 1010 Composition", source: "extracted", confirmed: true, confidence: 0.9 };
    req.topic = { value: "THE PROTEST MOVEMENT", source: "extracted", confirmed: true, confidence: 0.8 };
    req.citationStyle = { value: "MLA 9", source: "extracted", confirmed: true, confidence: 0.9 };
    req.length = { value: { wordsMin: 1200, wordsMax: 1200, raw: "1200" }, source: "extracted", confirmed: true, confidence: 0.9 };
    req.paperType = { value: "essay", source: "extracted", confirmed: true, confidence: 0.9 };
    req.providedReadings = { value: [], source: "extracted", confirmed: true, confidence: 0 };
    req.structuralRequirements = { value: ["works cited"], source: "extracted", confirmed: true, confidence: 0.9 };
    req.dueDate = { value: null, source: "extracted", confirmed: false, confidence: 0 };
    const plain = {
      ask: "Write a 1,200-word paper about Dr. Martin Luther King's protests and Henry David Thoreau's essay 'Civil Disobedience.'",
      mustInclude: ["Civil Disobedience", "Letter from Birmingham Jail", "research the background of Dr. Martin Luther King's protests"],
      graded: [] as string[],
    };
    const text = readBackParas(req, { plain, sheetText: paperBSheet, seed: "ba555906" }).join(" ");
    expect(text).toMatch(/Dr\. Martin Luther King's protests/);
    expect(text).toMatch(/Works Cited page/);
    expect(text).toMatch(/A strong answer needs Civil Disobedience and Letter from Birmingham Jail/i);
    expect(text).not.toMatch(/research the background/i);
    expect(summaryCardFacts(req, paperBSheet).title).toBe("The Protest Movement");
  });
});

function plausibleTopicFails(req: AssignmentRequirements): boolean {
  const topic = req.topic.value ?? "";
  return /[.!?;:]\s+\S/.test(topic.replace(/\b(?:U\.S|Dr|Mr|Mrs|Ms|Prof|St|vs|e\.g|i\.e)\./gi, "X"));
}