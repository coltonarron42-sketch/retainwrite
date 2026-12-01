import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { laterStageExit, resumeAfterLaterStageVisit } from "@/lib/papers/resume";

describe("stages 3 through 6 return to My Papers without moving the paper", () => {
  it("a stage 3 URL and a stage 6 URL redirect, and stages 1 and 2 stay", () => {
    expect(laterStageExit(3)).toEqual({ href: "/app" });
    expect(laterStageExit(6)).toEqual({ href: "/app" });
    expect(laterStageExit(1)).toBeNull();
    expect(laterStageExit(2)).toBeNull();
    const page = readFileSync("app/app/papers/[paperId]/stage/[n]/page.tsx", "utf8");
    expect(page).toContain("laterStageExit(stage)");
    expect(page).toContain("loadAccountPaper");
    expect(page).toContain("notFound()");
    expect(page).toContain("redirect(parked.href)");
    expect(page).not.toContain("parkPaperReady");
    expect(page).not.toMatch(/from\("papers"\)/);
    expect(page.indexOf("laterStageExit(stage)")).toBeLessThan(page.indexOf("<StageShell"));
    const shell = readFileSync("components/stages/stage-shell.tsx", "utf8");
    expect(shell).not.toContain("stage >= 3");
    expect(shell).not.toContain("Your sections are on the paper");
  });

  it("a mid-Stage 2 paper keeps its resume pointer after a /stage/4 visit", () => {
    const resume = { stage: 2, sectionKey: "relief", screen: "stance" };
    expect(laterStageExit(4)).toEqual({ href: "/app" });
    expect(resumeAfterLaterStageVisit(resume)).toEqual(resume);
    expect(resume).toEqual({ stage: 2, sectionKey: "relief", screen: "stance" });
    const page = readFileSync("app/app/papers/[paperId]/stage/[n]/page.tsx", "utf8");
    expect(page).not.toContain("screen: \"ready\"");
    expect(page).not.toContain("parkPaperReady");
  });
});
