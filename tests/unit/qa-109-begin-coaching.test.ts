// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import {
  claimBeginCoaching,
  clearPendingStage2,
  inFlightStage2Start,
  isPendingStage2,
  markPendingStage2,
  releaseBeginCoaching,
  releaseStage2Start,
  shareStage2Start,
  shouldResumePendingStage2,
} from "@/lib/stage1/pendingStage2";
import { readFileSync } from "node:fs";
import { join } from "node:path";

function read(path: string) {
  return readFileSync(join(process.cwd(), path), "utf8");
}

const paper = { title: "response paper" };
const requirements = { topic: { value: "The New Deal" } };

afterEach(() => {
  clearPendingStage2("paper-a");
  clearPendingStage2("paper-empty");
  releaseStage2Start("paper-a");
});

describe("QA #109: second Begin coaching tap is a no-op; remount keeps Starting…", () => {
  it("a second claimBeginCoaching while Starting… is a no-op", () => {
    const lock = { current: false };
    expect(claimBeginCoaching(lock)).toBe(true);
    expect(lock.current).toBe(true);
    expect(claimBeginCoaching(lock)).toBe(false);
    expect(claimBeginCoaching(lock)).toBe(false);
    releaseBeginCoaching(lock);
    expect(claimBeginCoaching(lock)).toBe(true);
  });

  it("shareStage2Start joins an in-flight start instead of posting a second confirm", async () => {
    let runs = 0;
    const first = shareStage2Start("paper-a", async () => {
      runs += 1;
      await new Promise((r) => setTimeout(r, 20));
      return true;
    });
    expect(inFlightStage2Start("paper-a")).toBe(true);
    const second = shareStage2Start("paper-a", async () => {
      runs += 1;
      return false;
    });
    expect(second).toBe(first);
    expect(await first).toBe(true);
    expect(await second).toBe(true);
    expect(runs).toBe(1);
  });

  it("remount with pending + confirmed assignment for THIS paper should show Starting… and may resume", () => {
    markPendingStage2("paper-a");
    expect(isPendingStage2("paper-a")).toBe(true);
    expect(
      shouldResumePendingStage2({
        paperId: "paper-a",
        pending: true,
        paper,
        requirements,
        confirmReady: true,
        resumePending: false,
      }),
    ).toBe(true);
  });

  it("does not resume completeStage1 on an empty untitled paper (QA #111)", () => {
    markPendingStage2("paper-empty");
    expect(
      shouldResumePendingStage2({
        paperId: "paper-empty",
        pending: true,
        paper: { title: null },
        requirements: null,
        confirmReady: false,
        resumePending: false,
      }),
    ).toBe(false);
    expect(
      shouldResumePendingStage2({
        paperId: "paper-empty",
        pending: true,
        paper: null,
        requirements: null,
        confirmReady: true,
        resumePending: false,
      }),
    ).toBe(false);
  });

  it("wires the second-tap lock and remount Starting… path in AssignmentIntake", () => {
    const intake = read("components/stages/stage1/assignment-intake.tsx");
    expect(intake).toContain("claimBeginCoaching(confirmingRef)");
    expect(intake).toContain("shouldResumePendingStage2");
    expect(intake).toContain("inFlightStage2Start(paperId)");
    expect(intake).toContain("shareStage2Start(paperId, completeStage1Work)");
    expect(intake).toContain("beginCoachingBusy(paperId, confirming || startingStance)");
    expect(intake).toContain("This effect must live above");
  });
});
