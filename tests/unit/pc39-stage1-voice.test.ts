import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildStage1CoachingPlan, stage1SkipsEarlyTake } from "@/lib/stage1/coaching-plan";
import { collectVoicePieces } from "@/lib/style/voice-capture";

const intake = readFileSync("components/stages/stage1/assignment-intake.tsx", "utf8");

describe("Stage 1 does not ask for a writing sample", () => {
  it("a new paper, demo, an unset flag, and a timed-out wait stay on assignment and Begin coaching", () => {
    for (const answers of [[], []]) {
      const plan = buildStage1CoachingPlan(answers);
      expect(plan.map((item) => item.id)).toEqual([]);
      expect(JSON.stringify(plan)).not.toMatch(/personal_1|fallback_voice|few sentences|little more|no editing|150/);
    }
    expect(stage1SkipsEarlyTake({ demoMode: true, northstar: false })).toBe(true);
    expect(stage1SkipsEarlyTake({ northstar: null })).toBe(true);
    expect(stage1SkipsEarlyTake({ northstar: undefined })).toBe(true);
    expect(stage1SkipsEarlyTake({ northstar: true })).toBe(true);
    expect(stage1SkipsEarlyTake({ northstar: false, hasEarlyTake: false })).toBe(true);
    expect(intake).toContain("<PriorWriting");
    expect(intake).toContain("beginCoachingCta");
    expect(intake).not.toContain("Write at least a few sentences");
    expect(intake).not.toContain("write a little more");
    expect(intake).not.toContain("no editing");
    const prior = readFileSync("components/stages/stage1/prior-writing.tsx", "utf8");
    expect(prior).toContain("optional");
    expect(prior).toContain("Skip this");
    expect(prior).toContain('fieldKey: "prior_writing"');
    expect(prior).not.toContain("stage1:");
    expect(prior).not.toMatch(/at least \d|write at least|150–300|150-300/i);
    const complete = readFileSync("app/api/papers/[paperId]/intake/complete/route.ts", "utf8");
    expect(complete).toContain("if (!stance?.answerText.trim()) return null;");
    expect(intake).toContain("view?.northstar || briefRef.current?.northstar || shortStage1");
  });

  it("an older paper keeps personal_1 and fallback_voice only because they were already answered", () => {
    const plan = buildStage1CoachingPlan([
      { questionId: "personal_1", answerText: "I already wrote this.", questionText: "Saved question" },
      { questionId: "fallback_voice", answerText: "And this one.", questionText: "Saved fallback" },
      { questionId: "interest_1", answerText: "   " },
    ]);
    expect(plan.map((item) => item.id)).toEqual(["personal_1", "fallback_voice"]);
  });

  it("a previous paper is captured in the background and does not become a Stage 1 question", () => {
    const pieces = collectVoicePieces({ priorWriting: "This is a paper I wrote last spring about my coach." });
    expect(pieces.map((piece) => piece.text)).toEqual(["This is a paper I wrote last spring about my coach."]);
    expect(buildStage1CoachingPlan([])).toEqual([]);
  });
});
