import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { welcomeBackContext } from "@/lib/server/coach/welcome-back-greeting";
import { PAU_GRADE_MODEL_SYSTEM } from "@/lib/pau-grade/model-grade-prompt";

describe("#498 (1): the welcome back knows Flow Check and the grade already ran", () => {
  it("lists Flow Check and grade results after the conversation", () => {
    const ctx = welcomeBackContext({
      document: null,
      turns: [
        { who: "student", text: "Can we do a flow check on my draft?" },
        { who: "pau", text: "Sounds good, opening Flow Check on what you have." },
      ],
      since: { flowCheck: { at: Date.parse("2026-12-15T01:02:36Z"), flags: 0 }, grade: { at: Date.parse("2026-12-15T01:02:12Z"), totalPercent: 58 } },
    });
    expect(ctx).toContain("Flow Check ran");
    expect(ctx).toContain("no flags");
    expect(ctx).toContain("estimated 58%");
  });
  it("adds nothing when neither ran", () => {
    const ctx = welcomeBackContext({ document: null, turns: [{ who: "student", text: "hi" }], since: {} });
    expect(ctx).not.toContain("already happened");
  });
});

describe("#498 (2): the grade reads every intro sentence for what it does", () => {
  it("tells the grader an opening sentence can come after the thesis", () => {
    expect(PAU_GRADE_MODEL_SYSTEM).toContain("can come after the thesis");
  });
});

describe("#498 (3): plain question turns don't show the reading waiting lines", () => {
  it("maps answer turns to the thinking lines", () => {
    const src = readFileSync("components/stages/chat/continuous-coach-chat.tsx", "utf8");
    expect(src).not.toContain('if (mode === "answer" || mode === "lost") return "reading";');
  });
});
