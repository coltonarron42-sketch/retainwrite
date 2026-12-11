import { unzipSync } from "fflate";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  applyReadingsToSections,
  bibliographyLine,
  buildFlowFormattingResult,
  draftHashesMatch,
  formattedExportPaper,
  inTextCitation,
  literalAuthorFromSaved,
  readingNamedInSentence,
} from "@/lib/flow-checks/formatting";
import { analyzeFlowHeuristic } from "@/lib/flow-checks/analyze-heuristic";
import { clientCoachingView } from "@/lib/flow-checks/reasons";
import {
  FLOW_CLEAN_DECLARATION,
  allFlagsResolved,
  completeFinalPass,
  emptyFlowProgress,
  flowPhase,
  markFlag,
} from "@/lib/flow-checks/progress";
import { formattingItemPlan } from "@/lib/flow-checks/formatting-stage";
import { buildFlowSessionView } from "@/lib/flow-checks/session-view";
import type { FlowFlag } from "@/lib/flow-checks/types";
import { COACHING_CONCEPT_LEAD_IN, OFF_TOPIC_COACHING_EXAMPLES } from "@/lib/flow-checks/coaching-pattern";
import { showContinueDrafting } from "@/lib/drafting/continue-draft";
import { formattingOptionsFromRules, studentDocx, studentPaperFromSaved } from "@/lib/papers/student-paper";

describe("short type-matched coaching", () => {
  it("keeps the reason short and shows a complete transition example sentence", () => {
    const hint = "Meanwhile the gardeners moved to the next bed before we planted beans.";
    const transition = clientCoachingView({
      id: "t",
      type: "transition",
      sectionKey: "b1",
      sentenceIndex: 0,
      reason: "r",
      transitionHint: hint,
    });
    expect(transition.structureNote).toBeTruthy();
    expect(transition.exampleSentence).toBe(hint);
    expect(transition.exampleSentence).not.toMatch(/…/);

    const concept = clientCoachingView({
      id: "c",
      type: "thesis_support",
      sectionKey: "b1",
      sentenceIndex: 0,
      reason: "r",
      conceptExample: "Because the river flooded, hikers saw why the trail closed.",
    });
    expect(concept.leadIn).toBe(COACHING_CONCEPT_LEAD_IN);
    expect(concept.structureNote).toBeTruthy();
  });
});

