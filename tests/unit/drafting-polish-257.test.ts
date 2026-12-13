import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { normalizeFlowFlag } from "@/lib/flow-checks/flag-sanitize";
import type { FlowFlag } from "@/lib/flow-checks/types";

describe("drafting polish #257", () => {
  it("1) locked intro shows a visible hint", () => {
    const stage = readFileSync("components/stages/drafting/drafting-stage.tsx", "utf8");
    expect(stage).toContain("data-draft-intro-locked-hint");
    expect(stage).toContain("title={lockedHint}");
    expect(stage).toContain("data-draft-locked-tab");
  });

  it("2) progress tabs use saved draft text per section", () => {
    const stage = readFileSync("components/stages/drafting/drafting-stage.tsx", "utf8");
    expect(stage).toContain("rowDraftProse");
    expect(stage).toContain("studentDraftText");
    expect(stage).toContain("bg-rw-teal/60");
  });

  it("3) drafting stage eyebrow shows status", () => {
    const stage = readFileSync("components/stages/drafting/drafting-stage.tsx", "utf8");
    expect(stage).toContain("statusEyebrow");
  });

  it("5) suppresses choppy_order when both examples sit in one sentence", () => {
    const flag: FlowFlag = {
      id: "c",
      type: "choppy_order",
      sectionKey: "body1",
      sentenceIndex: 1,
      reason: "Event-planning example appears before the listening example that explains it",
    };
    const sentence = {
      globalIndex: 1,
      sectionKey: "body1",
      sectionTitle: "Body",
      sectionKind: "body",
      sentenceIndex: 1,
      text: "Mandy showed listening in meetings and also used an event-planning example in the same story.",
    };
    expect(
      normalizeFlowFlag(flag, [sentence], { body1: "body" }, "Servant leadership matters."),
    ).toBeNull();
  });
});