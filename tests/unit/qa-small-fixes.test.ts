import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { draftProgressLabel } from "@/lib/drafting/progress-label";
import { visiblePaperCredits } from "@/lib/papers/credit-balance";
import { adjustRoadmap, resolveRoadmapEdit, sectionJobLine, type RoadmapRow } from "@/lib/stages/stage2-roadmap";

const NOW = Date.parse("2026-06-15T12:00:00.000Z");

describe("billing and My Papers share one credit balance", () => {
  it("shows the stored balance, and hides 0 when access is already open", () => {
    expect(visiblePaperCredits({ paper_credits: 100 }, NOW)).toBe(100);
    expect(visiblePaperCredits({ paper_credits: 0 }, NOW)).toBe(0);
    expect(
      visiblePaperCredits({ paper_credits: 0, unlimited_access: true, unlimited_until: null }, NOW),
    ).toBeNull();
    expect(
      visiblePaperCredits({ paper_credits: 100, unlimited_access: true, unlimited_until: null }, NOW),
    ).toBe(100);
  });

  it("reads that balance on both pages", () => {
    const home = readFileSync("app/app/page.tsx", "utf8");
    const billing = readFileSync("app/app/billing/page.tsx", "utf8");
    expect(home).toContain("visiblePaperCredits(profile)");
    expect(billing).toContain("visiblePaperCredits(profile)");
    expect(readFileSync("components/billing/billing-page.tsx", "utf8")).not.toMatch(/unlimited/i);
    expect(readFileSync("components/app/dashboard.tsx", "utf8")).not.toMatch(/unlimited/i);
  });
});

describe("roadmap rename", () => {
  const current: RoadmapRow[] = [
    { key: "intro", title: "Introduction", job: "Introduce the work", estimate: null },
    { key: "relief", title: "Relief and the WPA", job: "", estimate: null },
    { key: "end", title: "Conclusion", job: "Close the paper", estimate: null },
  ];

  it("splits a comma list into sections and does not split on and", () => {
    const next = resolveRoadmapEdit(current, "Introduction, Relief and the WPA, Conclusion");
    expect(next?.map((row) => row.title)).toEqual(["Introduction", "Relief and the WPA", "Conclusion"]);
    expect(next?.[0]?.job).toBe("This section opens the paper and says what it will argue.");
    expect(next?.[1]?.job.toLowerCase()).not.toContain("relief and the wpa");
    expect(next?.[1]?.job).toMatch(/piece of the argument|supports the point/);
    expect(next?.[2]?.job).toBe("This section closes the paper by pulling the argument together and saying why it matters.");
    expect(resolveRoadmapEdit(current, "Introduction; Relief and the WPA; Conclusion")?.map((row) => row.title)).toEqual([
      "Introduction",
      "Relief and the WPA",
      "Conclusion",
    ]);
  });

  it("splits a one-per-line list", () => {
    const next = resolveRoadmapEdit(current, "Introduction\nRelief and the WPA\nConclusion");
    expect(next?.map((row) => row.title)).toEqual(["Introduction", "Relief and the WPA", "Conclusion"]);
  });

  it("keeps a single title that contains and", () => {
    const next = resolveRoadmapEdit(current, "Relief and the WPA");
    expect(next).toHaveLength(1);
    expect(next?.[0]?.title).toBe("Relief and the WPA");
    expect(next?.[0]?.job.toLowerCase()).not.toContain("relief and the wpa");
    expect(next?.[0]?.job).toMatch(/piece of the argument|supports the point/);
  });

  it("renames one section from Rename X to Y and keeps the others", () => {
    const next = resolveRoadmapEdit(current, "Rename Relief and the WPA to Relief Programs and Recovery");
    expect(next?.map((row) => row.title)).toEqual([
      "Introduction",
      "Relief Programs and Recovery",
      "Conclusion",
    ]);
    expect(next?.map((row) => row.key)).toEqual(["intro", "relief", "end"]);
    expect(next?.[1]?.job.toLowerCase()).not.toContain("relief programs and recovery");
    expect(next?.[1]?.job).toMatch(/piece of the argument|supports the point/);
    expect(next?.[0]?.job).toBe("Introduce the work");
    expect(next?.[2]?.job).toBe("Close the paper");
    const same = resolveRoadmapEdit(current, "Rename Introduction to introduction");
    expect(same?.[0]?.title).toBe("introduction");
    expect(same?.[0]?.job).toBe("Introduce the work.");
    expect(resolveRoadmapEdit(current, "rename RELIEF AND THE WPA to Relief Programs and Recovery")?.[1]?.title).toBe(
      "Relief Programs and Recovery",
    );
  });

  it("leaves the list unchanged when the box is empty", () => {
    expect(resolveRoadmapEdit(current, "")?.map((row) => row.title)).toEqual(current.map((row) => row.title));
    expect(resolveRoadmapEdit(current, "   \n  ")?.map((row) => row.title)).toEqual(current.map((row) => row.title));
  });
});

describe("section job line", () => {
  it("uses a real summary and leaves the line empty when it would only repeat the title", () => {
    expect(sectionJobLine("Introduction", "Introduce the work")).toBe("Introduce the work.");
    expect(sectionJobLine("Causes and effects of the New Deal", "Causes and effects of the New Deal")).toBe("");
    expect(sectionJobLine("Causes and effects of the New Deal", "")).toBe("");
    const row = adjustRoadmap("Causes and effects of the New Deal", [])?.[0];
    expect(row?.title).toBe("Causes and effects of the New Deal");
    expect(row?.job.toLowerCase()).not.toContain("causes and effects of the new deal");
    expect(row?.job).toMatch(/piece of the argument|supports the point/);
  });
});

describe("Ready edit page", () => {
  it("does not say a Ready paper is in progress", () => {
    expect(draftProgressLabel(0, 3, true)).toBeNull();
    expect(draftProgressLabel(0, 3, false)).toBe("Paragraph 1 of 3 in progress");
    const stage = readFileSync("components/stages/drafting/drafting-stage.tsx", "utf8");
    expect(stage).toContain("draftProgressLabel(");
    expect(stage).toContain("showReady");
  });
});
