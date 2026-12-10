import { describe, expect, it } from "vitest";
import { extractedField, emptyRequirements } from "@/lib/assignment/schema";
import { summarizeWhy } from "@/lib/pau-grade/criterion-assessment";
import { truncateCriterionSnippet } from "@/lib/pau-grade/criterion-snippet";
import { enrichPauGradeSnapshot } from "@/lib/pau-grade/enrich-snapshot";
import {
  MECHANICS_LOW_SCORE_NO_ISSUE_MESSAGE,
  MECHANICS_READ_CLEAN_MESSAGE,
  mechanicsNoteFromDraftTexts,
} from "@/lib/pau-grade/mechanics-draft-note";
import type { PauGradeSnapshot } from "@/lib/pau-grade/types";

function generalGoalsRequirements() {
  const requirements = emptyRequirements();
  requirements.promptQuestion = extractedField("General goals", 0.6, "ai-checker-general-goals");
  return requirements;
}

function fourRowWritingRubricRequirements() {
  const requirements = emptyRequirements();
  requirements.rubricCriteria = extractedField(
    [
      { name: "Thesis", weight: 25, notes: "Clear claim" },
      { name: "Evidence", weight: 25, notes: "Supports claim" },
      { name: "Organization", weight: 25, notes: "Flow" },
      { name: "Mechanics", weight: 25, notes: "Conventions" },
    ],
    0.9,
  );
  return requirements;
}

const CLEAN_DRAFTS = {
  intro: "Schools should start later because teenagers need more sleep to focus in class.",
  body1: "Research shows that sleep loss hurts memory and attention in morning periods.",
  body2: "District pilots that delayed bells reported better attendance and fewer tardies.",
  conclusion: "Therefore, later starts are a practical change for student health.",
};

function mechanicsAt55Snapshot(): PauGradeSnapshot {
  return {
    v: 1,
    at: 1,
    totalPercent: 62,
    reasoning: "mechanics-373",
    basis: "rubric",
    sections: [
      {
        sectionKey: "intro",
        title: "Introduction",
        scorePercent: 80,
        note: "Clear thesis.",
        meetsBar: true,
      },
      {
        sectionKey: "body1",
        title: "Body 1",
        scorePercent: 70,
        note: "Solid example.",
        meetsBar: true,
      },
      {
        sectionKey: "body2",
        title: "Body 2",
        scorePercent: 68,
        note: "Could add specificity.",
        meetsBar: false,
      },
      {
        sectionKey: "conclusion",
        title: "Conclusion",
        scorePercent: 55,
        note: "Mostly correct with minor issues.",
        meetsBar: false,
      },
    ],
  };
}

const SECTION_KEYS = [
  { key: "intro", title: "Introduction", status: "confirmed" as const },
  { key: "body1", title: "Body 1", status: "confirmed" as const },
  { key: "body2", title: "Body 2", status: "confirmed" as const },
  { key: "conclusion", title: "Conclusion", status: "confirmed" as const },
];

function quoteBalance(text: string): number {
  return (text.match(/"/g) ?? []).length;
}

describe("QA #373 Mechanics follow-up (issue comment)", () => {
  it("read clean only when mechanics score is high and no issue is found", () => {
    expect(
      mechanicsNoteFromDraftTexts(CLEAN_DRAFTS, { scorePercent: 90 }),
    ).toBe(MECHANICS_READ_CLEAN_MESSAGE);
    expect(mechanicsNoteFromDraftTexts(CLEAN_DRAFTS, { scorePercent: 55 })).toBe(
      MECHANICS_LOW_SCORE_NO_ISSUE_MESSAGE,
    );
    expect(mechanicsNoteFromDraftTexts(CLEAN_DRAFTS, { scorePercent: 55 })).not.toMatch(/read clean/i);
  });

  it("55% Mechanics via enrich (rubric) never says read clean and Why closes quotes", () => {
    const enriched = enrichPauGradeSnapshot({
      snapshot: mechanicsAt55Snapshot(),
      requirements: fourRowWritingRubricRequirements(),
      sections: SECTION_KEYS,
      drafts: CLEAN_DRAFTS,
    });
    const mechanics = enriched.criteria?.find((row) => row.name === "Mechanics");
    expect(mechanics?.scorePercent).toBe(55);
    expect(mechanics?.missing).not.toMatch(/read clean/i);
    expect(mechanics?.missing).toMatch(/proofread|Mechanics:/i);
    expect(mechanics?.why).toMatch(/versus what is still missing/);
    expect(quoteBalance(mechanics!.why)).toBeGreaterThan(0);
    expect(quoteBalance(mechanics!.why) % 2).toBe(0);
  });

  it("55% Mechanics via enrich (no rubric) never says read clean", () => {
    const snapshot: PauGradeSnapshot = {
      ...mechanicsAt55Snapshot(),
      basis: "student_goals",
      sections: mechanicsAt55Snapshot().sections.map((row) =>
        row.sectionKey === "conclusion" ? { ...row, scorePercent: 55 } : row,
      ),
    };
    const enriched = enrichPauGradeSnapshot({
      snapshot,
      requirements: generalGoalsRequirements(),
      sections: SECTION_KEYS,
      drafts: CLEAN_DRAFTS,
    });
    const mechanics = enriched.criteria?.find((row) => row.name === "Mechanics");
    expect(mechanics?.scorePercent).toBe(55);
    expect(mechanics?.missing).not.toMatch(/read clean/i);
  });

  it("truncateCriterionSnippet and summarizeWhy keep closing quotes on long works lines", () => {
    const long =
      'A readable sentence: "Many drivers in my city complain that bike lanes take away parking and confuse traffic patterns every single morning rush hour."';
    const snippet = truncateCriterionSnippet(long, 80);
    expect(snippet.length).toBeLessThanOrEqual(80);
    expect(quoteBalance(snippet) % 2).toBe(0);
    expect(snippet.endsWith('"') || snippet.includes('…"')).toBe(true);

    const why = summarizeWhy(
      55,
      long,
      MECHANICS_LOW_SCORE_NO_ISSUE_MESSAGE,
    );
    expect(why).toContain("what works");
    expect(quoteBalance(why) % 2).toBe(0);
  });

  it("widened detector quotes comma-splice and run-on patterns", () => {
    const splice =
      "Teenagers need more sleep, they cannot focus when first period starts before sunrise.";
    const flagged = mechanicsNoteFromDraftTexts({ body1: splice }, { scorePercent: 55 });
    expect(flagged).toMatch(/comma splice/i);
    expect(flagged).toContain(`"${splice.trim()}"`);
  });
});