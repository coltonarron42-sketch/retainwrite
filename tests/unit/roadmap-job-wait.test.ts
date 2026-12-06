import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  ROADMAP_JOBS_WAITING,
  roadmapRowsWhileJobsLoad,
  sectionsAfterJobCall,
  type RoadmapRow,
} from "@/lib/stages/stage2-roadmap";

describe("roadmap waits for final section jobs", () => {
  const role: RoadmapRow[] = [
    { key: "intro", title: "Introduction", job: "Introduce the work", estimate: null },
    { key: "relief", title: "Relief and the WPA", job: "This part takes one piece of the argument and shows how it supports the point.", estimate: null },
  ];

  it("hides interim jobs while the final jobs are writing", () => {
    const shown = roadmapRowsWhileJobsLoad(role);
    expect(shown.map((row) => row.title)).toEqual(["Introduction", "Relief and the WPA"]);
    expect(shown.every((row) => row.job === "")).toBe(true);
    expect(ROADMAP_JOBS_WAITING).toBe("Writing each section's job…");
    const ui = readFileSync("components/stages/loop/stage2-roadmap.tsx", "utf8");
    expect(ui).toContain("roadmapRowsWhileJobsLoad(next)");
    expect(ui).toContain("roleWhileWaiting.current = next");
    expect(ui).toContain("disabled={busy || waiting}");
    expect(ui).toContain("{waiting ? ROADMAP_JOBS_WAITING : \"This looks right\"}");
    expect(ui).toContain("{waiting ? null : row.job}");
    expect(ui).toContain("current.some((row) => row.job.trim()) ? current : fallback");
  });

  it("keeps the role-line jobs when the section-job call fails or times out", () => {
    const roleSections = role.map((row) => ({ key: row.key, needs: row.job }));
    expect(sectionsAfterJobCall(roleSections, null, true)).toEqual(roleSections);
    expect(sectionsAfterJobCall(roleSections, [], false)).toEqual(roleSections);
    const model = [{ key: "relief", job: "Show how relief programs like the WPA grew federal power." }];
    const next = sectionsAfterJobCall(roleSections, model, false);
    expect(next[0]?.needs).toBe("Introduce the work");
    expect(next[1]?.needs).toBe(model[0]?.job);
    const loop = readFileSync("components/stages/loop/coaching-loop.tsx", "utf8");
    expect(loop).toContain("setTimeout(() => controller.abort(), 35_000)");
    expect(loop).toContain("sectionsAfterJobCall");
    expect(loop).toContain("setRoadmapJobsPending");
    expect(readFileSync("lib/stages/roadmap-revise.ts", "utf8")).toContain("onPending(false)");
  });
});
