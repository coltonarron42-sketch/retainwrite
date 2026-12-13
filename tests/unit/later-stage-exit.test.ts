import { describe, expect, it } from "vitest";
import { laterStageExit, resumeAfterLaterStageVisit } from "@/lib/papers/resume";

describe("stages 3 through 6 return to My Papers without moving the paper", () => {
  it("a stage 3 URL and a stage 6 URL redirect, and stages 1 and 2 stay", () => {
    expect(laterStageExit(3)).toEqual({ href: "/app" });
    expect(laterStageExit(6)).toEqual({ href: "/app" });
    expect(laterStageExit(1)).toBeNull();
    expect(laterStageExit(2)).toBeNull();
  });

  it("a mid-Stage 2 paper keeps its resume pointer after a /stage/4 visit", () => {
    const resume = { stage: 2, sectionKey: "relief", screen: "stance" };
    expect(laterStageExit(4)).toEqual({ href: "/app" });
    expect(resumeAfterLaterStageVisit(resume)).toEqual(resume);
    expect(resume).toEqual({ stage: 2, sectionKey: "relief", screen: "stance" });
  });
});
