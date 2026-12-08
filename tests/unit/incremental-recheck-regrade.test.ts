import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/env", () => ({ hasSupabaseConfig: () => true }));
import { emptyRequirements } from "@/lib/assignment/schema";
import {
  mergeIncrementalFlowAnalysis,
  reconcileFlowProgressForIncrementalRecheck,
} from "@/lib/flow-checks/incremental-analysis";
import { buildFlowSessionView } from "@/lib/flow-checks/session-view";
import { emptyFlowProgress, markFlag } from "@/lib/flow-checks/progress";
import type { FlowAnalysis, FlowFlag } from "@/lib/flow-checks/types";
import { replaceSectionSentence } from "@/lib/flow-checks/fix";
import { flattenPaperSentences } from "@/lib/flow-checks/paper-sentences";
import { mergeIncrementalPauGrade } from "@/lib/pau-grade/incremental-grade";
import { gradePaperHeuristic } from "@/lib/pau-grade/grade-heuristic";
import type { PauGradeSectionResult, PauGradeSnapshot } from "@/lib/pau-grade/types";
import { changedSectionKeys, hashSectionSavedText, sectionTextHashes } from "@/lib/papers/section-text-hash";
import { runFlowAnalysisForSections } from "@/lib/server/flow-checks/run-analysis";
import { runPauGrade } from "@/lib/server/pau-grade/run-grade";

