import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { analyzeFlowHeuristic } from "@/lib/flow-checks/analyze-heuristic";
import {
  COACHING_CONCEPT_LEAD_IN,
  OFF_TOPIC_COACHING_EXAMPLES,
  hintHasBlankPlaceholder,
  sanitizeCoachingExample,
} from "@/lib/flow-checks/coaching-pattern";
import { textMatchesCoachingExample, normalizeExampleMatchText } from "@/lib/flow-checks/example-paste-guard";
import { normalizeFlowFlag } from "@/lib/flow-checks/flag-sanitize";
import { clientCoachingView, coachingSuggestion } from "@/lib/flow-checks/reasons";
import { clientFlagView } from "@/lib/flow-checks/progress";
import { flattenPaperSentences } from "@/lib/flow-checks/paper-sentences";
import type { FlowFlag } from "@/lib/flow-checks/types";

const sections = [
  { key: "body1", title: "Body", kind: "body", status: "confirmed" as const, ideas: ["Sleep helps learning."] },
  { key: "intro", title: "Intro", kind: "intro", status: "confirmed" as const, ideas: ["Schools should start later."] },
];
const drafts = {
  body1: "Schools need later start times because teens are tired. Short line here.",
  intro: "Teenagers need more sleep every night for health.",
};
const sentences = flattenPaperSentences({ sections, drafts });
const thesis = "Schools should start later.";

describe("#254 flow coaching hints", () => {
  it("1) rejects ___ placeholders and emits complete sentences only", () => {
    expect(hintHasBlankPlaceholder("Because ___, this shows ___.")).toBe(true);
    const sanitized = sanitizeCoachingExample("thesis_support", "Because ___, this shows ___.");
    expect(sanitized).not.toMatch(/___/);
    expect(sanitized).toMatch(/[.!?]$/);
    const normalized = normalizeFlowFlag(
      {
        id: "t",
        type: "thesis_support",
        sectionKey: "body1",
        sentenceIndex: 0,
        reason: "r",
        conceptExample: "Use ___ here.",
      },
      sentences,
      { body1: "body" },
      thesis,
    );
    expect(normalized?.conceptExample).not.toMatch(/___/);
    expect(normalized?.conceptExample?.split(/\s+/).length ?? 0).toBeGreaterThanOrEqual(6);
  });

  it("2) heuristic fallback uses off-topic complete examples", () => {
    const flags = analyzeFlowHeuristic({ sentences, thesis });
    const sample = flags.find((f) => f.type === "thesis_support") ?? flags[0];
    expect(sample).toBeTruthy();
    const example = sample?.conceptExample ?? sample?.transitionHint ?? "";
    expect(example).not.toMatch(/___/);
    expect(example.toLowerCase()).not.toContain("teen");
    expect(readFileSync("lib/server/flow-checks/run-analysis.ts", "utf8")).toMatch(/different topic|off-topic/i);
  });

  it("3) explains structure alongside the example with owner lead-in on concept flags", () => {
    const flag: FlowFlag = {
      id: "c",
      type: "thesis_support",
      sectionKey: "body1",
      sentenceIndex: 0,
      reason: "r",
      conceptExample: OFF_TOPIC_COACHING_EXAMPLES.thesis_support,
      structureNote: "Support note",
    };
    const view = clientCoachingView(flag);
    expect(view.structureNote).toBeTruthy();
    expect(view.leadIn).toBe(COACHING_CONCEPT_LEAD_IN);
    expect(coachingSuggestion(flag)).toContain(COACHING_CONCEPT_LEAD_IN);
    const transition: FlowFlag = {
      id: "tr",
      type: "transition",
      sectionKey: "intro",
      sentenceIndex: 0,
      reason: "r",
      transitionHint: OFF_TOPIC_COACHING_EXAMPLES.transition,
      structureNote: "Bridge note",
    };
    expect(clientCoachingView(transition).leadIn).toBeNull();
    expect(clientCoachingView(transition).exampleSentence).toMatch(/next section|argument/i);
  });

  it("4) marks on-topic examples protected and blocks paste via matcher", () => {
    const onTopic = normalizeFlowFlag(
      {
        id: "o",
        type: "thesis_support",
        sectionKey: "body1",
        sentenceIndex: 0,
        reason: "r",
        conceptExample: "Teenagers need more sleep because schools start too early every morning.",
      },
      sentences,
      { body1: "body" },
      thesis,
    );
    expect(onTopic?.exampleOnTopic).toBe(true);
    const client = clientFlagView(onTopic!, sentences);
    expect(client.exampleProtected).toBe(true);
    const stage = [
      readFileSync("components/stages/flow-checks/flow-checks-stage.tsx", "utf8"),
      readFileSync("components/stages/flow-checks/flow-check-flag-panel.tsx", "utf8"),
    ].join("\n");
    expect(stage).toContain("select-none");
    expect(stage).toContain("textMatchesCoachingExample");
    expect(
      textMatchesCoachingExample("Teenagers need more sleep because schools start too early every morning.", [
        onTopic!.conceptExample!,
      ]),
    ).toBe(true);
    expect(normalizeExampleMatchText("  Hello, world! ")).toBe("hello world");
  });

  it("5) keeps Fix and Skip without apply/insert controls", () => {
    const ui = [
      readFileSync("components/stages/flow-checks/flow-checks-stage.tsx", "utf8"),
      readFileSync("components/stages/flow-checks/flow-check-flag-panel.tsx", "utf8"),
    ].join("\n");
    expect(ui).toContain("data-flow-fix");
    expect(ui).toContain("data-flow-skip");
    expect(ui).not.toMatch(/auto-replace|apply suggestion|insert example/i);
  });
});