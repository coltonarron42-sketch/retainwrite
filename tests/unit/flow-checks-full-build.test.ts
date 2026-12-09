import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  bibliographyLine,
  buildFlowFormattingResult,
  inTextCitation,
  readingMentionedInText,
} from "@/lib/flow-checks/formatting";
import { analyzeFlowHeuristic } from "@/lib/flow-checks/analyze-heuristic";
import { clientCoachingView, shortTransitionCoaching } from "@/lib/flow-checks/reasons";
import {
  FLOW_CLEAN_DECLARATION,
  FLOW_FORMATTING_QUESTION,
  allFlagsResolved,
  completeFinalPass,
  emptyFlowProgress,
  flowPhase,
  markFlag,
} from "@/lib/flow-checks/progress";
import { buildFlowSessionView } from "@/lib/flow-checks/session-view";
import type { FlowFlag } from "@/lib/flow-checks/types";
import { COACHING_CONCEPT_LEAD_IN } from "@/lib/flow-checks/coaching-pattern";
import { showContinueDrafting } from "@/lib/drafting/continue-draft";

describe("short type-matched coaching", () => {
  it("uses a short bridge for transition flags and concept lead-in for other types", () => {
    const transition = clientCoachingView({
      id: "t",
      type: "transition",
      sectionKey: "b1",
      sentenceIndex: 0,
      reason: "r",
      transitionHint: "Meanwhile the gardeners moved to the next bed.",
    });
    expect(transition.structureNote).toBeNull();
    expect(transition.exampleSentence).toMatch(/Try bridging/);
    expect(shortTransitionCoaching("Meanwhile the gardeners moved").split(/\s+/).length).toBeLessThan(15);

    const concept = clientCoachingView({
      id: "c",
      type: "thesis_support",
      sectionKey: "b1",
      sentenceIndex: 0,
      reason: "r",
      conceptExample: "Because the river flooded, hikers saw why the trail closed.",
    });
    expect(concept.leadIn).toBe(COACHING_CONCEPT_LEAD_IN);
  });
});

describe("intro_conclusion coverage", () => {
  it("heuristic can emit intro_conclusion and session recognizes the type", () => {
    const sections = [
      { key: "intro", title: "Intro", kind: "intro", status: "confirmed" as const, ideas: [] },
      { key: "end", title: "End", kind: "conclusion", status: "confirmed" as const, ideas: [] },
    ];
    const drafts = {
      intro: "Schools must adopt healthier lunch programs across every district.",
      end: "The stock market volatility affected technology shares worldwide.",
    };
    const sentences = [
      {
        globalIndex: 0,
        sectionKey: "intro",
        sectionTitle: "Intro",
        sectionKind: "intro",
        sentenceIndex: 0,
        text: drafts.intro,
      },
      {
        globalIndex: 1,
        sectionKey: "end",
        sectionTitle: "End",
        sectionKind: "conclusion",
        sentenceIndex: 0,
        text: drafts.end,
      },
    ];
    const flags = analyzeFlowHeuristic({ sentences, thesis: "Lunch programs" });
    expect(flags.some((f) => f.type === "intro_conclusion")).toBe(true);
  });
});

describe("auto-advance to formatting after flags", () => {
  it("lands on formatting_prompt once every flag is resolved and final pass is done", () => {
    const flags: FlowFlag[] = [{ id: "f1", type: "transition", sectionKey: "intro", sentenceIndex: 0, reason: "r" }];
    let progress = markFlag(emptyFlowProgress(), "f1", "fixed");
    progress = completeFinalPass(progress);
    expect(flowPhase(flags, progress, "work")).toBe("formatting_prompt");
    const view = buildFlowSessionView({
      analysis: { v: 1, flags, at: 1 },
      progress,
      sentences: [],
      mode: "work",
    });
    expect(view.message).toBe(FLOW_FORMATTING_QUESTION);
    expect(view.flowCleanNote).toBe(FLOW_CLEAN_DECLARATION);
    const ui = readFileSync("components/stages/flow-checks/flow-checks-stage.tsx", "utf8");
    expect(ui).not.toContain("data-flow-final-pass-done");
    expect(ui).not.toMatch(/data-flow-pau-grade[^\-]/);
    expect(ui).toContain("data-flow-formatting-confirm");
  });
});

describe("formatting and citations from saved readings only", () => {
  it("never invents author metadata and lists incomplete entries", () => {
    const reading = { title: "Sleep and Learning (Smith 2019)", url: "", notes: "class PDF" };
    const entry = bibliographyLine(reading, "APA 7");
    expect(entry.line).toMatch(/2019/);
    expect(entry.line).not.toMatch(/Invented/);
    const bare = bibliographyLine({ title: "Mystery article" }, "APA 7");
    expect(bare.needsDetails).toBe(true);
    expect(inTextCitation({ title: "Mystery article" }, "APA 7")).toBeNull();
    expect(
      readingMentionedInText({ title: "Sleep and Learning" }, "Students cited Sleep and Learning in class."),
    ).toBe(true);

    const result = buildFlowFormattingResult({
      title: "Paper",
      sections: [{ key: "b1", title: "Body", status: "confirmed", ideas: ["Sleep and Learning matters"] }],
      drafts: {
        b1: "Researchers note that Sleep and Learning ties together in this section.",
      },
      readings: [reading, { title: "Mystery article" }],
      citationStyle: "APA 7",
    });
    expect(result.missingDetails).toContain("Mystery article");
    expect(result.bibliography.length).toBe(2);
    const refs = result.paper.sections.find((s) => s.title === "References");
    expect(refs?.text).toMatch(/Mystery article/);
    expect(readFileSync("lib/flow-checks/types.ts", "utf8")).toContain("server:flow_checks_formatting");
  });
});

describe("My Papers continue flow checks (#280)", () => {
  it("shows continue drafting for Flow checks list status", () => {
    expect(
      showContinueDrafting({
        sections: [{ key: "b1", title: "Body", kind: "body", status: "confirmed" }],
        drafts: {},
        listStatus: "Flow checks",
      }),
    ).toBe(true);
  });
});

describe("all flags resolved helper", () => {
  it("treats an empty flag list as resolved", () => {
    expect(allFlagsResolved([], emptyFlowProgress())).toBe(true);
    expect(flowPhase([], emptyFlowProgress(), "work")).toBe("flow_clean");
  });
});