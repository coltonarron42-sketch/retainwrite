import { describe, expect, it } from "vitest";
import { extractedField, emptyRequirements } from "@/lib/assignment/schema";
import { BIGGEST_OPPORTUNITY_WHY, summarizeWhy } from "@/lib/pau-grade/criterion-assessment";
import { truncateCriterionSnippet } from "@/lib/pau-grade/criterion-snippet";
import { enrichPauGradeSnapshot } from "@/lib/pau-grade/enrich-snapshot";
import {
  detectMechanicsIssue,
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
    expect(mechanics?.why).toBe(BIGGEST_OPPORTUNITY_WHY);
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

  it("does not flag clean sentences and does flag true splices and run-ons", () => {
    const clean = [
      "In conclusion, bike lanes make streets safer for everyone who uses them.",
      "However, the data show a clear pattern in the results.",
      "For example, teens sleep less during the school week than on weekends.",
      "First, the district surveyed families about start times.",
      "Also, later bells reduced tardies across the district.",
      "Because teens need sleep, schools should start later in the day.",
      "When classes begin early, students struggle to stay awake.",
      "If districts delay bells, attendance usually improves.",
      "Although the change costs money, families support it.",
      "My city, Portland, has many bike lanes for commuters.",
      "Mayor Chen, a longtime cyclist, supported the new lanes.",
      "Researchers measured sleep, focus, and attendance during the semester.",
    ];
    for (const sentence of clean) {
      expect(detectMechanicsIssue(sentence), sentence).toBeNull();
    }

    const splices = [
      "Teens need sleep, they cannot focus in the morning.",
      "The city built lanes, drivers complain about the parking.",
      "Students were tired, they left class early.",
      "I went to the store, I bought some milk.",
      "She loves pizza, he prefers pasta.",
      "The rain stopped, the sun came out.",
      "My phone died, I had to walk home.",
    ];
    for (const sentence of splices) {
      const issue = detectMechanicsIssue(sentence);
      expect(issue, sentence).toMatch(/comma splice/i);
    }

    const runOn =
      "Students stay up late they cannot focus in class the next morning this pattern repeats across the week when districts refuse later bells for teenagers who need more sleep than adults do every single night before school starts each day.";
    expect(runOn.split(/\s+/).length).toBeGreaterThanOrEqual(40);
    expect(detectMechanicsIssue(runOn)).toMatch(/run-on/i);
  });

  it("enrich: clean draft at 55% is generic, at 90% reads clean, 87% lowest row does not", () => {
    const cleanDraft = {
      intro: "Schools should start later because teenagers need more sleep to focus in class.",
      body1: "Research shows that sleep loss hurts memory and attention in morning periods.",
      body2: "District pilots that delayed bells reported better attendance and fewer tardies.",
      conclusion: "In conclusion, bike lanes make streets safer for everyone who uses them.",
    };
    const base = mechanicsAt55Snapshot();

    const at55 = enrichPauGradeSnapshot({
      snapshot: {
        ...base,
        sections: base.sections.map((row) =>
          row.sectionKey === "conclusion" ? { ...row, scorePercent: 55 } : { ...row, scorePercent: 80 },
        ),
      },
      requirements: fourRowWritingRubricRequirements(),
      sections: SECTION_KEYS,
      drafts: cleanDraft,
    });
    const low = at55.criteria?.find((row) => row.name === "Mechanics");
    expect(low?.scorePercent).toBe(55);
    expect(low?.missing).toBe(MECHANICS_LOW_SCORE_NO_ISSUE_MESSAGE);
    expect(low?.missing).not.toMatch(/read clean/i);
    expect(low?.missing).not.toContain("bike lanes");

    const at90 = enrichPauGradeSnapshot({
      snapshot: {
        ...base,
        sections: base.sections.map((row) => {
          if (row.sectionKey === "conclusion") return { ...row, scorePercent: 90 };
          if (row.sectionKey === "intro") return { ...row, scorePercent: 70 };
          return { ...row, scorePercent: 92 };
        }),
      },
      requirements: fourRowWritingRubricRequirements(),
      sections: SECTION_KEYS,
      drafts: cleanDraft,
    });
    const high = at90.criteria?.find((row) => row.name === "Mechanics");
    expect(high?.scorePercent).toBe(90);
    expect(high?.highlight).not.toBe("biggest_opportunity");
    expect(high?.missing).toBe(MECHANICS_READ_CLEAN_MESSAGE);

    const at87 = enrichPauGradeSnapshot({
      snapshot: {
        ...base,
        sections: base.sections.map((row) =>
          row.sectionKey === "conclusion" ? { ...row, scorePercent: 87 } : { ...row, scorePercent: 95 },
        ),
      },
      requirements: fourRowWritingRubricRequirements(),
      sections: SECTION_KEYS,
      drafts: cleanDraft,
    });
    const lowest = at87.criteria?.find((row) => row.name === "Mechanics");
    expect(lowest?.scorePercent).toBe(87);
    expect(lowest?.highlight).toBe("biggest_opportunity");
    expect(lowest?.why).toBe(BIGGEST_OPPORTUNITY_WHY);
    expect(lowest?.why).not.toMatch(/meets the bar/i);
    expect(lowest?.missing).not.toMatch(/read clean/i);
    expect(lowest?.missing).toBe(MECHANICS_LOW_SCORE_NO_ISSUE_MESSAGE);
    expect(lowest?.works).not.toMatch(/read clean|meets the bar|punctuated consistently/i);
  });

  it("87% biggest-opportunity row has no bar or read-clean wording on why, works, or missing", () => {
    const cleanDraft = {
      intro: "Schools should start later because teenagers need more sleep.",
      body1: "Research shows sleep loss hurts morning focus.",
      body2: "Delayed bells improved attendance in pilot districts.",
      conclusion: "In conclusion, bike lanes make streets safer for everyone who uses them.",
    };
    const enriched = enrichPauGradeSnapshot({
      snapshot: {
        ...mechanicsAt55Snapshot(),
        sections: mechanicsAt55Snapshot().sections.map((row) =>
          row.sectionKey === "conclusion" ? { ...row, scorePercent: 87 } : { ...row, scorePercent: 95 },
        ),
      },
      requirements: fourRowWritingRubricRequirements(),
      sections: SECTION_KEYS,
      drafts: cleanDraft,
    });
  const row = enriched.criteria?.find((r) => r.highlight === "biggest_opportunity");
    expect(row).toBeDefined();
    for (const line of [row!.why, row!.works, row!.missing]) {
      expect(line).not.toMatch(/meets the bar/i);
      expect(line).not.toMatch(/read clean/i);
    }
    expect(row!.why).toBe(BIGGEST_OPPORTUNITY_WHY);
  });
});