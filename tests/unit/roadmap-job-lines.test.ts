import { describe, expect, it } from "vitest";
import { fillWelcome, sectionLabel, WELCOME_BACK_TEMPLATES } from "@/lib/coach/welcome-back";
import { sectionStepLabel } from "@/lib/coaching/researchCopy";
import { resolveRoadmapEdit, roadmapFromStoredSections, storedSectionJob, type RoadmapRow } from "@/lib/stages/stage2-roadmap";

const RELIEF = "Show how relief programs like the WPA grew federal power.";
const CLOSING = "The closing pulls the paper together and says why the point matters.";

describe("roadmap and coaching share one stored job", () => {
  const sections = [
    { key: "intro", title: "Introduction", needs: "Introduce the work" },
    { key: "relief", title: "Relief and the WPA", needs: RELIEF },
    { key: "end", title: "Lasting Legacy", needs: CLOSING },
  ];

  it("shows the stored job on the roadmap, including a closing role, and coaching reads the same string", () => {
    const road = roadmapFromStoredSections(sections);
    expect(road.rows.map((row) => row.title)).toEqual(["Introduction", "Relief and the WPA", "Lasting Legacy"]);
    expect(road.rows.map((row) => row.job)).toEqual(["Introduce the work.", RELIEF, CLOSING]);
    expect(road.rows[1]?.job).not.toBe("This part takes one piece of the argument and shows how it supports the point.");
    expect(sectionStepLabel(1, 3, sections[1]!.title, storedSectionJob(sections[1]!))).toBe(
      `Section 2 of 3 · Relief and the WPA: ${RELIEF}`,
    );
    expect(sectionStepLabel(2, 3, sections[2]!.title, storedSectionJob(sections[2]!))).toContain(CLOSING);
  });

  it("keeps the closing role when Conclusion is renamed, and stores that job for both screens", () => {
    const current: RoadmapRow[] = [
      { key: "intro", title: "Introduction", job: "Introduce the work", estimate: null },
      { key: "end", title: "Conclusion", job: "Close the paper", estimate: null },
    ];
    const next = resolveRoadmapEdit(current, "Rename Conclusion to Lasting Legacy");
    const saved = (next ?? []).map((row) => ({ key: row.key, title: row.title, needs: row.job }));
    const road = roadmapFromStoredSections(saved);
    expect(road.rows[1]?.title).toBe("Lasting Legacy");
    expect(road.rows[1]?.job.toLowerCase()).toMatch(/clos/);
    expect(road.rows[1]?.job).toBe(storedSectionJob(saved[1]!));
    expect(road.rows[1]?.job.toLowerCase()).not.toContain("lasting legacy");
  });
});

describe("next stop transition", () => {
  it("does not put an extra the before a student-named title", () => {
    const template = WELCOME_BACK_TEMPLATES.find((line) => line.includes("Next stop"));
    expect(template).toBeTruthy();
    const line = fillWelcome(template!, { done: "Introduction", next: sectionLabel("Relief and the WPA") });
    expect(line).toContain("Next stop: Relief and the WPA.");
    expect(line).not.toContain("Next stop: the Relief");
    expect(sectionLabel("Introduction")).toBe("the Introduction");
  });
});
