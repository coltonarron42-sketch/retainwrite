import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { analyzeFlowHeuristic } from "@/lib/flow-checks/analyze-heuristic";
import { clientSafeFlowChecksPayload } from "@/lib/flow-checks/client-payload";
import { sentenceContextWindow } from "@/lib/flow-checks/context";
import { replaceSectionSentence } from "@/lib/flow-checks/fix";
import { flattenPaperSentences } from "@/lib/flow-checks/paper-sentences";
import {
  FLOW_CLEAN_DECLARATION,
  FLOW_FINAL_PASS_LINE,
  emptyFlowProgress,
  markFlag,
  nextUnresolvedFlag,
  orderFlowFlags,
  parseFlowProgress,
  reviewItems,
  flowPhase,
} from "@/lib/flow-checks/progress";
import { reasonForFlagType } from "@/lib/flow-checks/reasons";
import { buildFlowSessionView, finalPassDoesNotReflag } from "@/lib/flow-checks/session-view";
import type { FlowAnalysis, FlowFlag } from "@/lib/flow-checks/types";
import { PAU_GRADE_SCREEN } from "@/lib/flow-checks/types";
import { sectionContentKey } from "@/lib/papers/draft-box";

const sections = [
  { key: "body1", title: "Body one", kind: "body", status: "confirmed" as const, ideas: ["Sleep helps learning."] },
  { key: "intro", title: "Introduction", kind: "intro", status: "confirmed" as const, ideas: ["Schools should start later."] },
  { key: "end", title: "Conclusion", kind: "conclusion", status: "confirmed" as const, ideas: ["Wrap up."] },
];

const drafts = {
  body1: "Schools need later start times because teens are tired. Short line.",
  intro: "Teenagers need more sleep every night.",
  end: "Later bells help students learn better every day.",
};

const sentences = flattenPaperSentences({ sections, drafts });

describe("A1 ordered typed flags across sections", () => {
  it("orders flags by global sentence position", () => {
    const flags: FlowFlag[] = [
      { id: "b", type: "logic_fit", sectionKey: "end", sentenceIndex: 0, reason: "r" },
      { id: "a", type: "transition", sectionKey: "intro", sentenceIndex: 0, reason: "r" },
    ];
    const ordered = orderFlowFlags(flags, sentences);
    expect(ordered[0]?.sectionKey).toBe("intro");
    expect(ordered.at(-1)?.sectionKey).toBe("end");
    const heur = analyzeFlowHeuristic({ sentences, thesis: "Schools should start later." });
    expect(heur.some((f) => f.type === "transition")).toBe(true);
  });
});

describe("A2 context window prev/next", () => {
  it("shows neighboring sentences around the flagged line", () => {
    const target = sentences.find((row) => row.sectionKey === "body1" && row.sentenceIndex === 1);
    expect(target).toBeTruthy();
    const window = sentenceContextWindow(sentences, { sectionKey: "body1", sentenceIndex: 1 });
    expect(window.current).toMatch(/Short line/);
    expect(window.prev).toMatch(/tired/);
  });

  it("does not show sentences from other sections in prev/next", () => {
    const window = sentenceContextWindow(sentences, { sectionKey: "intro", sentenceIndex: 0 });
    expect(window.current).toMatch(/Teenagers need more sleep/i);
    expect(window.prev).toBeUndefined();
    expect(window.next).toBeUndefined();
  });
});

describe("A3 no auto-replace path and reason per type", () => {
  it("keeps reasons keyed to flag type and has no apply button in the UI", () => {
    expect(reasonForFlagType("transition")).toMatch(/bridge/i);
    expect(reasonForFlagType("thesis_support")).toMatch(/thesis/i);
    expect(reasonForFlagType("repeated_idea")).toMatch(/repeat/i);
    expect(reasonForFlagType("choppy_order")).toMatch(/out of order/i);
    expect(reasonForFlagType("logic_fit")).toMatch(/follow/i);
    expect(reasonForFlagType("intro_conclusion")).toMatch(/intro/i);
    const ui = [
      readFileSync("components/stages/flow-checks/flow-checks-stage.tsx", "utf8"),
      readFileSync("components/stages/flow-checks/flow-check-flag-panel.tsx", "utf8"),
    ].join("\n");
    expect(ui).not.toMatch(/auto-replace|apply suggestion/i);
    expect(ui).toContain("data-flow-fix");
    expect(ui).not.toContain("setDraft(flag.suggestion");
  });
});

describe("A4 fix saves to own section key and skip advances", () => {
  it("replaces one sentence in the section draft and moves to the next flag", () => {
    const updated = replaceSectionSentence(drafts.body1, 1, "A fuller second sentence about sleep.");
    expect(updated).toContain("A fuller second sentence");
    expect(sectionContentKey("body1")).toBe("draft:body1");
    let progress = emptyFlowProgress();
    const flags: FlowFlag[] = [
      { id: "f1", type: "choppy_order", sectionKey: "body1", sentenceIndex: 1, reason: "r" },
      { id: "f2", type: "transition", sectionKey: "intro", sentenceIndex: 0, reason: "r" },
    ];
    expect(nextUnresolvedFlag(flags, progress)?.id).toBe("f1");
    progress = markFlag(progress, "f1", "skipped");
    expect(nextUnresolvedFlag(flags, progress)?.id).toBe("f2");
    const advance = readFileSync("app/api/papers/[paperId]/flow-checks/advance/route.ts", "utf8");
    expect(advance).toContain("sectionContentKey(flag.sectionKey)");
    expect(advance).not.toContain("runFlowAnalysis");
  });
});

