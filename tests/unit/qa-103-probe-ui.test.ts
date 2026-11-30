// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { LogicCheckpoint } from "@/components/coaching/logic-checkpoint";
import { finalizeLogicCheck, logicCheckFromNotes, LOGIC_CONTINUE, LOGIC_STRONG_HEADLINE, LOGIC_YES } from "@/lib/coaching/logicCheck";
import { afterContinueAnyway, keepLogicWarningCard, probeSubmitTransition } from "@/lib/coaching/probeLogic";
import { stanceTurnFor } from "@/lib/stages/stance-turn";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

describe("QA #103: the probe-submit handler renders the two-tier warning for the live sentence", () => {
  it("shows terracotta or amber (never both) and Continue anyway on the green-sky submit, then confirm stays lock / not yet", () => {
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

    const onChoice = vi.fn();
    act(() => {
      root.render(
        createElement(LogicCheckpoint, {
          phase: logic.result.tier === "strong" ? "strong" : "moderate",
          reason: logic.result.reason,
          onContinue: () => undefined,
          onChoice,
        }),
      );
    });
    const strong = host.querySelector('[data-logic-tier="strong"]');
    const moderate = host.querySelector('[data-logic-tier="moderate"]');
    expect(Boolean(strong) !== Boolean(moderate)).toBe(true);
    expect(host.textContent).toContain(LOGIC_CONTINUE);
    expect(host.textContent).not.toContain(LOGIC_YES);
    const anyway = Array.from(host.querySelectorAll("button")).find((b) => b.textContent === LOGIC_CONTINUE);
    expect(anyway).toBeTruthy();
    act(() => anyway!.click());
    expect(onChoice).toHaveBeenCalledWith("continued");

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

    act(() => {
      root.render(
        createElement("div", null,
          createElement(LogicCheckpoint, {
            phase: logic.result.tier === "strong" ? "strong" : "moderate",
            reason: logic.result.reason,
            settled: true,
            onContinue: () => undefined,
            onChoice: () => undefined,
          }),
          createElement("div", { "data-choice-row": "" },
            createElement("button", { type: "button" }, "Yes, lock it in"),
            createElement("button", { type: "button" }, "Not yet"),
          ),
        ),
      );
    });
    const strongAfter = host.querySelector('[data-logic-tier="strong"]');
    const moderateAfter = host.querySelector('[data-logic-tier="moderate"]');
    expect(Boolean(strongAfter) !== Boolean(moderateAfter)).toBe(true);
    if (strongAfter) expect(host.textContent).toContain(LOGIC_STRONG_HEADLINE);
    expect(host.textContent).toContain("Yes, lock it in");
    expect(host.textContent).toContain("Not yet");
    // Settled card: Continue anyway / Revise are no longer the live choices.
    expect(host.querySelector("[data-choice-row] button")?.textContent).toBe("Yes, lock it in");
    expect(Array.from(host.querySelectorAll("button")).map((b) => b.textContent)).not.toContain(LOGIC_CONTINUE);
  });

  it("does not render a warning or Continue anyway for a clean on-assignment idea", () => {
    const logic = check(CLEAN);
    const step = probeSubmitTransition({ ideas: [], searchStatus: "required" }, CLEAN, false, logic);
    expect(logic.result.tier).toBe("pass");
    expect(step.showWarning).toBe(false);
    expect(step.loopStep).toBe("search");
    expect(
      stanceTurnFor(
        { mode: "lesson", loopStep: step.loopStep, status: "open", hasLogic: false, logicRevealed: false },
        { hasCard: false, personalized: true, hasBatch: true },
      ),
    ).toBe("pick_lead");
    expect(host.textContent ?? "").not.toContain(LOGIC_CONTINUE);
  });
});
