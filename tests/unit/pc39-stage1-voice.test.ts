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
    expect(intake).not.toContain("<PriorWriting");
    expect(intake).not.toContain("prior_writing");
    expect(intake).not.toContain("previous paper");
    expect(intake).toContain("beginCoachingCta");
    expect(intake).not.toContain("Write at least a few sentences");
    expect(intake).not.toContain("write a little more");
    expect(intake).not.toContain("no editing");
    const complete = readFileSync("app/api/papers/[paperId]/intake/complete/route.ts", "utf8");
    expect(complete).not.toContain("Early stance needs at least 25 words");
    expect(intake).toContain("view?.northstar || briefRef.current?.northstar || shortStage1");
  });

  it("old voice questions are not asked again, and there is no previous-paper upload", () => {
    const plan = buildStage1CoachingPlan([
      { questionId: "personal_1", answerText: "I already wrote this.", questionText: "Saved question" },
      { questionId: "fallback_voice", answerText: "And this one.", questionText: "Saved fallback" },
    ]);
    expect(plan).toEqual([]);
    expect(collectVoicePieces({ intake: [{ questionId: "note", kind: "coaching", text: "I like short sentences about my coach." }] }).map((piece) => piece.text)).toEqual([
      "I like short sentences about my coach.",
    ]);
  });
});