describe("A5 formatting prompt and read-only review", () => {
  it("moves to formatting after flags are resolved and keeps review read-only", () => {
    const flags: FlowFlag[] = [
      { id: "f1", type: "transition", sectionKey: "intro", sentenceIndex: 0, reason: "r" },
    ];
    const progress = markFlag(emptyFlowProgress(), "f1", "fixed");
    const analysis: FlowAnalysis = { v: 1, flags, at: 1 };
    expect(flowPhase(flags, progress, "work")).toBe("flow_clean");
    const view = buildFlowSessionView({
      analysis,
      progress: { ...progress, finalPassDone: true },
      sentences,
      mode: "work",
    });
    expect(view.phase).toBe("formatting_style_pick");
    const review = buildFlowSessionView({ analysis, progress, sentences, mode: "review" });
    expect(review.readOnly).toBe(true);
    expect(reviewItems(flags, progress, sentences)).toHaveLength(1);
    expect(readFileSync("components/stages/flow-checks/flow-checks-stage.tsx", "utf8")).toContain("data-flow-formatting-prompt");
  });
});

describe("A6 final pass never re-flags", () => {
  it("marks final pass without opening new flags", () => {
    const flags: FlowFlag[] = [{ id: "f1", type: "logic_fit", sectionKey: "body1", sentenceIndex: 0, reason: "r" }];
    const progress = markFlag(emptyFlowProgress(), "f1", "skipped");
    expect(finalPassDoesNotReflag(flags, progress)).toBe(true);
    expect(FLOW_FINAL_PASS_LINE).toMatch(/one last time/i);
    expect(flowPhase(flags, progress, "work")).toBe("flow_clean");
  });
});

describe("A7 pau_grade route", () => {
  it("keeps the grade page and removes the legacy flow-checks grade action", () => {
    expect(PAU_GRADE_SCREEN).toBe("pau_grade");
    const advance = readFileSync("app/api/papers/[paperId]/flow-checks/advance/route.ts", "utf8");
    expect(advance).not.toMatch(/action === "grade"/);
    expect(readFileSync("app/app/papers/[paperId]/pau-grade/page.tsx", "utf8")).toContain("PauGradeStage");
  });
});

describe("A8 resume at next open flag", () => {
  it("parses saved progress and opens the next unresolved flag", () => {
    const raw = JSON.stringify({ v: 1, resolved: { f1: "fixed" } });
    const progress = parseFlowProgress(raw);
    const flags: FlowFlag[] = [
      { id: "f1", type: "transition", sectionKey: "intro", sentenceIndex: 0, reason: "r" },
      { id: "f2", type: "choppy_order", sectionKey: "body1", sentenceIndex: 1, reason: "r" },
    ];
    expect(nextUnresolvedFlag(flags, progress)?.id).toBe("f2");
  });
});

describe("A9 zero flags", () => {
  it("goes to flow clean when there are no flags", () => {
    const analysis: FlowAnalysis = { v: 1, flags: [], at: 1 };
    const view = buildFlowSessionView({ analysis, progress: emptyFlowProgress(), sentences, mode: "work" });
    expect(view.phase).toBe("flow_clean");
    expect(view.message).toBe(FLOW_CLEAN_DECLARATION);
  });
});

describe("flow checks open caches analysis once", () => {
  it("writes analysis on first open and only re-runs changed sections after edits", () => {
    const open = readFileSync("app/api/papers/[paperId]/flow-checks/open/route.ts", "utf8");
    expect(open).toMatch(/let analysis = await readFlowAnalysis/);
    expect(open).toContain("planFlowChecksOpen");
    expect(open).toMatch(/full_initial[\s\S]*await runFlowAnalysis[\s\S]*writeFlowAnalysis/);
    expect(open).toContain("runFlowAnalysisForSections");
    expect(open).toContain("changedSectionKeys");
    expect(open).not.toMatch(/void runFlowAnalysis/);
    expect(readFileSync("lib/server/flow-checks/run-analysis.ts", "utf8")).toContain("runFlowAnalysisForSections");
  });
});

describe("client payload omits analysis internals", () => {
  it("strips analysis and ghost keys from API payloads", () => {
    const safe = clientSafeFlowChecksPayload({
      ok: true,
      phase: "flag",
      analysis: { flags: [] },
      ghostStructure: {},
      rawFlags: [],
    });
    expect(safe).not.toHaveProperty("analysis");
    expect(safe).not.toHaveProperty("ghostStructure");
    expect(safe).not.toHaveProperty("rawFlags");
    const open = readFileSync("app/api/papers/[paperId]/flow-checks/open/route.ts", "utf8");
    expect(open).toContain("buildFlowChecksSessionView");
    expect(readFileSync("lib/flow-checks/open-plan.ts", "utf8")).toContain("reuse_cached");
    expect(open).toContain("runFlowAnalysisForSections");
    expect(open).not.toMatch(/void runFlowAnalysis/);
    expect(open).not.toContain("runFlowAnalysisHeuristic({");
    expect(readFileSync("lib/flow-checks/types.ts", "utf8")).toContain("server:flow_checks_analysis");
  });
});