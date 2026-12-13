import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { INTRO_BUBBLES, PLACEHOLDERS, moreWordsNote } from "@/lib/stage1/chat-copy";

const intake = readFileSync("components/stages/stage1/assignment-intake.tsx", "utf8");
const bubbles = readFileSync("components/stages/stage1/chat-bubbles.tsx", "utf8");

describe("Stage 1 is one chat thread", () => {
  it("clears the box after send (and after a too-short message)", () => {
    const run = intake.slice(intake.indexOf("async function runParse"), intake.indexOf("function updateField"));
    expect(run.match(/setPaste\(""\)/g)?.length).toBe(2);
  });

  it("rebuilds the whole thread from saved data: first message, read-back, answers, story, stance", () => {
    expect(intake).toContain("SENT_FIELD_KEY");
    expect(intake).toContain("<StudentBubble message={sentMessage} />");
    expect(intake).not.toContain("confirmTurns.map((t, i) =>");
    expect(intake).toContain("BEGIN_COACHING");
    expect(intake).not.toContain("coachingPlan.map((item, i) => {");
    expect(intake).not.toContain('editLabel="Change your story angle"');
    expect(intake).not.toContain('editLabel="Edit your early take"');
  });

  it("drops the form chrome but keeps its function", () => {
    expect(intake).not.toContain("counts toward your voice sample");
    expect(intake).not.toContain('"Quick question"');
    expect(intake).not.toContain("Skip get-to-know-you");
    expect(intake).not.toContain("Back to questions");
    expect(intake).not.toContain("Write or say it in your own words");
    expect(intake).not.toContain("Skip the get-to-know-you questions");
    expect(intake).not.toContain("Cancel edit");
    // PC-32: no voice meter in the composer.
    expect(intake).not.toContain("Voice sample:");
    expect(moreWordsNote(12, 25, "Your early take")).toMatch(/^Give me a little more\. /);
  });

  it("every question has a placeholder in Pau's voice; Stage 1 never asks for a writing sample (PC-32)", () => {
    for (const id of ["interest_1", "personal_1", "fallback_voice", "stance_early"]) {
      expect(PLACEHOLDERS[id]).toBeUndefined();
    }
    expect(INTRO_BUBBLES.filter((b) => /how you write|own words|voice/i.test(b))).toHaveLength(0);
  });

  it("keeps the composer above the keyboard and scrolls to the newest bubble", () => {
    expect(bubbles).toContain("window.visualViewport");
    expect(bubbles).toContain("sticky");
    expect(bubbles).toContain('scrollIntoView({ block: "end", behavior })');
  });

  it("the reading timer ticks from its own clock", () => {
    expect(bubbles).toContain("window.setInterval(() => setNow(Date.now()), 1000)");
    expect(intake).toContain("startedAt={parseStartedAt}");
  });
});

describe("step 3 leftovers", () => {
  const intakeSrc = () => readFileSync("components/stages/stage1/assignment-intake.tsx", "utf8");
  it("story pick shows a neutral Picked chip, not a student-voice echo", () => {
    expect(intakeSrc()).not.toContain("Here are a few directions your paper could take");
    expect(intakeSrc()).toContain("BEGIN_COACHING");
    expect(intakeSrc()).not.toContain('editLabel="Change your story angle"');
  });
  it("too-short answers are echoed as a student bubble", () => {
    expect(intakeSrc()).not.toContain("error && shortEcho ? <StudentBubble");
  });
  it("hides counts: a friendly nudge, never a word counter (QA 6:03 AM)", () => {
    const s = intakeSrc();
    expect(s).not.toMatch(/\$\{draftWords\} so far\)\.`/);
    expect(s).not.toContain("Voice sample ({voiceEval.totalWords}");
    expect(s).not.toContain("so far)");
    expect(s).not.toContain('shortNoteNudge("stance", draftWords)');
    expect(moreWordsNote(8, 25, "Your early take")).not.toMatch(/\d/);
  });
  it("no 'Send to Pau' label; Enter-to-send stays on (composer limits it to fine pointers)", () => {
    expect(intakeSrc()).not.toContain("Send to Pau");
    expect(intakeSrc()).not.toContain("enterSends={false}");
    expect(readFileSync("components/stages/stage1/chat-composer.tsx", "utf8")).toContain('matchMedia("(pointer: fine)")');
  });
});
