import { describe, expect, it } from "vitest";
import { locateSkeletonSentences } from "@/lib/server/flow-checks/paper-context";
import { flowClosingLine } from "@/lib/flow-checks/progress";
import { clientCoachingView } from "@/lib/flow-checks/reasons";
import { welcomeBackContext } from "@/lib/server/coach/welcome-back-greeting";
import type { FlowFlag } from "@/lib/flow-checks/types";

const sections = [
  { key: "body", title: "three body paragraphs", kind: "body", status: "confirmed" },
];

describe("QA walk 273 fixes", () => {
  it("#500: each Skeleton sentence keeps its own id, even when one has no end punctuation", () => {
    const rows = locateSkeletonSentences(sections, {
      body: [
        "Phones make cheating on tests easier",
        "Honestly, my favorite pizza topping is pineapple, and phones are actually great for learning so schools should let students use them all day.",
      ],
    });
    expect(rows.map((r) => [r.sentenceIndex, r.text.slice(0, 12)])).toEqual([
      [0, "Phones make "],
      [1, "Honestly, my"],
    ]);
  });

  it("#500: the closing line only says flow-clean when no flag was raised", () => {
    const flags = [{ id: "a" }, { id: "b" }] as FlowFlag[];
    expect(flowClosingLine([], { resolved: {} } as never)).toBe("Your paper reads flow-clean to me.");
    const line = flowClosingLine(flags, { resolved: { a: "fixed", b: "skipped" } } as never);
    expect(line).toBe("That's the end of Flow Check. You fixed 1 flag and skipped 1 flag.");
    expect(line).not.toContain("flow-clean");
  });

  it("#503: a concept flag carries no canned model sentence or lead-in", () => {
    const view = clientCoachingView({
      id: "f",
      type: "thesis_support",
      sectionKey: "body",
      sentenceIndex: 0,
      reason: "This line may not tie back to your thesis yet.",
      conceptExample: "Because the river flooded the lower trail, hikers could see why the ranger closed that loop for the season.",
    } as FlowFlag);
    expect(view.leadIn).toBeNull();
    expect(view.exampleSentence).toBeNull();
    expect(view.structureNote).toBeNull();
  });

  it("#498: the welcome back context numbers sentences and reports Flow Check and grade", () => {
    const ctx = welcomeBackContext({
      document: {
        title: "Phones",
        sections: [
          {
            id: "body",
            title: "three body paragraphs",
            order: 1,
            sentences: [
              { text: "For example, a student checking a test during a lesson misses the directions.", order: 0 },
              { text: "For example, someone can snap a photo of a quiz.", order: 1 },
              { text: "For example, at lunch most kids scroll.", order: 2 },
              { text: "Honestly, my favorite pizza topping is pineapple.", order: 3 },
            ],
            notes: [],
            prose: "",
          },
        ],
      } as never,
      turns: [{ who: "student", text: "hi" }],
      since: { flowCheck: { at: 1, flags: 6, fixed: 1, skipped: 5 }, grade: { at: 2, totalPercent: 57 } },
    });
    expect(ctx).toContain("three body paragraphs: 4 saved sentences");
    expect(ctx).toContain('sentence 4: "Honestly, my favorite pizza topping is pineapple."');
    expect(ctx).toContain("Flow Check ran");
    expect(ctx).toContain("6 flags (1 fixed, 5 skipped)");
    expect(ctx).toContain("estimated 57%");
  });
});
