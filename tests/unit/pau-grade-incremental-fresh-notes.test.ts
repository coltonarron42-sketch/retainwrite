import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { mergeIncrementalPauGrade } from "@/lib/pau-grade/incremental-grade";
import {
  applyNeutralNotesForStaleSections,
  gradeNotesMatch,
  INCREMENTAL_REGRADE_NEUTRAL_NOTE,
  mergeRetriedSectionRows,
  staleIncrementalNoteSectionKeys,
} from "@/lib/pau-grade/incremental-note-guard";
import {
  buildPauGradeModelUserPrompt,
  PAU_GRADE_INCREMENTAL_SYSTEM_SUFFIX,
  PAU_GRADE_NOTE_RETRY_USER_PREFIX,
  pauGradeModelSystemPrompt,
} from "@/lib/pau-grade/model-grade-prompt";
import type { PauGradeSectionResult, PauGradeSnapshot } from "@/lib/pau-grade/types";
import { sectionTextHashes } from "@/lib/papers/section-text-hash";

const staleNote =
  "Text merely describes two leader actions; no argument, evidence, or link to thesis is developed.";

const sections = [
  { key: "servant-leadership", title: "Servant Leadership", kind: "body", status: "confirmed" as const },
  { key: "intro", title: "Introduction", kind: "intro", status: "confirmed" as const },
];

const prior: PauGradeSnapshot = {
  v: 1,
  at: 1,
  totalPercent: 29,
  reasoning: "Prior.",
  basis: "student_goals",
  sectionHashes: { "servant-leadership": "old", intro: "i" },
  sections: [
    {
      sectionKey: "servant-leadership",
      title: "Servant Leadership",
      scorePercent: 25,
      note: staleNote,
      meetsBar: false,
    },
    {
      sectionKey: "intro",
      title: "Introduction",
      scorePercent: 40,
      note: "Intro stable note.",
      meetsBar: false,
    },
  ],
};

describe("incremental fresh notes after edit", () => {
  it("(a) incremental prompt requires a fresh note about current text", () => {
    expect(PAU_GRADE_INCREMENTAL_SYSTEM_SUFFIX).toMatch(/fresh note/i);
    expect(PAU_GRADE_INCREMENTAL_SYSTEM_SUFFIX).toMatch(/must not repeat the previous note/i);
    expect(pauGradeModelSystemPrompt(["servant-leadership"])).toContain("fresh note");
    const prompt = buildPauGradeModelUserPrompt({
      sections,
      drafts: {
        "servant-leadership":
          "One sentence. Two sentences. Third sentence added after the prior grade.",
        intro: "Intro text.",
      },
      thesis: "Leadership matters.",
      storyAngle: "Service",
      basisText: "Student goals:\nShow thesis.",
      sectionKeysToScore: ["servant-leadership"],
      priorSnapshot: prior,
    });
    expect(prompt).toContain("Third sentence added");
    expect(prompt).toContain(staleNote);
  });

  it("(b) stale prior note match triggers note-retry wiring in run-grade", () => {
    const scored: PauGradeSectionResult[] = [
      {
        sectionKey: "servant-leadership",
        title: "Servant Leadership",
        scorePercent: 25,
        note: staleNote,
        meetsBar: false,
      },
    ];
    expect(
      staleIncrementalNoteSectionKeys({
        scoredSections: scored,
        priorSnapshot: prior,
        changedSectionKeys: ["servant-leadership"],
      }),
    ).toEqual(["servant-leadership"]);
    const runGrade = readFileSync("lib/server/pau-grade/run-grade.ts", "utf8");
    expect(runGrade).toContain("staleIncrementalNoteSectionKeys");
    expect(runGrade).toMatch(/noteRetrySectionKeys:\s*staleKeys/);
    expect(PAU_GRADE_NOTE_RETRY_USER_PREFIX).toMatch(/NEW note/i);
  });

  it("(c) neutral note replaces still-stale note and keeps score", () => {
    const scored: PauGradeSectionResult[] = [
      {
        sectionKey: "servant-leadership",
        title: "Servant Leadership",
        scorePercent: 25,
        note: staleNote,
        meetsBar: false,
      },
    ];
    const refreshed = applyNeutralNotesForStaleSections({
      scoredSections: scored,
      priorSnapshot: prior,
      sectionKeys: ["servant-leadership"],
    });
    expect(refreshed[0]?.scorePercent).toBe(25);
    expect(refreshed[0]?.note).toBe(INCREMENTAL_REGRADE_NEUTRAL_NOTE);
    expect(gradeNotesMatch(refreshed[0]!.note, staleNote)).toBe(false);

    const retryRow: PauGradeSectionResult = {
      sectionKey: "servant-leadership",
      title: "Servant Leadership",
      scorePercent: 30,
      note: "The third sentence adds a line of support but still needs a thesis link.",
      meetsBar: false,
    };
    const merged = mergeRetriedSectionRows(scored, [retryRow]);
    expect(merged[0]?.note).toContain("third sentence");
    expect(merged[0]?.scorePercent).toBe(25);
    expect(merged[0]?.improvementHint).toBe(scored[0]?.improvementHint);
  });

  it("(d) unchanged sections keep prior score and note after merge", () => {
    const merged = mergeIncrementalPauGrade({
      prior,
      scoredSections: [
        {
          sectionKey: "servant-leadership",
          title: "Servant Leadership",
          scorePercent: 25,
          note: INCREMENTAL_REGRADE_NEUTRAL_NOTE,
          meetsBar: false,
        },
      ],
      changedSectionKeys: ["servant-leadership"],
      currentHashes: sectionTextHashes(sections, {
        "servant-leadership": "new hash",
        intro: "i",
      }),
      sectionMeta: sections,
      drafts: {
        "servant-leadership": "Three sentences now.",
        intro: "",
      },
      modelReasoning: "Regraded servant leadership.",
    });
    const intro = merged.sections.find((row) => row.sectionKey === "intro");
    expect(intro?.scorePercent).toBe(40);
    expect(intro?.note).toBe("Intro stable note.");
  });
});