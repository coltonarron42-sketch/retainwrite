import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { COACHING_PASTE_SAVE_ERROR, validateSectionDraftAutosave } from "@/lib/papers/coaching-draft-save-block";
import type { PauGradeCriterionResult } from "@/lib/pau-grade/types";
import {
  buildImproveWalkStops,
  improveWalkExampleSentences,
  orderCriteriaForImproveWalk,
  weightedCriterionGap,
} from "@/lib/pau-grade/improve-walk-stops";
import { readImproveWalkProgress, writeImproveWalkProgress } from "@/lib/pau-grade/improve-walk-storage";

vi.mock("@/lib/local/user-scope", () => {
  const store = new Map<string, string>();
  return {
    readScoped: (key: string) => store.get(key) ?? null,
    writeScoped: (key: string, value: string) => {
      if (value) store.set(key, value);
      else store.delete(key);
    },
  };
});

const criteria: PauGradeCriterionResult[] = [
  {
    name: "Thesis",
    weight: 40,
    scorePercent: 80,
    works: "w",
    missing: "m",
    where: "Intro",
    why: "y",
    highlight: "strength",
    sectionKeys: ["intro"],
  },
  {
    name: "Evidence",
    weight: 60,
    scorePercent: 50,
    works: "w2",
    missing: "m2",
    where: "Body",
    why: "y2",
    highlight: "biggest_opportunity",
    sectionKeys: ["body1"],
  },
];

describe("improve walk stop ordering", () => {
  it("puts Biggest opportunity first then weighted gap", () => {
    expect(weightedCriterionGap(criteria[1]!)).toBeGreaterThan(weightedCriterionGap(criteria[0]!));
    const ordered = orderCriteriaForImproveWalk(criteria);
    expect(ordered[0]?.name).toBe("Evidence");
    expect(ordered[1]?.name).toBe("Thesis");
  });

  it("builds stops with example sentences separated from save path", () => {
    const stops = buildImproveWalkStops({
      snapshot: {
        v: 1,
        at: 1,
        totalPercent: 60,
        reasoning: "r",
        basis: "rubric",
        sections: [],
        criteria,
      },
      sections: [
        { key: "intro", title: "Intro", kind: "intro" },
        { key: "body1", title: "Body", kind: "body" },
      ],
      thesis: "Schools should start later.",
      sentences: [],
    });
    expect(stops.length).toBe(2);
    expect(stops[0]?.sectionKey).toBe("body1");
    expect(stops[0]?.exampleSentence).toMatch(/[.!?]$/);
    expect(stops[0]?.leadIn).toContain("Consider how we could write it like this");
    const examples = improveWalkExampleSentences(stops);
    expect(examples.length).toBeGreaterThan(0);
    const pasted = stops[0]!.exampleSentence;
    const saveCheck = validateSectionDraftAutosave({
      fieldKey: "draft:body1",
      text: pasted,
      blocklist: examples,
    });
    expect(saveCheck.ok).toBe(false);
    if (!saveCheck.ok) expect(saveCheck.error).toBe(COACHING_PASTE_SAVE_ERROR);
  });
});

describe("improve walk UI wiring", () => {
  it("keeps export on every stop and end prompt triggers regrade", () => {
    const panel = readFileSync("components/stages/chat/pau-grade-improve-walk.tsx", "utf8");
    const inchat = readFileSync("components/stages/chat/pau-grade-in-chat.tsx", "utf8");
    expect(panel).toContain("data-pau-grade-improve-export-strip");
    expect(panel).toContain("ExportActions");
    expect(panel).toContain("data-pau-grade-improve-stop-export");
    expect(panel).toContain("data-pau-grade-improve-regrade-yes");
    expect(inchat).toContain("finishWalkWithRegrade");
    expect(inchat).toContain("runGrade");
    const drafting = readFileSync("components/stages/chat/drafting-main-chat.tsx", "utf8");
    const flow = readFileSync("components/stages/flow-checks/flow-check-flag-panel.tsx", "utf8");
    expect(drafting).toContain("pauGradeImproveBridge");
    expect(readFileSync("components/stages/flow-checks/flow-checks-stage.tsx", "utf8")).toContain("FlowCheckFlagPanel");
    expect(flow).toContain("data-flow-fix");
    expect(panel).toContain("data-pau-grade-improve-skip");
  });

  it("persists progress in scoped storage for reload resume", () => {
    writeImproveWalkProgress("paper-1", { v: 1, snapshotAt: 99, stopIndex: 1, phase: "walking" });
    const loaded = readImproveWalkProgress("paper-1");
    expect(loaded?.stopIndex).toBe(1);
    expect(loaded?.phase).toBe("walking");
  });
});