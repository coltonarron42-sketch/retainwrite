import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { finalizeLogicCheck, LOGIC_STRONG_DETAIL, LOGIC_STRONG_HEADLINE, logicCheckFromNotes, UNIVERSAL_NUDGE } from "@/lib/coaching/logicCheck";
import { needsModel, rulesStanceIntent } from "@/lib/stages/stance-intent";
import { readyPaperTurn, resumeLine } from "@/components/stages/loop/stance-chat";

const SHEET = "History 201. Explain how the New Deal expanded federal power.";

function check(notes: string) {
  const raw = logicCheckFromNotes({
    notes,
    assignmentText: SHEET,
    rubricRef: "lesson_concept",
    mode: "lesson",
    confirmedPrompt: "How did the New Deal expand federal power?",
    confirmedTopic: "the New Deal",
  });
  return finalizeLogicCheck(raw, {
    assignmentText: SHEET,
    studentNotes: notes,
    mode: "lesson",
    rubricRequiresCounterargument: false,
    validRubricRefs: ["lesson_concept", "prompt", "ethics"],
  });
}

describe("QA #172 and #174 logic detection", () => {
  it("a full on-topic sentence with a false premise still gets the strong card", () => {
    const notes = "The sky is green and that proves the New Deal expanded federal power.";
    const result = check(notes);
    expect(result.result.tier).toBe("strong");
    expect(result.result.reason).toMatch(/doesn't prove your point/i);
    expect(LOGIC_STRONG_HEADLINE).toBe("Hold up. This needs a fix before you move on.");
    expect(LOGIC_STRONG_DETAIL).toBe("This claim doesn't hold up as written.");
    expect(result.blocks).toBe(false);
  });

  it("keeps a student-typed section title's casing in the resume line", () => {
    expect(resumeLine("Putting People to Work", false)).toBe("Back to Putting People to Work. Your call is below.");
    expect(resumeLine("Putting People to Work", false)).not.toMatch(/putting people to work/);
    expect(resumeLine("Body", false)).toBe("Back to your body. Your call is below.");
  });

  it("an everyone claim still gets the moderate card when it uses the assignment wording", () => {
    const wpa = check("The WPA expanded federal power because everyone got a job.");
    const deal = check("The New Deal expanded federal power because everyone got a job.");
    expect(wpa.result.tier).toBe("moderate");
    expect(wpa.result.reason).toBe(UNIVERSAL_NUDGE);
    expect(deal.result.tier).toBe("moderate");
    expect(deal.result.reason).toBe(UNIVERSAL_NUDGE);
    const thesis = "The New Deal expanded federal power.";
    const withThesis = finalizeLogicCheck(
      logicCheckFromNotes({
        notes: "The New Deal expanded federal power because everyone got a job.",
        thesis,
        assignmentText: SHEET,
        rubricRef: "lesson_concept",
        mode: "lesson",
        confirmedPrompt: "How did the New Deal expand federal power?",
        confirmedTopic: "the New Deal",
        onPrompt: true,
      }),
      {
        assignmentText: SHEET,
        studentNotes: "The New Deal expanded federal power because everyone got a job.",
        mode: "lesson",
        rubricRequiresCounterargument: false,
        validRubricRefs: ["lesson_concept", "prompt", "ethics"],
      },
    );
    expect(withThesis.result.tier).toBe("moderate");
    expect(withThesis.result.reason).toBe(UNIVERSAL_NUDGE);
    expect(needsModel("The New Deal expanded federal power because everyone got a job.")).toBe(false);
    expect(rulesStanceIntent("The New Deal expanded federal power because everyone got a job.")).toBe("content");
    expect(needsModel("The sky is green and that proves the New Deal expanded federal power.")).toBe(false);
  });

  it("a Ready paper hides the lock line and the section footer", () => {
    const ready = [
      { status: "confirmed" },
      { status: "confirmed" },
      { status: "confirmed" },
    ];
    expect(readyPaperTurn(ready, "locked_in")).toBe(true);
    expect(readyPaperTurn([{ status: "confirmed" }, { status: "open" }], "locked_in")).toBe(false);
    expect(readyPaperTurn(ready, "probe")).toBe(false);
    const chat = readFileSync("components/stages/loop/stance-chat.tsx", "utf8");
    expect(chat).toContain("readyPaperTurn(sections, kind) ? null");
    expect(chat).toContain("That section is locked in.");
  });
});
