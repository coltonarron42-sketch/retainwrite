import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { intakeScreenAfterLoad, stanceStartBlockers } from "@/lib/stage1/intake-resume";
import { PAU_PLAIN_FORMAT, PAU_TEXT_FORMAT, PAU_TEXT_MODES } from "@/lib/coach/pau-prompt";
import { COACH_ANSWER_RULES } from "@/lib/coach/answer";

function read(path: string): string {
  return readFileSync(path, "utf8");
}

describe("t299u open model leftovers", () => {
  it("a resume never reopens the interview, and nothing blocks on the old checklist", () => {
    for (const resumeScreen of ["gate", "story", "coaching", "stance", null]) {
      expect(
        intakeScreenAfterLoad({ resumeScreen, resumeQuestionId: "stance_early", hasAnswers: true }),
      ).toBe("card");
    }
    expect(
      stanceStartBlockers({
        checklistConfirmed: false,
        hasStory: false,
        stanceOk: false,
        northstar: { catchUpDone: false, decided: false },
      }),
    ).toEqual([]);
    const intake = read("components/stages/stage1/assignment-intake.tsx");
    expect(intake).not.toContain("Start stance interview");
    expect(intake).not.toContain("data-gate-checklist");
    expect(intake).not.toContain('setScreen("story")');
    expect(intake).not.toContain('setScreen("gate")');
    expect(intake).not.toContain("/intake/story-pick");
  });

  it("story angle and write order do not 400 or 409 a paper continue", () => {
    const story = read("app/api/papers/[paperId]/intake/story-pick/route.ts");
    expect(story).not.toContain("Invalid story angle");
    expect(story).not.toContain("status: 409");
    const write = read("app/api/papers/[paperId]/draft/write/route.ts");
    expect(write).not.toContain("assertWriteInOrder");
    expect(write).not.toContain("409");
    expect(write).toContain("Invalid body");
    const drafting = read("components/stages/drafting/drafting-stage.tsx");
    expect(drafting).not.toContain("Finish the earlier section first.");
    const progress = read("app/api/papers/[paperId]/progress/route.ts");
    expect(progress).not.toContain("Stage locked");
    expect(progress).not.toContain("status: 409");
  });

  it("Stage 2 can skip, and Outline is not the student stage", () => {
    const chat = read("components/stages/loop/stance-chat.tsx");
    expect(chat).toContain("data-go-back");
    expect(chat).not.toContain("data-skip-section");
    expect(chat).not.toContain("Skip for now");
    const loop = read("components/stages/loop/coaching-loop.tsx");
    expect(loop).not.toContain("<OutlineChat");
    expect(loop).toContain("data-stage3-skeleton");
    expect(loop).not.toContain("await entryFitCheck");
  });

  it("Pau does not require exactly one question, and How it works matches the open path", () => {
    expect(PAU_TEXT_FORMAT).not.toMatch(/One question, last/);
    expect(PAU_PLAIN_FORMAT).not.toMatch(/One question, last/);
    expect(COACH_ANSWER_RULES).not.toMatch(/End with one useful question/);
    expect(PAU_TEXT_MODES.interview).not.toMatch(/early take|story angle|stance interview/i);
    expect(PAU_TEXT_MODES.story).not.toMatch(/story angle|early take/i);
    const how = read("components/marketing/how-it-works.tsx");
    expect(how).not.toContain("Catch up on the material");
    expect(how).not.toContain("Pick your direction");
    expect(how).toContain("See the roadmap");
    expect(how).toContain("Draft from those ideas");
    expect(how).not.toMatch(/you write every sentence/i);
  });
});
