import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  assignmentPreferredExportChoice,
  flowExportChoiceViews,
  orderedExportChoices,
} from "@/lib/flow-checks/export-stage";
import { buildFlowFormattingResult, readingTitlesCitedInDraftText } from "@/lib/flow-checks/formatting";
import {
  FLOW_FORMATTING_QUESTION,
  completeFinalPass,
  emptyFlowProgress,
  flowPhase,
  markFlag,
} from "@/lib/flow-checks/progress";
import { buildFlowSessionView } from "@/lib/flow-checks/session-view";
import { studentDocx, studentPlainTextExport } from "@/lib/papers/student-paper";
import type { FlowFlag } from "@/lib/flow-checks/types";

describe("export stage — Colton acceptance", () => {
  it("(a) formatted docx builds from flow export paper in APA style", () => {
    const result = buildFlowFormattingResult({
      title: "Late start",
      studentName: "Sam",
      citationStyle: "APA 7",
      sections: [{ key: "b1", title: "Body", ideas: [], status: "confirmed" }],
      drafts: { b1: "Schools need more sleep (Lee, 2020)." },
      readings: [{ title: "Sleep Study", notes: "", author: "Lee, A.", year: "2020" }],
      savedSources: [{ title: "Sleep Study", notes: "", author: "Lee, A.", year: "2020" }],
      applyBibliography: true,
      applyInTextCitations: true,
    });
    const bytes = studentDocx(result.paper);
    expect(bytes.byteLength).toBeGreaterThan(100);
    expect(result.paper.citationStyle).toBe("APA 7");
  });

  it("(b) plain text export includes body and reference lines", () => {
    const result = buildFlowFormattingResult({
      title: "T",
      studentName: "Sam",
      citationStyle: "APA 7",
      sections: [{ key: "b1", title: "Body", ideas: [], status: "confirmed" }],
      drafts: { b1: "Claim here (Lee, 2020)." },
      readings: [{ title: "Sleep Study", notes: "", author: "Lee, A.", year: "2020" }],
      savedSources: [{ title: "Sleep Study", notes: "", author: "Lee, A.", year: "2020" }],
      applyBibliography: true,
      applyInTextCitations: false,
    });
    const plain = studentPlainTextExport(result.paper);
    expect(plain).toContain("Claim here");
    expect(plain).toMatch(/References|Works Cited|Bibliography/);
  });

  it("(c) rubric naming PDF lists PDF first and marks preferred", () => {
    expect(assignmentPreferredExportChoice("Submit your final paper as a PDF.", null)).toBe("pdf");
    expect(orderedExportChoices("pdf")[0]).toBe("pdf");
    const views = flowExportChoiceViews({ paperId: "00000000-0000-4000-8000-000000000001", preferred: "pdf" });
    expect(views[0]?.id).toBe("pdf");
    expect(views[0]?.preferred).toBe(true);
  });

  it("(d) flow formatted export routes gate docx, pdf, and plain with 409", () => {
    const src = readFileSync("app/api/papers/[paperId]/export/route.ts", "utf8");
    expect(src).toContain("format=plain");
    expect(src).toContain("isFormattingExportReady");
    expect(src).toMatch(/status:\s*409/);
  });

  it("(e) every parenthetical citation maps to a bibliography entry", () => {
    const reading = {
      title: "Leadership styles",
      notes: "",
      author: "La Vaque, T. J. & Rossiter, T.",
      year: "2001",
    };
    const drafts = {
      b1: "This matters (La Vaque & Rossiter, 2001).",
    };
    expect(readingTitlesCitedInDraftText(drafts, [reading], "APA 7")).toContain("Leadership styles");
    const result = buildFlowFormattingResult({
      title: "T",
      citationStyle: "APA 7",
      sections: [{ key: "b1", title: "Body", ideas: [], status: "confirmed" }],
      drafts,
      readings: [reading],
      savedSources: [reading],
      applyBibliography: true,
      applyInTextCitations: false,
    });
    const lines = result.paper.referenceLines ?? [];
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.join(" ")).toMatch(/La Vaque|Rossiter|2001/);
  });

  it("(f) skipping the last flag lands on flow_clean, not past the Ready question", () => {
    const flags: FlowFlag[] = [{ id: "f1", type: "transition", sectionKey: "intro", sentenceIndex: 0, reason: "r" }];
    const progress = markFlag(emptyFlowProgress(), "f1", "skipped");
    expect(flowPhase(flags, progress, "work")).toBe("flow_clean");
    const view = buildFlowSessionView({
      analysis: { v: 1, flags, at: 1 },
      progress: { ...progress, finalPassDone: true, formattingStage: { style: "APA 7" } },
      sentences: [],
      mode: "work",
      formattingContext: {
        assignmentStyle: null,
        style: "APA 7",
        plan: {
          titlePage: { required: false, enabled: false, needsPrompt: false },
          inTextCitations: { required: false, enabled: false, needsPrompt: false },
          bibliography: { required: false, enabled: false, needsPrompt: false },
        },
        apply: { titlePage: false, inTextCitations: false, bibliography: false },
        needsOptIn: false,
        hasFormattingStyle: true,
        preferredExport: null,
        assignmentText: "",
        formattingRules: null,
      },
    });
    expect(view.phase).toBe("formatting_prompt");
    expect(view.message).toBe(FLOW_FORMATTING_QUESTION);
    const advance = readFileSync("app/api/papers/[paperId]/flow-checks/advance/route.ts", "utf8");
    expect(advance).not.toMatch(
      /markFlag\([\s\S]*allFlagsResolved\(sessionFlags, progress\) && !progress\.finalPassDone[\s\S]*completeFinalPass/,
    );
  });

  it("complete formatting unlocks export_step", () => {
    const legacy = {
      ...completeFinalPass(emptyFlowProgress()),
      formattingConfirmed: true,
    };
    expect(flowPhase([], legacy, "work")).toBe("export_step");
    const ui = readFileSync("components/stages/flow-checks/flow-checks-stage.tsx", "utf8");
    expect(ui).toContain("data-flow-export-step");
    expect(ui).toContain("data-flow-export-copy");
  });
});