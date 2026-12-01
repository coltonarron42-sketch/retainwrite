import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { finalizeLogicCheck, LOGIC_CONTINUE, LOGIC_STRONG_DETAIL, LOGIC_STRONG_HEADLINE, logicCheckFromNotes, OFF_TOPIC_ASIDE } from "@/lib/coaching/logicCheck";
import { hedgedVagueNote, studentNoteRoute, THIN_NOTE } from "@/lib/coaching/thin";

const PROMPT = "How did the New Deal expand federal power?";
const SHEET = "History 201. Explain how the New Deal expanded federal power.";

function check(notes: string) {
  const raw = logicCheckFromNotes({
    notes,
    assignmentText: SHEET,
    rubricRef: "lesson_concept",
    mode: "lesson",
    confirmedPrompt: PROMPT,
  });
  return finalizeLogicCheck(raw, {
    assignmentText: SHEET,
    studentNotes: notes,
    mode: "lesson",
    rubricRequiresCounterargument: false,
    validRubricRefs: ["lesson_concept", "prompt", "ethics"],
  });
}

describe("QA #179 and #180", () => {
  it("a hedged on-topic-ish note gets the vague push, not the strong card", () => {
    const note = "stuff about jobs";
    expect(hedgedVagueNote(note)).toBe(true);
    expect(studentNoteRoute(note, PROMPT, SHEET)).toBe("vague");
    expect(check(note).result.tier).not.toBe("strong");
    expect(THIN_NOTE).toBe("That's a start. Give me a bit more: what's the one specific point this section should make?");
    const chat = readFileSync("components/stages/loop/stance-chat.tsx", "utf8");
    expect(chat).toContain("hedgedVagueNote(text)");
    const loop = readFileSync("components/stages/loop/coaching-loop.tsx", "utf8");
    expect(loop).toContain("forced === \"vague\"");
    expect(loop).toContain("THIN_NOTE");
  });

  it("a specific off-task note and a pizza line take the same gentle aside", () => {
    const pizza = "My favorite pizza topping is pepperoni.";
    const sports = "The Denver Broncos won the Super Bowl in 2016.";
    expect(studentNoteRoute(pizza, PROMPT, SHEET)).toBe("off_task");
    expect(studentNoteRoute(sports, PROMPT, SHEET)).toBe("off_task");
    expect(check(pizza).result.tier).not.toBe("strong");
    expect(check(sports).result.tier).not.toBe("strong");
    expect(OFF_TOPIC_ASIDE).toBe("This doesn't yet speak to what the assignment asks.");
    const loop = readFileSync("components/stages/loop/coaching-loop.tsx", "utf8");
    expect(loop).toContain('forced === "off_task"');
    expect(loop).toContain("OFF_TOPIC_ASIDE");
    expect(loop).toContain("off_task_continued");
    expect(loop.slice(loop.indexOf("function onOffTaskContinue"), loop.indexOf("function onOffTaskContinue") + 400)).not.toContain('status: "confirmed"');
    const chat = readFileSync("components/stages/loop/stance-chat.tsx", "utf8");
    expect(chat).toContain("data-off-task-continue");
    expect(chat).toContain(LOGIC_CONTINUE);
  });

  it("a false premise still gets the strong card", () => {
    const sky = "The sky is green and that proves the New Deal expanded federal power.";
    expect(studentNoteRoute(sky, PROMPT, SHEET)).toBe("proof");
    const result = check(sky);
    expect(result.result.tier).toBe("strong");
    expect(result.result.reason).toMatch(/doesn't prove your point/i);
    expect(LOGIC_STRONG_HEADLINE).toBe("Hold up. This needs a fix before you move on.");
    expect(LOGIC_STRONG_DETAIL).toBe("This claim doesn't hold up as written.");
    expect(result.blocks).toBe(false);
  });
});
