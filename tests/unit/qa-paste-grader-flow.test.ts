import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { planFlowChecksOpen } from "@/lib/flow-checks/open-plan";
import { textMatchesCoachingExample, normalizeExampleMatchText } from "@/lib/flow-checks/example-paste-guard";
import { dedupeImprovementHintsForSections } from "@/lib/pau-grade/finalize-snapshot";
import { gradePaperHeuristic } from "@/lib/pau-grade/grade-heuristic";
import { pauGradeOverallReasoning } from "@/lib/pau-grade/overall-reasoning";
import { emptyRequirements } from "@/lib/assignment/schema";
import { flattenPaperSentences } from "@/lib/flow-checks/paper-sentences";
import { mergeIncrementalPauGrade } from "@/lib/pau-grade/incremental-grade";
import type { PauGradeHistory, PauGradeSnapshot } from "@/lib/pau-grade/types";
import {
  COACHING_PASTE_SAVE_ERROR,
  isStudentSectionDraftField,
  validateSectionDraftAutosave,
} from "@/lib/papers/coaching-draft-save-block";
import { coachingExampleStringsFromSection } from "@/lib/papers/coaching-example-harvest";
import { pauGradeExamplesFromHistory } from "@/lib/papers/coaching-paste-blocklist";

const legacyExample =
  "Imagine describing one senior citizen's story of finding community at a weekly chess club in the park.";