const sections = [
  { key: "body1", title: "Body one", kind: "body", status: "confirmed" as const, ideas: ["Sleep helps learning."] },
  { key: "body2", title: "Body two", kind: "body", status: "confirmed" as const, ideas: ["Schools matter."] },
  { key: "intro", title: "Introduction", kind: "intro", status: "confirmed" as const, ideas: ["Schools should start later."] },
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

describe("section text hashes", () => {
  it("detects only changed section keys", () => {
    const prior = sectionTextHashes(sections, draftsA);
    const current = sectionTextHashes(sections, draftsB);
    expect(changedSectionKeys(prior, current)).toEqual(["body1"]);
    expect(changedSectionKeys(current, current)).toEqual([]);
    expect(hashSectionSavedText("a")).not.toBe(hashSectionSavedText("b"));
  });
});

describe("incremental flow checks #261", () => {
  const sentencesA = flattenPaperSentences({ sections, drafts: draftsA });
  const sentencesB = flattenPaperSentences({ sections, drafts: draftsB });

  it("keeps flags and resolutions for unchanged sections while replacing changed ones", () => {
    const introFlag: FlowFlag = {
      id: "intro-flag",
      type: "transition",
      sectionKey: "intro",
      sentenceIndex: 0,
      reason: "intro reason",
    };
    const body1Old: FlowFlag = {
      id: "body1-old",
      type: "choppy_order",
      sectionKey: "body1",
      sentenceIndex: 0,
      reason: "old",
    };
    const prior: FlowAnalysis = {
      v: 1,
      at: 1,
      flags: [introFlag, body1Old],
      sectionHashes: sectionTextHashes(sections, draftsA),
    };
    const body1New: FlowFlag = {
      id: "body1-new",
      type: "logic_fit",
      sectionKey: "body1",
      sentenceIndex: 1,
      reason: "new edit",
    };
    const currentHashes = sectionTextHashes(sections, draftsB);
    const merged = mergeIncrementalFlowAnalysis({
      prior,
      newFlags: [body1New],
      changedSectionKeys: ["body1"],
      currentHashes,
      sentences: sentencesB,
    });
    expect(merged.flags.some((f) => f.id === "intro-flag")).toBe(true);
    expect(merged.flags.some((f) => f.id === "body1-old")).toBe(false);
    expect(merged.flags.some((f) => f.id === "body1-new")).toBe(true);

    const progress = markFlag(markFlag(emptyFlowProgress(), "intro-flag", "fixed"), "body1-old", "skipped");
    const progressDone = { ...progress, finalPassDone: true };
    const reconciled = reconcileFlowProgressForIncrementalRecheck({
      progress: progressDone,
      priorFlags: prior.flags,
      mergedFlags: merged.flags,
      changedSectionKeys: ["body1"],
    });
    expect(reconciled.resolved["intro-flag"]).toBe("fixed");
    expect(reconciled.resolved["body1-old"]).toBeUndefined();
    expect(reconciled.finalPassDone).toBe(false);

    const view = buildFlowSessionView({
      analysis: merged,
      progress: reconciled,
      sentences: sentencesB,
      mode: "work",
    });
    expect(view.phase).toBe("flag");
    expect((view as { flag?: { id: string } }).flag?.id).toBe("body1-new");
  });

  it("calls the model with sentences from changed sections only", async () => {
    const seenKeys: string[] = [];
    const sentences = flattenPaperSentences({ sections, drafts: draftsB });
    await runFlowAnalysisForSections(
      { sentences, thesis: "Schools should start later.", sectionKinds: { body1: "body", body2: "body", intro: "intro" } },
      ["body1"],
      {
        analyzeWithModelFn: async (input) => {
          seenKeys.push(...input.sentences.map((row) => row.sectionKey));
          return [
            {
              id: "m1",
              type: "transition",
              sectionKey: "body1",
              sentenceIndex: 0,
              reason: "mock",
            },
          ];
        },
      },
    );
    expect([...new Set(seenKeys)]).toEqual(["body1"]);
  });

  it("flow fix updates section hash so reopen keeps resolutions and flag ids", () => {
    const flag: FlowFlag = {
      id: "body1-flag",
      type: "choppy_order",
      sectionKey: "body1",
      sentenceIndex: 0,
      reason: "short",
    };
    const introFlag: FlowFlag = {
      id: "intro-flag",
      type: "transition",
      sectionKey: "intro",
      sentenceIndex: 0,
      reason: "intro",
    };
    let analysis: FlowAnalysis = {
      v: 1,
      at: 1,
      flags: [flag, introFlag],
      sectionHashes: sectionTextHashes(sections, draftsA),
    };
    const fixedBody = replaceSectionSentence(
      draftsA.body1,
      0,
      "Schools need later start times because teens are tired and cannot focus early.",
    );
    const draftsAfterFix = { ...draftsA, body1: fixedBody };
    analysis = {
      ...analysis,
      sectionHashes: {
        ...analysis.sectionHashes!,
        body1: hashSectionSavedText(fixedBody),
      },
    };
    const progress = markFlag(emptyFlowProgress(), flag.id, "fixed");
    expect(changedSectionKeys(analysis.sectionHashes, sectionTextHashes(sections, draftsAfterFix))).toEqual([]);
    const priorIds = analysis.flags.map((row) => row.id);
    expect(progress.resolved[flag.id]).toBe("fixed");
    expect(analysis.flags.map((row) => row.id)).toEqual(priorIds);

    const advance = readFileSync("app/api/papers/[paperId]/flow-checks/advance/route.ts", "utf8");
    expect(advance).toContain("hashSectionSavedText(updated)");
    expect(advance).toMatch(/body\.action === "fix"[\s\S]*writeFlowAnalysis/);
  });

  it("open route re-analyzes changed sections once with no background overwrite", () => {
    const open = readFileSync("app/api/papers/[paperId]/flow-checks/open/route.ts", "utf8");
    expect(open).toContain("changedSectionKeys");
    expect(open).toContain("runFlowAnalysisForSections");
    expect(open).toContain("mergeIncrementalFlowAnalysis");
    expect(open).toContain("writeFlowProgress");
    expect(open).not.toMatch(/void runFlowAnalysis/);
    expect(open.match(/await writeFlowAnalysis/g)?.length).toBeGreaterThanOrEqual(1);
  });
});

function collectClientSourceFiles(dir: string, acc: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    const stat = statSync(path);
    if (stat.isDirectory()) collectClientSourceFiles(path, acc);
    else if (path.endsWith(".tsx") || path.endsWith(".ts")) acc.push(path);
  }
  return acc;
}

