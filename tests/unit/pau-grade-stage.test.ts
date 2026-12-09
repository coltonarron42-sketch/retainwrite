import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { emptyRequirements } from "@/lib/assignment/schema";
import { gradingBasisFromRequirements } from "@/lib/pau-grade/grading-basis";
import { gradePaperHeuristic } from "@/lib/pau-grade/grade-heuristic";
import { improvementHintForSection } from "@/lib/pau-grade/improvement-hint";
import { rollupSectionScores } from "@/lib/pau-grade/rollup";
import { parsePauGradeHistory } from "@/lib/pau-grade/history";
import { PAU_GRADE_HISTORY_KEY } from "@/lib/pau-grade/types";
import { flattenPaperSentences } from "@/lib/flow-checks/paper-sentences";
import { PAU_GRADE_SCREEN } from "@/lib/flow-checks/types";

const sections = [
  { key: "body1", title: "Body", kind: "body", status: "confirmed" },
  { key: "intro", title: "Intro", kind: "intro", status: "confirmed" },
  { key: "end", title: "End", kind: "conclusion", status: "confirmed" },
];

describe("Pau grade #259", () => {
  it("1) rolls up section scores and prefers rubric when present", () => {
    expect(rollupSectionScores([80, 90, 70])).toBe(80);
    expect(rollupSectionScores([])).toBe(0);
    const req = emptyRequirements();
    req.rubricCriteria.value = [
      { name: "Thesis", notes: "Clear claim", weight: 30 },
      { name: "Evidence", notes: "Supports claim", weight: 70 },
    ];
    expect(gradingBasisFromRequirements(req).basis).toBe("rubric");
    expect(gradingBasisFromRequirements(emptyRequirements()).basis).toBe("student_goals");
  });

  it("2) marks sections that meet the bar and adds improvement hints when below", () => {
    const drafts = {
      body1:
        "A long body paragraph with enough words to show the idea about sleep and schools and teens learning better every day here. ".repeat(4),
      intro: "",
      end: "Short end.",
    };
    const sentences = flattenPaperSentences({
      sections: sections.map((s) => ({ ...s, ideas: ["Thesis"] })),
      drafts,
    });
    const snap = gradePaperHeuristic({
      sections,
      drafts,
      requirements: emptyRequirements(),
      thesis: "Schools should start later.",
      sentences,
      storyAngle: "Teen sleep",
    });
    expect(snap.totalPercent).toBeGreaterThan(0);
    expect(snap.sections.some((s) => s.scorePercent >= 70)).toBe(true);
    expect(snap.sections.some((s) => s.improvementHint)).toBe(true);
    expect(snap.sections.find((s) => !s.meetsBar)?.improvementHint?.exampleSentence).not.toMatch(/___/);
  });

  it("3) improvement hints follow flow coaching rules", () => {
    const hint = improvementHintForSection({ kind: "body", thesis: "sleep", sentences: [] });
    expect(hint.leadIn).toMatch(/Consider how we could write it like this:/);
    expect(hint.structureNote.length).toBeGreaterThan(10);
    expect(hint.exampleSentence.split(/\s+/).length).toBeGreaterThanOrEqual(6);
    const stage = readFileSync("components/stages/pau-grade/pau-grade-stage.tsx", "utf8");
    expect(stage).toContain("data-flow-example");
    expect(stage).not.toMatch(/apply|insert/i);
  });

  it("4) appends timestamped snapshots in history", () => {
    const history = parsePauGradeHistory(JSON.stringify({ v: 1, snapshots: [{ v: 1, at: 1, totalPercent: 70, reasoning: "r", basis: "student_goals", sections: [] }] }));
    expect(history.snapshots).toHaveLength(1);
    const store = readFileSync("lib/server/pau-grade/store.ts", "utf8");
    expect(store).toContain("PAU_GRADE_HISTORY_KEY");
    expect(store).toContain("appendPauGradeSnapshot");
  });

  it("5) persists via paper_autosaves without migrations", () => {
    expect(readFileSync("app/api/papers/[paperId]/pau-grade/route.ts", "utf8")).toContain("paper_autosaves");
    expect(readFileSync("lib/server/pau-grade/run-grade.ts", "utf8")).toContain("gradePaperHeuristic");
    expect(readFileSync("lib/server/pau-grade/run-grade.ts", "utf8")).toContain("grokChatJson");
  });

  it("6) My Papers shows latest grade; grade screen exports and keep editing", () => {
    expect(readFileSync("components/app/dashboard.tsx", "utf8")).toContain("data-paper-grade");
    expect(readFileSync("components/app/dashboard.tsx", "utf8")).toContain("data-paper-export");
    expect(readFileSync("components/stages/pau-grade/pau-grade-stage.tsx", "utf8")).toContain("ExportActions");
    expect(readFileSync("components/stages/pau-grade/pau-grade-stage.tsx", "utf8")).toContain("data-pau-grade-keep-editing");
    expect(readFileSync("lib/papers/load.ts", "utf8")).toContain("latest_grade_percent");
  });

  it("7) Pau grade page is reachable; flow checks no longer auto-routes grade", () => {
    const advance = readFileSync("app/api/papers/[paperId]/flow-checks/advance/route.ts", "utf8");
    expect(advance).not.toMatch(/action === "grade"/);
    expect(readFileSync("app/app/papers/[paperId]/pau-grade/page.tsx", "utf8")).toContain("PauGradeStage");
    expect(readFileSync("app/app/papers/[paperId]/pau-grade/page.tsx", "utf8")).not.toContain("placeholder");
    expect(readFileSync("app/api/papers/[paperId]/pau-grade/route.ts", "utf8")).toContain("citationAudit");
  });
});