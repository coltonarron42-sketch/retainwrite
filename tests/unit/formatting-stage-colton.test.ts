import { describe, expect, it } from "vitest";
import type { AssignmentRequirements } from "@/lib/assignment/schema";
import { buildFlowFormattingResult } from "@/lib/flow-checks/formatting";
import {
  assignmentCitationStyle,
  evaluateFormattingComplete,
  formattingItemPlan,
  proseChangesBeyondCitations,
  sectionProseMap,
  setFormattingStyleOnProgress,
  styleChoiceToCitationStyle,
} from "@/lib/flow-checks/formatting-stage";
import { flowFormattingContext } from "@/lib/flow-checks/flow-formatting-context";
import { completeFinalPass, emptyFlowProgress, flowPhase } from "@/lib/flow-checks/progress";

function minimalRequirements(overrides?: Partial<AssignmentRequirements>): AssignmentRequirements {
  const blank = {
    value: null,
    confidence: 0,
    source: "inferred",
    confirmed: false,
  } as const;
  return {
    citationStyle: { ...blank, value: null },
    citationStyleOther: { ...blank, value: null },
    formattingRules: { ...blank, value: null },
    providedReadings: { ...blank, value: [] },
    providedSources: { ...blank, value: [] },
    topic: blank,
    promptQuestion: blank,
    course: blank,
    dueDate: blank,
    instructor: blank,
    ...overrides,
  } as AssignmentRequirements;
}

describe("formatting stage — Colton acceptance", () => {
  it("(a) rubric naming MLA skips the question and resolves MLA 9", () => {
    const requirements = minimalRequirements({
      citationStyle: {
        value: "MLA 9",
        confidence: 1,
        source: "extracted",
        confirmed: true,
      },
    });
    const style = assignmentCitationStyle(requirements, "");
    expect(style).toBe("MLA 9");
    const progress = completeFinalPass(emptyFlowProgress());
    const ctx = flowFormattingContext({
      progress,
      requirements,
      assignmentText: "",
      formattingRules: null,
    });
    expect(ctx.assignmentStyle).toBe("MLA 9");
    expect(ctx.hasFormattingStyle).toBe(true);
    expect(flowPhase([], progress, "work", { assignmentStyle: ctx.assignmentStyle, needsOptIn: ctx.needsOptIn, hasFormattingStyle: ctx.hasFormattingStyle })).toBe(
      "formatting_opt_in",
    );
    expect(flowPhase([], progress, "work", { assignmentStyle: ctx.assignmentStyle, needsOptIn: false, hasFormattingStyle: true })).toBe(
      "formatting_prompt",
    );
  });

  it("(b) no style named shows style pick; No preference stores APA 7", () => {
    let progress = completeFinalPass(emptyFlowProgress());
    expect(
      flowPhase([], progress, "work", {
        assignmentStyle: null,
        needsOptIn: false,
        hasFormattingStyle: false,
      }),
    ).toBe("formatting_style_pick");
    progress = setFormattingStyleOnProgress(progress, "none");
    expect(progress.formattingStage?.style).toBe("APA 7");
    expect(styleChoiceToCitationStyle("none")).toBe("APA 7");
  });

  it("(c) chosen style persists on progress reload parse", () => {
    const progress = setFormattingStyleOnProgress(completeFinalPass(emptyFlowProgress()), "chicago");
    const raw = JSON.stringify(progress);
    const parsed = JSON.parse(raw) as typeof progress;
    expect(parsed.formattingStage?.style).toBe("Chicago 17 Notes");
  });

  it("(d) required bibliography missing keeps formatting incomplete", () => {
    const plan = formattingItemPlan({
      assignmentText: "Include a Works Cited page.",
      formattingRules: null,
      citationStyle: "MLA 9",
      savedSourceCount: 0,
      optIns: {},
    });
    expect(plan.bibliography.required).toBe(true);
    const result = buildFlowFormattingResult({
      title: "Test",
      studentName: "Student",
      instructorName: null,
      course: null,
      due: null,
      citationStyle: "MLA 9",
      formattingRules: null,
      assignmentText: "",
      sections: [{ key: "b1", title: "Body", ideas: [], status: "confirmed" }],
      drafts: { b1: "One sentence." },
      readings: [],
      savedSources: [],
      applyBibliography: true,
      applyInTextCitations: false,
      applyTitlePage: false,
    });
    expect(evaluateFormattingComplete(result, plan)).toBe(false);
  });

  it("(e) non-rubric items without sources prompt yes/no until answered", () => {
    const plan = formattingItemPlan({
      assignmentText: "Write an essay.",
      formattingRules: null,
      citationStyle: "MLA 9",
      savedSourceCount: 0,
      optIns: {},
    });
    expect(plan.titlePage.needsPrompt).toBe(true);
    expect(plan.bibliography.needsPrompt).toBe(true);
    const answered = formattingItemPlan({
      assignmentText: "Write an essay.",
      formattingRules: null,
      citationStyle: "MLA 9",
      savedSourceCount: 0,
      optIns: { titlePage: false, inTextCitations: false, bibliography: false },
    });
    expect(answered.titlePage.needsPrompt).toBe(false);
    expect(answered.bibliography.enabled).toBe(false);
  });

  it("(f) formatting does not change student prose beyond parenthetical citations", () => {
    const drafts = { b1: "School lunch helps students focus." };
    const before = sectionProseMap(drafts);
    const result = buildFlowFormattingResult({
      title: "Lunch",
      studentName: "Sam",
      instructorName: null,
      course: null,
      due: null,
      citationStyle: "APA 7",
      formattingRules: null,
      assignmentText: "",
      sections: [{ key: "b1", title: "Body", ideas: ["lunch"], status: "confirmed" }],
      drafts,
      readings: [{ title: "Nutrition Study", notes: "", author: "Lee", year: "2020" }],
      savedSources: [{ title: "Nutrition Study", notes: "", author: "Lee", year: "2020" }],
      applyInTextCitations: true,
      applyBibliography: true,
      applyTitlePage: false,
    });
    const after = sectionProseMap(
      Object.fromEntries(result.paper.sections.map((s) => [s.key, s.text])),
    );
    expect(proseChangesBeyondCitations(before, after)).toBe(false);
  });
});