describe("section-text-hash stays server-only", () => {
  it("is not imported by client components or app pages", () => {
    const roots = ["components", join("app", "app")];
    for (const root of roots) {
      for (const file of collectClientSourceFiles(root)) {
        const src = readFileSync(file, "utf8");
        expect(src, file).not.toContain("section-text-hash");
        expect(src, file).not.toMatch(/from ["']node:crypto["']/);
      }
    }
  });
});

describe("incremental Pau regrade #259", () => {
  const gradeSections = sections.map((s) => ({ key: s.key, title: s.title, kind: s.kind, status: s.status }));

  it("copies unchanged section scores and re-rolls the total", () => {
    const prior: PauGradeSnapshot = {
      v: 1,
      at: 1,
      totalPercent: 70,
      reasoning: "Prior",
      basis: "student_goals",
      sectionHashes: sectionTextHashes(gradeSections, draftsA),
      sections: [
        { sectionKey: "body1", title: "Body one", scorePercent: 60, note: "body1 old", meetsBar: false },
        { sectionKey: "body2", title: "Body two", scorePercent: 90, note: "body2 stable", meetsBar: true },
        { sectionKey: "intro", title: "Introduction", scorePercent: 80, note: "intro stable", meetsBar: false },
      ],
    };
    const rescored: PauGradeSectionResult = {
      sectionKey: "body1",
      title: "Body one",
      scorePercent: 75,
      note: "body1 improved",
      meetsBar: false,
    };
    const merged = mergeIncrementalPauGrade({
      prior,
      scoredSections: [rescored],
      changedSectionKeys: ["body1"],
      currentHashes: sectionTextHashes(gradeSections, draftsB),
      sectionMeta: gradeSections,
      drafts: draftsB,
      modelReasoning: "Updated body",
    });
    expect(merged.sections.find((row) => row.sectionKey === "body2")?.note).toBe("body2 stable");
    expect(merged.sections.find((row) => row.sectionKey === "body1")?.note).toBe("body1 improved");
    expect(merged.totalPercent).toBe(Math.round((75 + 90 + 80) / 3));
  });

  it("scores only changed sections when using runPauGrade partial mode", async () => {
    const gradeFn = vi.fn(async () => ({
      v: 1 as const,
      at: Date.now(),
      totalPercent: 50,
      reasoning: "partial",
      basis: "student_goals" as const,
      sections: [{ sectionKey: "body1", title: "Body one", scorePercent: 50, note: "partial", meetsBar: false }],
    }));
    await runPauGrade(
      {
        sections: gradeSections,
        drafts: draftsB,
        requirements: emptyRequirements(),
        thesis: "Schools should start later.",
        storyAngle: "Teen sleep",
      },
      { sectionKeysToScore: ["body1"], gradeWithModelFn: gradeFn },
    );
    expect(gradeFn).toHaveBeenCalledTimes(1);
    const calls = gradeFn.mock.calls as unknown as [{ sectionKeysToScore?: string[] }][];
    expect(calls[0]?.[0]?.sectionKeysToScore).toEqual(["body1"]);
  });

  it("pau-grade route stores hashes and merges on regrade", () => {
    const route = readFileSync("app/api/papers/[paperId]/pau-grade/route.ts", "utf8");
    expect(route).toContain("sectionTextHashes");
    expect(route).toContain("mergeIncrementalPauGrade");
    expect(route).toContain("sectionKeysToScore: changed");
  });

  it("heuristic partial grade still returns only requested sections", () => {
    const sentences = flattenPaperSentences({ sections, drafts: draftsB });
    const snap = gradePaperHeuristic({
      sections: gradeSections,
      drafts: draftsB,
      requirements: emptyRequirements(),
      thesis: "Schools should start later.",
      storyAngle: "Teen sleep",
      sentences,
    });
    const partial = snap.sections.filter((row) => row.sectionKey === "body1");
    expect(partial).toHaveLength(1);
  });
});