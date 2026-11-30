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
    { key: "response", title: "a response", job: "", estimate: null },
  ];

  it("keeps one exact title, including and and commas", () => {
    const typed = "Causes and effects, in that order";
    const next = resolveRoadmapEdit(current, typed);
    expect(next).toHaveLength(1);
    expect(next?.[0]?.title).toBe(typed);
    expect(next?.[0]?.job).toBe("");
    expect(adjustRoadmap("  The New Deal and its legacy  ", current)?.[0]?.title).toBe(
      "The New Deal and its legacy",
    );
  });
});

describe("section job line", () => {
  it("uses a real summary and leaves the line empty when it would only repeat the title", () => {
    expect(sectionJobLine("Introduction", "Introduce the work")).toBe("Introduce the work");
    expect(sectionJobLine("Causes and effects of the New Deal", "Causes and effects of the New Deal")).toBe("");
    expect(sectionJobLine("Causes and effects of the New Deal", "")).toBe("");
    const row = adjustRoadmap("Causes and effects of the New Deal", [])?.[0];
    expect(row?.title).toBe("Causes and effects of the New Deal");
    expect(row?.job).toBe("");
  });
});

describe("Ready edit page", () => {
  it("does not say a Ready paper is in progress", () => {
    expect(draftProgressLabel(0, 3, true)).toBeNull();
    expect(draftProgressLabel(0, 3, false)).toBe("Paragraph 1 of 3 in progress");
    expect(readFileSync("components/stages/drafting/drafting-stage.tsx", "utf8")).toContain(
      "draftProgressLabel(index, plan.length, keepReady)",
    );
  });
});