describe("QA paste guard, grader incremental, flow open", () => {
  it("#265 harvests pre-#268 snapshot hint field and matches pasted text", () => {
    const legacySection = {
      sectionKey: "body1",
      title: "Body",
      scorePercent: 40,
      note: "n",
      meetsBar: false,
      improvementHint: {
        structureNote: "Support belongs with the claim.",
        leadIn: "Consider how we could write it like this:",
        hint: legacyExample,
        exampleProtected: false,
      },
    };
    expect(coachingExampleStringsFromSection(legacySection)).toContain(legacyExample);
    const history: PauGradeHistory = {
      v: 1,
      snapshots: [{ v: 1, at: 1, totalPercent: 40, reasoning: "r", basis: "student_goals", sections: [legacySection as never] }],
    };
    const blocklist = pauGradeExamplesFromHistory(history);
    expect(blocklist).toContain(legacyExample);
    const pasted = legacyExample.replace("park.", "park…");
    expect(normalizeExampleMatchText(pasted)).toContain("park");
    expect(textMatchesCoachingExample(pasted, blocklist)).toBe(true);
    expect(readFileSync("components/stages/drafting/drafting-stage.tsx", "utf8")).toContain("coaching-examples");
    expect(readFileSync("lib/papers/use-draft-save.ts", "utf8")).toContain("persistFieldResult");
    expect(readFileSync("app/api/papers/[paperId]/autosave/route.ts", "utf8")).toContain("validateSectionDraftAutosave");
  });

  it("#265 client and server reject coaching example on save/autosave", () => {
    const blocklist = [legacyExample];
    expect(validateSectionDraftAutosave({ fieldKey: "draft:body1", text: legacyExample, blocklist })).toEqual({
      ok: false,
      error: COACHING_PASTE_SAVE_ERROR,
    });
    expect(validateSectionDraftAutosave({ fieldKey: "draft:body1:wip", text: legacyExample, blocklist })).toEqual({
      ok: false,
      error: COACHING_PASTE_SAVE_ERROR,
    });
    expect(isStudentSectionDraftField("draft:intro")).toBe(true);
    expect(isStudentSectionDraftField("loop_session")).toBe(false);
    const stage = readFileSync("components/stages/drafting/drafting-stage.tsx", "utf8");
    expect(stage).toContain("persistFieldResult");
    expect(stage).toContain("COACHING_PASTE_SAVE_ERROR");
  });

  it("#266 fresh grade overall reasoning names each empty section", () => {
    const gradeSections = [
      { key: "intro", title: "Introduction", kind: "intro", status: "confirmed" as const },
      { key: "body1", title: "Body one", kind: "body", status: "confirmed" as const },
    ];
    const drafts = { intro: "", body1: "Schools need later start times because teens are tired every morning." };
    const sentences = flattenPaperSentences({
      sections: gradeSections.map((s) => ({ ...s, ideas: ["Schools should start later."] })),
      drafts,
    });
    const snap = gradePaperHeuristic({
      sections: gradeSections,
      drafts,
      requirements: emptyRequirements(),
      thesis: "Schools should start later.",
      sentences,
      storyAngle: "",
    });
    expect(snap.reasoning).toContain("Your Introduction is empty (0%).");
    expect(
      pauGradeOverallReasoning({
        modelReasoning: "Model summary.",
        sections: snap.sections,
        drafts,
      }),
    ).toContain("Your Introduction is empty (0%).");
  });

  it("#266 incremental regrade names empty unchanged intro in overall reasoning", () => {
    const prior: PauGradeSnapshot = {
      v: 1,
      at: 1,
      totalPercent: 40,
      reasoning: "Body one needs a stronger link to the thesis.",
      basis: "student_goals",
      sectionHashes: { intro: "empty", body1: "old" },
      sections: [
        {
          sectionKey: "intro",
          title: "Introduction",
          scorePercent: 0,
          note: "empty",
          meetsBar: false,
        },
        {
          sectionKey: "body1",
          title: "Body one",
          scorePercent: 50,
          note: "n",
          meetsBar: false,
        },
      ],
    };
    const scored = [
      {
        sectionKey: "body1",
        title: "Body one",
        scorePercent: 60,
        note: "better",
        meetsBar: false,
      },
    ];
    const drafts = {
      intro: "",
      body1: "Schools need later start times because teens are tired every single morning.",
    };
    const merged = mergeIncrementalPauGrade({
      prior,
      scoredSections: scored,
      changedSectionKeys: ["body1"],
      currentHashes: { intro: "empty", body1: "new" },
      sectionMeta: [
        { key: "body1", title: "Body", status: "confirmed" },
        { key: "intro", title: "Introduction", status: "confirmed" },
      ],
      drafts,
      modelReasoning: "The body paragraph shows more specific evidence.",
    });
    expect(merged.reasoning).toContain("Your Introduction is empty (0%).");
    expect(merged.sections.find((row) => row.sectionKey === "intro")?.scorePercent).toBe(0);
  });

  it("#266 incremental merge dedupes only changed section hints", () => {
    const duplicate =
      "Because the river flooded the lower trail, hikers could see why the ranger closed that loop for the season.";
    const prior: PauGradeSnapshot = {
      v: 1,
      at: 1,
      totalPercent: 50,
      reasoning: "Frozen overall reasoning from first grade.",
      basis: "student_goals",
      sectionHashes: { body1: "a", intro: "b" },
      sections: [
        {
          sectionKey: "body1",
          title: "B1",
          scorePercent: 50,
          note: "n",
          meetsBar: false,
          improvementHint: {
            structureNote: "s",
            leadIn: "l",
            exampleSentence: duplicate,
            exampleProtected: false,
          },
        },
        {
          sectionKey: "intro",
          title: "I",
          scorePercent: 40,
          note: "n2",
          meetsBar: false,
          improvementHint: {
            structureNote: "s",
            leadIn: "l",
            exampleSentence: duplicate,
            exampleProtected: false,
          },
        },
      ],
    };
    const scored = [
      {
        sectionKey: "body1",
        title: "B1",
        scorePercent: 55,
        note: "new",
        meetsBar: false,
        improvementHint: {
          structureNote: "s",
          leadIn: "l",
          exampleSentence: duplicate,
          exampleProtected: false,
        },
      },
    ];
    const merged = mergeIncrementalPauGrade({
      prior,
      scoredSections: scored,
      changedSectionKeys: ["body1"],
      currentHashes: { body1: "a2", intro: "b" },
      sectionMeta: [
        { key: "body1", title: "B1", status: "confirmed" },
        { key: "intro", title: "I", status: "confirmed" },
      ],
      drafts: { body1: "Some student words here for scoring.", intro: "Intro draft text." },
      modelReasoning: prior.reasoning,
    });
    expect(merged.sections.find((row) => row.sectionKey === "intro")?.improvementHint?.exampleSentence).toBe(duplicate);
    const deduped = dedupeImprovementHintsForSections({
      snapshot: merged,
      sectionKeysToRefresh: ["body1"],
      sectionMeta: [
        { key: "body1", kind: "body" },
        { key: "intro", kind: "intro" },
      ],
      thesis: "T",
      sentences: [],
    });
    expect(deduped.sections[0]?.improvementHint?.exampleSentence).not.toBe(duplicate);
    expect(readFileSync("lib/pau-grade/incremental-grade.ts", "utf8")).toContain("pauGradeOverallReasoning");
    expect(readFileSync("app/api/papers/[paperId]/pau-grade/route.ts", "utf8")).toContain("drafts,");
  });

  it("#261 first flow open reuses stored analysis when hashes match", () => {
    const plan = planFlowChecksOpen({
      analysis: { v: 1, at: 1, flags: [{ id: "f", type: "transition", sectionKey: "b", sentenceIndex: 0, reason: "r" }], sectionHashes: { b: "hash" } },
      currentHashes: { b: "hash" },
    });
    expect(plan.kind).toBe("reuse_cached");
    const incremental = planFlowChecksOpen({
      analysis: { v: 1, at: 1, flags: [], sectionHashes: { b: "old" } },
      currentHashes: { b: "new" },
    });
    expect(incremental.kind).toBe("incremental");
    expect(readFileSync("app/api/papers/[paperId]/flow-checks/open/route.ts", "utf8")).toContain("planFlowChecksOpen");
    expect(readFileSync("app/api/papers/[paperId]/flow-checks/open/route.ts", "utf8")).not.toMatch(/if \(!analysis\)[\s\S]*runFlowAnalysisForSections/);
  });
});