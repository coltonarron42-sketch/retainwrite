import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { emptyRequirements } from "@/lib/assignment/schema";
import { mergeIncrementalPauGrade } from "@/lib/pau-grade/incremental-grade";
import { buildPauGradeModelUserPrompt, pauGradeModelSystemPrompt } from "@/lib/pau-grade/model-grade-prompt";
import type { PauGradeSnapshot } from "@/lib/pau-grade/types";
import { changedSectionKeys, sectionTextHashes } from "@/lib/papers/section-text-hash";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/env", () => ({ hasSupabaseConfig: () => true }));

const sections = [
  { key: "body1", title: "Body one", kind: "body", status: "confirmed" as const },
  { key: "body2", title: "Body two", kind: "body", status: "confirmed" as const },
  { key: "intro", title: "Introduction", kind: "intro", status: "confirmed" as const },
];

const draftsA = {
  body1: "Schools need later start times because teens are tired.",
  body2: "Athletes also need sleep to perform well in class.",
  intro: "Teenagers need more sleep every night.",
};

const draftsB = {
  ...draftsA,
  body1: "Schools need later start times because teens are tired. New sentence added here for flow.",
};

describe("Pau incremental model grading stability", () => {
  const prior: PauGradeSnapshot = {
    v: 1,
    at: 1,
    totalPercent: 44,
    reasoning: "Prior grade.",
    basis: "student_goals",
    sectionHashes: sectionTextHashes(sections, draftsA),
    sections: [
      {
        sectionKey: "body1",
        title: "Body one",
        scorePercent: 70,
        note: "Good start with a clear claim.",
        meetsBar: false,
      },
      {
        sectionKey: "body2",
        title: "Body two",
        scorePercent: 90,
        note: "body2 stable",
        meetsBar: true,
      },
      {
        sectionKey: "intro",
        title: "Introduction",
        scorePercent: 80,
        note: "intro stable",
        meetsBar: false,
      },
    ],
  };

  it("(a) incremental prompt includes every section and prior score/note for changed sections", () => {
    const prompt = buildPauGradeModelUserPrompt({
      sections,
      drafts: draftsB,
      thesis: "Schools should start later.",
      storyAngle: "Teen sleep",
      basisText: "Student goals:\nStart later.",
      sectionKeysToScore: ["body1"],
      priorSnapshot: prior,
    });
    expect(prompt).toContain("[body1] Body one (SCORE THIS SECTION)");
    expect(prompt).toContain("Previous score: 70");
    expect(prompt).toContain("Good start with a clear claim.");
    expect(prompt).toContain("New sentence added here for flow.");
    expect(prompt).toContain("[body2] Body two (context only");
    expect(prompt).toContain("Athletes also need sleep");
    expect(prompt).toContain("[intro] Introduction (context only");
    expect(prompt).toContain("Teenagers need more sleep");
    expect(prompt).toContain("Return section rows only for these keys: body1");
    expect(pauGradeModelSystemPrompt(["body1"])).toMatch(/previous score and note/i);
  });

  it("(b) merge keeps unchanged section scores and notes", () => {
    const merged = mergeIncrementalPauGrade({
      prior,
      scoredSections: [
        {
          sectionKey: "body1",
          title: "Body one",
          scorePercent: 72,
          note: "Added detail strengthens the claim.",
          meetsBar: false,
        },
      ],
      changedSectionKeys: ["body1"],
      currentHashes: sectionTextHashes(sections, draftsB),
      drafts: draftsB,
      modelReasoning: "Body one improved slightly.",
    });
    expect(merged.sections.find((row) => row.sectionKey === "body2")?.scorePercent).toBe(90);
    expect(merged.sections.find((row) => row.sectionKey === "body2")?.note).toBe("body2 stable");
    expect(merged.sections.find((row) => row.sectionKey === "intro")?.note).toBe("intro stable");
    expect(merged.sections.find((row) => row.sectionKey === "body1")?.scorePercent).toBe(72);
  });

  it("(c) grading model call uses temperature 0; other flow analysis does not", () => {
    const runGrade = readFileSync("lib/server/pau-grade/run-grade.ts", "utf8");
    const flowRun = readFileSync("lib/server/flow-checks/run-analysis.ts", "utf8");
    expect(runGrade).toMatch(/grokChatJson\([\s\S]*temperature:\s*0/);
    expect(flowRun).not.toMatch(/temperature:\s*0/);
    expect(readFileSync("app/api/papers/[paperId]/pau-grade/route.ts", "utf8")).toContain("priorSnapshot: latestSnapshot");
  });

  it("(d) no-change regrade reuses saved snapshot", async () => {
    const route = readFileSync("app/api/papers/[paperId]/pau-grade/route.ts", "utf8");
    expect(route).toMatch(/changed\.length > 0[\s\S]*runPauGrade/);
    expect(route).toMatch(/snapshot = \{ \.\.\.latestSnapshot, at: Date\.now\(\) \}/);
    const hashes = sectionTextHashes(sections, draftsA);
    expect(changedSectionKeys(prior.sectionHashes!, hashes)).toEqual([]);
  });
});