import { describe, expect, it } from "vitest";
import { buildHandGradedModel, rubricTotalsFromRows } from "@/lib/pau-grade/hand-graded-model";
import { buildCriterionAssessment } from "@/lib/pau-grade/criterion-assessment";
import { splitAiCheckerDraft } from "@/lib/ai-checker/split-draft";
import { emptyRequirements, extractedField } from "@/lib/assignment/schema";
import { isSafeInternalPath, safeFormNext, safeInternalPath } from "@/lib/auth/site-url";
import { parseCheckoutCancelPath } from "@/lib/billing/checkout-return-path";
import type { PauGradeSnapshot } from "@/lib/pau-grade/types";
import { studentPaperFromSaved } from "@/lib/papers/student-paper";

describe("AI checker QA 362–364", () => {
  it("#362 export total matches on-screen snapshot percent, not summed rounded rows", () => {
    const criteria = [
      { name: "A", weight: 50, scorePercent: 67, pointsEarned: 34, pointsMax: 50 },
      { name: "B", weight: 50, scorePercent: 77, pointsEarned: 39, pointsMax: 50 },
    ];
    expect(rubricTotalsFromRows(criteria).percent).toBe(73);
    const snapshot: PauGradeSnapshot = {
      v: 1,
      at: 1,
      totalPercent: 72,
      reasoning: "Overall.",
      basis: "rubric",
      sections: [
        { sectionKey: "intro", title: "Introduction", scorePercent: 70, note: "ok", meetsBar: true },
      ],
      criteria: [
        {
          name: "A",
          weight: 50,
          scorePercent: 67,
          works: "w",
          missing: "m",
          where: "Intro",
          why: "y",
          sectionKeys: ["intro"],
        },
        {
          name: "B",
          weight: 50,
          scorePercent: 77,
          works: "w2",
          missing: "m2",
          where: "Intro",
          why: "y2",
          sectionKeys: ["intro"],
        },
      ],
    };
    const paper = studentPaperFromSaved({
      title: "T",
      sections: [{ key: "intro", title: "Introduction", ideas: [], status: "confirmed" }],
      drafts: { intro: "A full intro sentence here." },
      studentSavedOnly: true,
    });
    const model = buildHandGradedModel({ snapshot, paper, letterScale: null });
    expect(model.totalPercent).toBe(72);
    expect(model.rubricPointTotal.earned).toBe(72);
  });

  it("#364 splits three body paragraphs into separate sections with text only under each", () => {
    const draft = ["Intro para one.", "Body para one.", "Body para two.", "Body para three.", "End para."].join(
      "\n\n",
    );
    const { sections, drafts } = splitAiCheckerDraft(draft);
    expect(sections.map((row) => row.title)).toEqual([
      "Introduction",
      "Body 1",
      "Body 2",
      "Body 3",
      "Conclusion",
    ]);
    expect(drafts[sections[3]!.key]).toBe("Body para three.");
    expect(drafts[sections[4]!.key]).toBe("End para.");
    expect(drafts[sections[4]!.key]).not.toContain("Body para three");
  });

  it("#363 no-rubric checker uses default writing criteria and cites mechanics in the draft", () => {
    const requirements = emptyRequirements();
    requirements.promptQuestion = extractedField("General goals", 0.6, "ai-checker-general-goals");
    const { criteria } = buildCriterionAssessment({
      requirements,
      sections: [
        { key: "intro", title: "Introduction", status: "confirmed" },
        { key: "body1", title: "Body 1", status: "confirmed" },
      ],
      sectionResults: [
        { sectionKey: "intro", title: "Introduction", scorePercent: 80, note: "Clear.", meetsBar: true },
        { sectionKey: "body1", title: "Body 1", scorePercent: 70, note: "Thin.", meetsBar: false },
      ],
      openSectionTitles: [],
      drafts: { intro: "Thesis here.", body1: "Evidence shows the pattern in 2024." },
    });
    expect(criteria.map((row) => row.name)).toEqual(["Thesis", "Evidence", "Organization", "Mechanics"]);
    const mechanics = criteria.find((row) => row.name === "Mechanics");
    expect(mechanics?.missing).toMatch(/proofread|Mechanics:|read clean/i);
  });

  it("safeInternalPath and safeFormNext reject unsafe next URLs", () => {
    expect(isSafeInternalPath("/ai-checker/claim")).toBe(true);
    expect(isSafeInternalPath("/\\evil")).toBe(false);
    expect(isSafeInternalPath("//evil.com")).toBe(false);
    expect(isSafeInternalPath("/evil.com\\")).toBe(false);
    expect(safeInternalPath("/\\evil")).toBe("/app");
    expect(safeFormNext("/\\evil")).toBe("/app");
    expect(parseCheckoutCancelPath("/app/checkout")).toBe("/app/checkout");
  });
});