import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { laterStageExit } from "@/lib/papers/resume";

describe("stages 3 through 6 return to My Papers, Ready", () => {
  it("a stage 3 URL and a stage 6 URL redirect, and stages 1 and 2 stay", () => {
    expect(laterStageExit(3)).toEqual({ href: "/app", resume: { stage: 2, screen: "ready" } });
    expect(laterStageExit(6)).toEqual({ href: "/app", resume: { stage: 2, screen: "ready" } });
    expect(laterStageExit(1)).toBeNull();
    expect(laterStageExit(2)).toBeNull();
    const page = readFileSync("app/app/papers/[paperId]/stage/[n]/page.tsx", "utf8");
    expect(page).toContain("laterStageExit(stage)");
    expect(page).toContain("parkPaperReady");
    expect(page).toContain("redirect(parked.href)");
    expect(page.indexOf("laterStageExit(stage)")).toBeLessThan(page.indexOf("<StageShell"));
    const shell = readFileSync("components/stages/stage-shell.tsx", "utf8");
    expect(shell).not.toContain("stage >= 3");
    expect(shell).not.toContain("Your sections are on the paper");
  });
});
