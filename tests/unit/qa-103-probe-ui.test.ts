import { describe, expect, it } from "vitest";
import { finalizeLogicCheck, logicCheckFromNotes, LOGIC_STRONG_HEADLINE } from "@/lib/coaching/logicCheck";
import { afterContinueAnyway, keepLogicWarningCard, probeSubmitTransition } from "@/lib/coaching/probeLogic";
import { pickSectionTurn as stanceTurnFor } from "@/lib/chat/loop-steps";

const SHEET = `English 101 - Argument Essay
Prompt: Should high schools start later in the morning? Write a 3-page argumentative essay (MLA format) taking a clear position on this question. Use at least three credible sources. Address at least one counterargument.
Sections: Introduction with thesis; Body paragraphs with evidence; Counterargument and rebuttal; Conclusion.`;

const GREEN = "High schools should start later because the sky is green and that proves the bell is early.";
const CLEAN = "I think high schools should start later because teenagers' body clocks shift, so early bells fight sleep.";

function check(notes: string) {
  const raw = logicCheckFromNotes({
    notes,
    thesis: "",
    assignmentText: SHEET,
    rubricRef: "prompt",
    mode: "lesson",
    confirmedPrompt: "Should high schools start later in the morning?",
    confirmedTopic: "Should high schools start later in the morning?",
    onPrompt: null,
  });
  return finalizeLogicCheck(raw, {
    assignmentText: SHEET,
    studentNotes: notes,
    mode: "lesson",
    rubricRequiresCounterargument: false,
    validRubricRefs: ["prompt", "ethics", "lesson_concept"],
  });
}

describe("QA #103: the probe-submit handler flags the live sentence", () => {
  it("triggers logic_check on the green-sky submit, then Continue anyway returns to confirm while keeping the warning", () => {
    const logic = check(GREEN);
    const step = probeSubmitTransition({ ideas: [], searchStatus: "required" }, GREEN, false, logic);
    expect(step.showWarning).toBe(true);
    expect(step.loopStep).toBe("logic_check");
    expect(["moderate", "strong"]).toContain(logic.result.tier);
    expect(
      stanceTurnFor(
        { mode: "lesson", loopStep: step.loopStep, status: "open", hasLogic: true, logicRevealed: true },
        { hasCard: false, personalized: true, hasBatch: true },
      ),
    ).toBe("logic_result");

    const after = afterContinueAnyway();
    expect(after.loopStep).toBe("confirm");
    expect(after.status).toBe("open");
    expect(after.continued).toBe(true);
    expect(after.showWarning).toBe(true);
    expect(
      stanceTurnFor(
        { mode: "lesson", loopStep: after.loopStep, status: after.status, hasLogic: true, logicRevealed: true },
        { hasCard: false, personalized: true, hasBatch: false },
      ),
    ).toBe("confirm");
    expect(keepLogicWarningCard({ loopStep: after.loopStep, continued: after.continued, logic })).toBe(true);
    expect(LOGIC_STRONG_HEADLINE).toBe("Hold up. This needs a fix before you move on.");
  });

  it("does not trigger a warning for a clean on-assignment idea", () => {
    const logic = check(CLEAN);
    const step = probeSubmitTransition({ ideas: [], searchStatus: "required" }, CLEAN, false, logic);
    expect(logic.result.tier).toBe("pass");
    expect(step.showWarning).toBe(false);
    expect(step.loopStep).toBe("confirm");
    expect(
      stanceTurnFor(
        { mode: "lesson", loopStep: step.loopStep, status: "open", hasLogic: false, logicRevealed: false },
        { hasCard: false, personalized: true, hasBatch: true },
      ),
    ).toBe("confirm");
  });
});