describe("intro_conclusion coverage", () => {
  it("heuristic can emit intro_conclusion and session recognizes the type", () => {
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
  it("lands on style pick once flags are resolved and final pass is done (no assignment style)", () => {
    const flags: FlowFlag[] = [{ id: "f1", type: "transition", sectionKey: "intro", sentenceIndex: 0, reason: "r" }];
    let progress = markFlag(emptyFlowProgress(), "f1", "fixed");
    progress = completeFinalPass(progress);
    expect(
      flowPhase(flags, progress, "work", {
        assignmentStyle: null,
        needsOptIn: false,
        hasFormattingStyle: false,
      }),
    ).toBe("formatting_style_pick");
    const view = buildFlowSessionView({
      analysis: { v: 1, flags, at: 1 },
      progress,
      sentences: [],
      mode: "work",
      formattingContext: {
        assignmentStyle: null,
        style: null,
        plan: formattingItemPlan({
          assignmentText: "",
          formattingRules: null,
          citationStyle: null,
          savedSourceCount: 0,
        }),
        apply: { titlePage: false, inTextCitations: false, bibliography: false },
        needsOptIn: false,
        hasFormattingStyle: false,
        preferredExport: null,
        assignmentText: "",
        formattingRules: null,
      },
    });
    expect(view.phase).toBe("formatting_style_pick");
    const ui = readFileSync("components/stages/flow-checks/flow-checks-stage.tsx", "utf8");
    expect(ui).toContain("data-flow-final-pass-done");
    expect(ui).toContain("data-flow-formatting-confirm");
    expect(ui).toContain("data-flow-formatting-style-pick");
  });
});

describe("citation insertion strictness", () => {
  const reading = { title: "Servant Leadership and Community Engagement (Goleman 2014)", notes: "" };
  const sections = [{ key: "b1", title: "Body", status: "confirmed" as const, ideas: ["Servant Leadership and Community Engagement"] }];

  it("does not cite every sentence when only locked notes name the reading", () => {
    const applied = applyReadingsToSections({
      sections,
      drafts: { b1: "First sentence here. Second sentence here." },
      readings: [reading],
      citationStyle: "APA 7",
    });
    expect(applied.inserted).toHaveLength(0);
    expect(applied.drafts.b1).not.toMatch(/\(Goleman/);
  });

  it("inserts at most once in the sentence that names the reading", () => {
    const applied = applyReadingsToSections({
      sections: [{ key: "b1", title: "Body", status: "confirmed", ideas: [] }],
      drafts: {
        b1: "Intro line. Servant Leadership and Community Engagement shaped the project. Another line.",
      },
      readings: [reading],
      citationStyle: "APA 7",
    });
    expect(applied.inserted).toHaveLength(1);
    expect(applied.inserted[0]?.sentenceIndex).toBe(1);
    expect(applied.drafts.b1).toMatch(/\(Goleman, 2014\)/);
    expect(applied.drafts.b1?.match(/\(Goleman, 2014\)/g)?.length).toBe(1);
  });

  it("uses literal author only and never the full title as author", () => {
    expect(literalAuthorFromSaved(reading)?.author).toMatch(/Goleman/i);
    expect(inTextCitation(reading, "APA 7")).toBe("(Goleman, 2014)");
    expect(inTextCitation({ title: "Servant Leadership and Community Engagement" }, "APA 7")).toBeNull();
  });
});

describe("formatting and citations from saved readings only", () => {
  it("never invents author metadata and lists incomplete entries", () => {
    const withYear = { title: "Sleep and Learning (Smith 2019)", url: "", notes: "class PDF" };
    expect(bibliographyLine(withYear, "APA 7").line).toMatch(/2019/);
    const bare = bibliographyLine({ title: "Mystery article" }, "APA 7");
    expect(bare.needsDetails).toBe(true);
    expect(inTextCitation({ title: "Mystery article" }, "APA 7")).toBeNull();
    expect(
      readingNamedInSentence("Students cited Sleep and Learning in class.", { title: "Sleep and Learning" }),
    ).toBe(true);

    const result = buildFlowFormattingResult({
      title: "Paper",
      sections: [{ key: "b1", title: "Body", status: "confirmed", ideas: [] }],
      drafts: {
        b1: "Researchers note that Sleep and Learning ties together in this section.",
      },
      readings: [withYear, { title: "Mystery article" }],
      citationStyle: "APA 7",
    });
    expect(result.missingDetails).not.toContain("Mystery article");
    expect(readFileSync("lib/flow-checks/types.ts", "utf8")).toContain("server:flow_checks_formatting");
  });
});

describe("formatted export rebuilds from current drafts", () => {
  it("serves freshly built paper text on export after the student edits", () => {
    const base = buildFlowFormattingResult({
      title: "Paper",
      sections: [{ key: "b1", title: "Body", status: "confirmed" }],
      drafts: { b1: "Original saved sentence." },
      readings: [],
      citationStyle: "APA 7",
    });
    const fresh = buildFlowFormattingResult({
      title: "Paper",
      sections: [{ key: "b1", title: "Body", status: "confirmed" }],
      drafts: { b1: "Edited saved sentence after confirm." },
      readings: [],
      citationStyle: "APA 7",
    });
    expect(draftHashesMatch(base.sectionHashes, fresh.sectionHashes)).toBe(false);
    const exported = formattedExportPaper(base, fresh);
    expect(exported.sections[0]?.text).toContain("Edited saved");
    expect(exported.sections[0]?.text).not.toContain("Original saved");
  });
});

describe("assignment formatting rules in export", () => {
  it("applies double spacing and Times New Roman in Word when rules require them", () => {
    const paper = studentPaperFromSaved({
      title: "Paper",
      formattingRules: ["Double-spaced", "Times New Roman 12 pt", "Title page"],
      citationStyle: "APA 7",
      assignmentText: "Title page required",
      sections: [{ key: "b1", title: "Body", status: "confirmed", ideas: [] }],
      drafts: { b1: "Body text here." },
      studentSavedOnly: true,
    });
    expect(formattingOptionsFromRules(["Double-spaced"]).doubleSpaced).toBe(true);
    expect(paper.titlePage).toBe(true);
    expect(paper.doubleSpaced).toBe(true);
    expect(paper.timesNewRoman).toBe(true);
    const xml = new TextDecoder().decode(unzipSync(studentDocx(paper))["word/document.xml"]!);
    expect(xml).toContain('w:line="480"');
    expect(xml).toContain("Times New Roman");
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