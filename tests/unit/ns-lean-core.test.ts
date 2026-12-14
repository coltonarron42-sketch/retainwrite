import { describe, expect, it } from "vitest";
import { PAU_GOAL, pauTextSystem } from "@/lib/coach/pau-prompt";
import { buildContinuousCoachSystem } from "@/lib/coach/continuous-turn";
import { buildInstructions, buildFlowCheckInstructions } from "@/lib/voice/realtime/persona";
import { ghostGuidance } from "@/lib/ghost/script";

const cores = {
  goal: PAU_GOAL,
  continuous: buildContinuousCoachSystem(),
  voice: buildInstructions("state"),
  flowVoice: buildFlowCheckInstructions("state"),
};

describe("lean core: who Pau is, the few must-dos, judgment for the rest", () => {
  it("every Pau prompt carries the same core", () => {
    for (const text of Object.values(cores)) {
      expect(text).toContain("professor who believes in teaching");
      expect(text).toContain("The student owns every sentence");
    }
  });
  it("no leftover limits: no writing-sample ban, no per-turn mode hint, no fixed question rule", () => {
    for (const text of [...Object.values(cores), pauTextSystem("answer"), pauTextSystem("research")]) {
      expect(text).not.toMatch(/writing sample/i);
      expect(text).not.toMatch(/This turn:/);
      expect(text).not.toMatch(/exactly one question|question is optional/i);
      expect(text).not.toMatch(/only when (they|you) ask/i);
    }
  });
  it("the voice stays the approved one", () => {
    expect(cores.continuous).toMatch(/cool, personable, fun, smart, uplifting and clear/);
    expect(cores.voice).toMatch(/cool, personable, fun, smart, uplifting and clear/);
  });
  it("the hidden guidance has no leadership-assignment leftover", () => {
    const g = ghostGuidance({ thesis: "t", outline: [{ section: "Intro", points: ["a"] }], paper: "p", sources: [], searches: 0 } as never);
    expect(g).not.toMatch(/leader or style/i);
  });
});
