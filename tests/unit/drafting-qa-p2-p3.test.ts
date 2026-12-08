import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { continueDraftingHref } from "@/lib/drafting/continue-draft";
import { ghostDraftFromLocked, sectionIntentsCovered } from "@/lib/drafting/ghost-structure";
import { showConclusionClosingOffer } from "@/lib/drafting/closing-offer";
import { bodySectionOrientation } from "@/lib/drafting/section-orientation";
import { draftSectionsFromSession } from "@/lib/papers/draft-sections";
import { paperListStatus } from "@/lib/papers/status";
import { flagReasonAllowed, normalizeFlowFlag } from "@/lib/flow-checks/flag-sanitize";
import { sanitizeCoachingExample } from "@/lib/flow-checks/coaching-pattern";
import { coachingSuggestion, clientCoachingView } from "@/lib/flow-checks/reasons";
import type { FlowFlag } from "@/lib/flow-checks/types";

const sections = [
  { key: "body1", title: "Body one", kind: "body", status: "confirmed" as const, ideas: ["First body idea."] },
  { key: "intro", title: "Introduction", kind: "intro", status: "confirmed" as const, ideas: ["Thesis line."] },
  { key: "end", title: "Conclusion", kind: "conclusion", status: "confirmed" as const, ideas: ["Only one locked."] },
];

describe("QA #252 Start drafting opens first body", () => {
  it("ignores a stale conclusion resume before drafting has started", () => {
    const href = continueDraftingHref("pid", {
      sections,
      drafts: {},
      resume: { stage: 5, sectionKey: "end" },
    });
    expect(href).toBe("/app/papers/pid/draft?section=body1");
  });
});

describe("QA #249 Ready dashboard CTA", () => {
  it("builds draft sections from loop session for Start drafting", () => {
    const session = {
      sections: [
        { key: "body1", title: "Body", kind: "body", status: "confirmed", ideas: ["Idea"], lockedNotes: ["Idea"] },
      ],
    };
    expect(draftSectionsFromSession(session)).toHaveLength(1);
    expect(draftSectionsFromSession(session)[0]?.key).toBe("body1");
    const dash = readFileSync("components/app/dashboard.tsx", "utf8");
    expect(dash).toContain("continueDraftingHref");
    expect(dash).toContain("draft_sections");
    expect(
      paperListStatus(
        { current_stage: 5, resume: { screen: "ready" } },
        { hasDraft: false, emptySection: false },
      ),
    ).toBe("Ready");
  });
});

describe("QA #250 conclusion intent floor", () => {
  it("requires two conclusion sentences before the closing offer", () => {
    const rows = [
      ...sections.slice(0, 2),
      {
        key: "end",
        title: "Conclusion",
        kind: "conclusion",
        status: "confirmed" as const,
        ideas: ["One note only."],
        lockedNotes: ["One note only."],
      },
    ];
    const structure = ghostDraftFromLocked(rows);
    expect(structure.sections.find((s) => s.sectionKey === "end")?.intents).toHaveLength(2);
    const one = "Only one closing sentence in my words.";
    expect(sectionIntentsCovered(structure, "end", one)).toBe(false);
    expect(
      showConclusionClosingOffer({
        sectionKey: "end",
        kind: "conclusion",
        structure,
        sectionText: one,
        suppressPrompts: false,
      }),
    ).toBe(false);
  });
});

describe("QA #251 section tabs and progress", () => {
  it("links section tabs in focus mode", () => {
    const stage = readFileSync("components/stages/drafting/drafting-stage.tsx", "utf8");
    expect(stage).toContain("data-draft-section-tab");
    expect(stage).toContain("/draft?section=");
    expect(stage).toContain("aria-current");
  });
});

describe("QA #253 flow checks fix path", () => {
  it("runs analysis only on open, not advance", () => {
    const advance = readFileSync("app/api/papers/[paperId]/flow-checks/advance/route.ts", "utf8");
    expect(advance).not.toContain("runFlowAnalysis");
    const open = readFileSync("app/api/papers/[paperId]/flow-checks/open/route.ts", "utf8");
    expect(open).toContain("await runFlowAnalysis");
    expect(open).not.toMatch(/void runFlowAnalysis/);
    const ui = readFileSync("components/stages/flow-checks/flow-checks-stage.tsx", "utf8");
    expect(ui).toContain("data-flow-reading");
    expect(readFileSync("lib/server/flow-checks/run-analysis.ts", "utf8")).toContain("timeoutMs: input.timeoutMs");
  });
});

describe("QA #254 coaching hints", () => {
  it("keeps owner lead-in with complete example sentences (no blanks)", () => {
    const example = sanitizeCoachingExample("thesis_support", null);
    expect(example).not.toMatch(/___/);
    const flag: FlowFlag = {
      id: "t",
      type: "thesis_support",
      sectionKey: "body1",
      sentenceIndex: 0,
      reason: "needs support",
      conceptExample: example,
      structureNote: "Claim in subject; proof in support.",
    };
    expect(clientCoachingView(flag).leadIn).toMatch(/Consider how we could write it like this:/);
    expect(coachingSuggestion(flag)).toMatch(/Consider how we could write it like this:/);
    expect(coachingSuggestion(flag)).not.toMatch(/___/);
  });

  it("drops repeats thesis late in paper on intro sentences", () => {
    const bad: FlowFlag = {
      id: "x",
      type: "thesis_support",
      sectionKey: "intro",
      sentenceIndex: 0,
      reason: "This repeats the thesis late in the paper",
    };
    const sentence = {
      globalIndex: 0,
      sectionKey: "intro",
      sectionTitle: "Introduction",
      sectionKind: "intro",
      sentenceIndex: 0,
      text: "Schools should start later for teen sleep.",
    };
    expect(flagReasonAllowed(bad, sentence)).toBe(false);
    expect(
      normalizeFlowFlag(bad, [sentence], { intro: "intro" }, "Schools should start later."),
    ).toBeNull();
  });
});

describe("QA #255 orientation copy nits", () => {
  it("avoids Example (Example of…) double labeling", () => {
    const lines = bodySectionOrientation({
      sectionTitle: "Body one",
      sectionIndex: 0,
      totalSections: 3,
      lockedIdea: "Later bells help.",
      tone: "full",
    });
    const exampleLine = lines.find((line) => line.includes("Example of"));
    expect(exampleLine).toBeTruthy();
    expect(exampleLine).not.toMatch(/^Example \(Example of/);
  });

  it("hides bare Something else in You chose", () => {
    const stage = readFileSync("components/stages/drafting/drafting-stage.tsx", "utf8");
    expect(stage).toContain("something else");
    expect(stage).toContain("showChoice");
  });
});