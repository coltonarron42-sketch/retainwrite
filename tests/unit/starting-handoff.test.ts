import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { savedSectionJob, sectionJob } from "@/lib/stage1/assignment-sections";
import { blocksStageHandoff } from "@/lib/stage1/brief-gate";

const MODEL = "This section shows how relief programs grew federal power.";

describe("Stage 1 to Stage 2 handoff", () => {
  it("does not hold Starting… for the options call", async () => {
    expect(blocksStageHandoff("confirm_readback")).toBe(true);
    expect(blocksStageHandoff("options")).toBe(false);
    const started = performance.now();
    const pending = blocksStageHandoff("options") ? 1 : 0;
    if (pending > 0) await new Promise((resolve) => setTimeout(resolve, 8_000));
    const elapsed = performance.now() - started;
    expect(elapsed).toBeLessThan(50);
    const intake = readFileSync("components/stages/stage1/assignment-intake.tsx", "utf8");
    expect(intake).toContain("blocksStageHandoff(String(body.action ?? \"\"))");
    const complete = readFileSync("app/api/papers/[paperId]/intake/complete/route.ts", "utf8");
    const parallel = complete.slice(complete.indexOf("await Promise.all(["));
    expect(parallel.startsWith("await Promise.all([")).toBe(true);
    expect(parallel.indexOf("refreshVoiceProfile")).toBeGreaterThan(0);
    expect(parallel.indexOf("stage_progress")).toBeGreaterThan(0);
  });

  it("reuses a saved job line and still asks the model for a generic fallback", () => {
    const started = performance.now();
    const kept = savedSectionJob(MODEL, "Relief and the WPA", "middle");
    const elapsed = performance.now() - started;
    expect(kept).toBe(`${MODEL.replace(/\.$/, "")}.`);
    expect(elapsed).toBeLessThan(20);
    const fallback = sectionJob({ title: "Relief and the WPA", place: "middle" });
    expect(savedSectionJob(fallback, "Relief and the WPA", "middle")).toBeNull();
    const loop = readFileSync("components/stages/loop/coaching-loop.tsx", "utf8");
    expect(loop.indexOf("savedSectionJob")).toBeLessThan(loop.indexOf("fetch(`/api/papers/${paperId}/section-job`"));
  });
});
