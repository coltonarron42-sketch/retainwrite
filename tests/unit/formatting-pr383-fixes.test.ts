import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildFlowFormattingResult } from "@/lib/flow-checks/formatting";
import {
  flowFormattedPortalBuildFlags,
  formattingApplyFlags,
  formattingItemPlan,
  isFormattingExportReady,
  isLegacyFormattingComplete,
} from "@/lib/flow-checks/formatting-stage";
import { flowPhase, completeFinalPass, emptyFlowProgress } from "@/lib/flow-checks/progress";
import { needsTitlePage } from "@/lib/skeleton/sections";

describe("PR #383 review fixes", () => {
  it("export route returns 409 when formatting is incomplete and rebuilds with saved flags", () => {
    const src = readFileSync("app/api/papers/[paperId]/export/route.ts", "utf8");
    expect(src).toContain("isFormattingExportReady");
    expect(src).toContain("Formatting is not complete yet");
    expect(src).toContain("flowFormattedPortalBuildFlags");
    expect(src).toMatch(/status:\s*409/);

    const plan = formattingItemPlan({
      assignmentText: "Essay.",
      formattingRules: null,
      citationStyle: "MLA 9",
      savedSourceCount: 0,
      optIns: { bibliography: false, titlePage: false, inTextCitations: false },
    });
    const apply = formattingApplyFlags(plan);
    const progress = {
      v: 1 as const,
      resolved: {},
      finalPassDone: true,
      formattingStage: {
        style: "MLA 9",
        complete: true,
        optIns: { bibliography: false, titlePage: false, inTextCitations: false },
      },
    };
    const flags = flowFormattedPortalBuildFlags(progress, apply, "MLA 9");
    expect(flags.applyBibliography).toBe(false);
    expect(flags.citationStyleOverride).toBe("MLA 9");

    const built = buildFlowFormattingResult({
      title: "T",
      studentName: "Sam",
      instructorName: null,
      course: null,
      due: null,
      citationStyle: "MLA 9",
      formattingRules: null,
      assignmentText: "",
      sections: [{ key: "b1", title: "Body", ideas: [], status: "confirmed" }],
      drafts: { b1: "A claim." },
      readings: [],
      savedSources: [],
      applyBibliography: flags.applyBibliography,
      applyInTextCitations: flags.applyInTextCitations,
      applyTitlePage: flags.applyTitlePage,
    });
    expect(built.paper.referenceLines).toBeUndefined();

    const advance = readFileSync("app/api/papers/[paperId]/flow-checks/advance/route.ts", "utf8");
    expect(advance).toMatch(/if \(complete\)[\s\S]*writeFlowFormatting/);
  });

  it("legacy formattingConfirmed without formattingStage is export-ready", () => {
    const legacy = {
      ...completeFinalPass(emptyFlowProgress()),
      formattingConfirmed: true,
    };
    expect(isLegacyFormattingComplete(legacy)).toBe(true);
    expect(isFormattingExportReady(legacy)).toBe(true);
    expect(flowPhase([], legacy, "work")).toBe("formatting_result");
    expect(
      flowFormattedPortalBuildFlags(legacy, { titlePage: false, inTextCitations: true, bibliography: true }, "APA 7"),
    ).toEqual({ citationStyleOverride: "APA 7" });
  });

  it("incomplete formattingStage blocks export", () => {
    const progress = {
      ...completeFinalPass(emptyFlowProgress()),
      formattingStage: { style: "APA 7", complete: false },
    };
    expect(isFormattingExportReady(progress)).toBe(false);
  });

  it("APA / no preference does not make title page required — rubric wording only", () => {
    expect(needsTitlePage({ citationStyle: "APA 7" })).toBe(false);
    const plan = formattingItemPlan({
      assignmentText: "Write a short essay.",
      formattingRules: null,
      citationStyle: "APA 7",
      savedSourceCount: 0,
      optIns: {},
    });
    expect(plan.titlePage.required).toBe(false);
    expect(plan.titlePage.needsPrompt).toBe(true);
    expect(needsTitlePage({ formattingRules: ["Include a title page"] })).toBe(true);
  });
});