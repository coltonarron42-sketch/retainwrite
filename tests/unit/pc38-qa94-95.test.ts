/**
 * QA walkthrough of PR #93 (papers 9cf5d4cf): #94 source-PDF nag / hidden Begin
 * coaching, #95 dropped Counterargument, plus #96 summary facts and a
 * correction / voice-profile reuse check.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { emptyRequirements, extractedField } from "@/lib/assignment/schema";
import { BEGIN_COACHING } from "@/lib/stage1/chat-copy";
import { isGenericSourceRequirement, namedWorksFrom } from "@/lib/stage1/readings";
import { assignmentSections } from "@/lib/stage1/assignment-sections";

const read = (p: string) => readFileSync(p, "utf8");

const QA_TXT = `English 101 - Argument Essay
Prompt: Should high schools start later in the morning? Write a 3-page argumentative essay (MLA format, 12 pt Times New Roman, double-spaced) taking a clear position on this question. Use at least three credible sources, including one peer-reviewed study. Address at least one counterargument.
Rubric: Thesis (25 pts), Evidence and sources (30 pts), Counterargument (20 pts), Organization (15 pts), Grammar and MLA format (10 pts).
Sections: Introduction with thesis; Body paragraphs with evidence; Counterargument and rebuttal; Conclusion.
Due: December 5.`;

function qaCard() {
  const req = emptyRequirements();
  req.course = extractedField("English 101", 0.9);
  req.paperType = extractedField("argumentative essay", 0.9);
  req.topic = extractedField("Should high schools start later in the morning?", 0.9);
  req.promptQuestion = extractedField("Should high schools start later in the morning?", 0.9);
  req.length = extractedField({ pagesMin: 3, pagesMax: 3, raw: "3-page" }, 0.9);
  req.citationStyle = extractedField("MLA 9" as const, 0.9);
  req.dueDate = extractedField("December 5", 0.9);
  req.structuralRequirements = extractedField(
    ["Introduction with thesis", "Body paragraphs with evidence", "Counterargument and rebuttal", "Conclusion"],
    0.9,
  );
  req.requiredSources = extractedField(
    { countMin: 3, types: "at least three credible sources, including one peer-reviewed study", scholarlyRequired: true },
    0.9,
  );
  req.rubricCriteria = extractedField(
    [
      { name: "Thesis", weight: 25 },
      { name: "Evidence and sources", weight: 30 },
      { name: "Counterargument", weight: 20 },
      { name: "Organization", weight: 15 },
      { name: "Grammar and MLA format", weight: 10 },
    ],
    0.9,
  );
  return req;
}

describe("QA #94: no source-upload step for a generic peer-reviewed requirement", () => {
  it("does not treat 'one peer-reviewed study' as a named course reading", () => {
    expect(isGenericSourceRequirement("one peer-reviewed study")).toBe(true);
    expect(isGenericSourceRequirement("at least three credible sources, including one peer-reviewed study")).toBe(true);
    expect(isGenericSourceRequirement("AAP (2014) policy statement")).toBe(false);
    expect(namedWorksFrom(qaCard(), QA_TXT).join(" ")).not.toMatch(/peer-reviewed/i);
    expect(BEGIN_COACHING).toBe("Begin coaching");
  });
});

describe("QA #95: Stage 2 keeps every section from the Stage 1 summary", () => {
  it("builds four coaching sections including Counterargument and rebuttal", () => {
    const plan = assignmentSections({
      structuralRequirements: qaCard().structuralRequirements.value,
      sheetText: QA_TXT,
    });
    expect(plan).toHaveLength(4);
    expect(plan.map((s) => s.key)).toEqual(["intro", "body", "counterargument", "conclusion"]);
    expect(plan.map((s) => s.title)).toContain("Counterargument and rebuttal");
    const loop = read("components/stages/loop/coaching-loop.tsx");
    expect(loop).toContain("assignmentSections({ sheetText: assignmentText");
    expect(loop).toContain("keys !== want");
  });

  it("a sheet that only names intro, body and conclusion still has three sections", () => {
    const plan = assignmentSections({
      sheetText: "Sections: Introduction; Body; Conclusion.",
    });
    expect(plan.map((s) => s.title)).toEqual(["Introduction", "Body", "Conclusion"]);
    expect(plan).toHaveLength(3);
  });
});

describe("voice profiles are reused across papers", () => {
  it("the user-level voice_profiles upsert is keyed by user_id and an empty corpus does not overwrite", () => {
    const src = read("lib/server/voice/capture.ts");
    expect(src).toContain('.from("voice_profiles")');
    expect(src).toContain("user_id: userId");
    expect(src).toContain('skipped: "empty"');
    expect(src).toMatch(/if \(!corpus\.words\) return \{ ok: true, skipped: "empty" \}/);
    expect(src).toContain('.eq("user_id", userId)');
  });
});

describe("QA #99: never invent Introduction / Body / Conclusion", () => {
  const HISTORY = "History 201. Write a 2-page response paper in APA. Due December 8.";

  it("leaves sections unstated when the sheet named none", () => {
    expect(assignmentSections({ sheetText: HISTORY })).toEqual([]);
  });
});
