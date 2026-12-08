import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { storyAngleFromAssignment } from "@/lib/assignment/story-angle";
import { emptyRequirements } from "@/lib/assignment/schema";
import { flattenPaperSentences } from "@/lib/flow-checks/paper-sentences";
import { gradePaperHeuristic } from "@/lib/pau-grade/grade-heuristic";

describe("storyAngleFromAssignment (#262)", () => {
  it("reads text from a jsonb object", () => {
    expect(storyAngleFromAssignment({ text: "  My coach story  ", source: "student" })).toBe("My coach story");
  });

  it("accepts a plain string", () => {
    expect(storyAngleFromAssignment("  Angle here ")).toBe("Angle here");
  });

  it("returns empty for null or missing", () => {
    expect(storyAngleFromAssignment(null)).toBe("");
    expect(storyAngleFromAssignment(undefined)).toBe("");
  });

  it("returns empty for malformed values", () => {
    expect(storyAngleFromAssignment({ source: "student" })).toBe("");
    expect(storyAngleFromAssignment(42)).toBe("");
    expect(storyAngleFromAssignment(["array"])).toBe("");
  });
});

describe("Pau grade POST uses story angle safely", () => {
  it("grades with an object story_angle through the helper (heuristic path)", () => {
    const storyAngle = storyAngleFromAssignment({ text: "Servant leadership at work", source: "intake" });
    const sections = [
      { key: "body1", title: "Body", kind: "body", status: "confirmed" as const },
      { key: "intro", title: "Intro", kind: "intro", status: "confirmed" as const },
    ];
    const drafts = {
      body1: "A long body paragraph with enough words to score. ".repeat(6),
    };
    const sentences = flattenPaperSentences({
      sections: sections.map((s) => ({ ...s, ideas: [] })),
      drafts,
    });
    const snap = gradePaperHeuristic({
      sections,
      drafts,
      requirements: emptyRequirements(),
      thesis: "Leaders should serve the team.",
      sentences,
      storyAngle,
    });
    expect(storyAngle).toBe("Servant leadership at work");
    expect(snap.reasoning.length).toBeGreaterThan(0);
  });

  it("wraps POST grading with heuristic fallback", () => {
    const route = readFileSync("app/api/papers/[paperId]/pau-grade/route.ts", "utf8");
    expect(route).toContain("storyAngleFromAssignment");
    expect(route).toContain("gradePaperHeuristic");
    expect(route).toMatch(/try \{[\s\S]*runPauGrade[\s\S]*catch/);
    expect(route).toContain("Grading failed");
  });
});