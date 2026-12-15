import "server-only";

import { MODEL_FAST, grokChatJson } from "@/lib/ai/grok";
import type { AssignmentRequirements } from "@/lib/assignment/schema";
import { flattenPaperSentences } from "@/lib/flow-checks/paper-sentences";
import { hasSupabaseConfig } from "@/lib/env";
import { gradingBasisFromRequirements } from "@/lib/pau-grade/grading-basis";
import { gradePaperHeuristic } from "@/lib/pau-grade/grade-heuristic";
import {
  applyNeutralNotesForStaleSections,
  mergeRetriedSectionRows,
  staleIncrementalNoteSectionKeys,
} from "@/lib/pau-grade/incremental-note-guard";
import { improvementHintForSection } from "@/lib/pau-grade/improvement-hint";
import { buildPauGradeModelUserPrompt, pauGradeModelSystemPrompt } from "@/lib/pau-grade/model-grade-prompt";
import { pauGradeOverallReasoning } from "@/lib/pau-grade/overall-reasoning";
import { lookupModeledSectionRow, type ModeledSectionRow } from "@/lib/pau-grade/resolve-modeled-section";
import { enrichPauGradeSnapshot } from "@/lib/pau-grade/enrich-snapshot";
import { rollupSectionScores } from "@/lib/pau-grade/rollup";
import type { PauGradeSnapshot, PauGradeSectionResult } from "@/lib/pau-grade/types";
import { savedDraftProse as studentDraftText } from "@/lib/papers/student-paper";

const MEETS_BAR = 85;

function logPauGradeFallback(reason: string, detail?: Record<string, unknown>): void {
  console.info("[pau-grade] heuristic fallback", { reason, ...detail });
}

type SectionInput = { key: string; title: string; kind: string; status: string };

type GradeModelInput = {
  sections: SectionInput[];
  drafts: Record<string, string | null | undefined>;
  sectionSentences?: Record<string, string[]>;
  requirements: AssignmentRequirements | null;
  thesis: string;
  storyAngle: string;
  basis: "rubric" | "student_goals";
  rubricLines: string[];
  goalLines: string[];
  sectionKeysToScore?: string[];
  priorSnapshot?: PauGradeSnapshot | null;
  noteRetrySectionKeys?: string[];
};

async function requestPauGradeModel(
  input: GradeModelInput,
): Promise<{ ok: true; reasoning?: string; sections: ModeledSectionRow[] } | { ok: false }> {
  const basisText =
    input.basis === "rubric"
      ? `Rubric:\n${input.rubricLines.join("\n")}`
      : `Student goals:\n${input.goalLines.join("\n")}`;

  const user = buildPauGradeModelUserPrompt({
    sections: input.sections,
    drafts: input.drafts,
    sectionSentences: input.sectionSentences,
    thesis: input.thesis,
    storyAngle: input.storyAngle,
    basisText,
    sectionKeysToScore: input.sectionKeysToScore,
    priorSnapshot: input.priorSnapshot,
    noteRetrySectionKeys: input.noteRetrySectionKeys,
  });

  const res = await grokChatJson({
    model: MODEL_FAST,
    system: pauGradeModelSystemPrompt(input.sectionKeysToScore),
    user,
    temperature: 0,
    reasoningEffort: "none",
    timeoutMs: 10_000,
    jsonSchema: {
      name: "pau_grade",
      schema: {
        type: "object",
        additionalProperties: false,
        required: ["reasoning", "sections"],
        properties: {
          reasoning: { type: "string" },
          sections: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["sectionKey", "scorePercent", "note"],
              properties: {
                sectionKey: { type: "string" },
                scorePercent: { type: "integer" },
                note: { type: "string" },
              },
            },
          },
        },
      },
    },
  });
  if (!res.ok) return { ok: false };
  try {
    const parsed = JSON.parse(res.text) as { reasoning?: string; sections?: ModeledSectionRow[] };
    return { ok: true, reasoning: parsed.reasoning, sections: parsed.sections ?? [] };
  } catch {
    return { ok: false };
  }
}

function sectionResultsFromModeledRows(input: GradeModelInput, modeledRows: ModeledSectionRow[]): {
  sectionResults: PauGradeSectionResult[];
  indexFallbacks: number;
  missingRows: number;
} {
  const scoreKeys = input.sectionKeysToScore ? new Set(input.sectionKeysToScore) : null;
  const sentences = flattenPaperSentences({
    sections: input.sections.map((s) => ({
      key: s.key,
      title: s.title,
      kind: s.kind,
      status: s.status,
      ideas: [],
    })),
    drafts: input.drafts,
    sectionSentences: input.sectionSentences,
  });
  const byKey = new Map(modeledRows.map((row) => [row.sectionKey, row]));
  const confirmed = input.sections
    .filter((s) => s.status === "confirmed")
    .filter((s) => !scoreKeys || scoreKeys.has(s.key));
  let indexFallbacks = 0;
  let missingRows = 0;
  const usedExamples = new Set<string>();
  const sectionResults: PauGradeSectionResult[] = confirmed.map((section, index) => {
    const text = studentDraftText(input.drafts, section.key);
    if (!text.trim()) {
      return gradePaperHeuristic({
        sections: input.sections,
        drafts: input.drafts,
        requirements: input.requirements,
        thesis: input.thesis,
        sentences,
        storyAngle: input.storyAngle,
      }).sections.find((row) => row.sectionKey === section.key)!;
    }
    const lookup = lookupModeledSectionRow(section.key, index, modeledRows, byKey);
    if (lookup.matchedBy === "index" && !byKey.has(section.key)) indexFallbacks += 1;
    const modeled = lookup.row;
    if (!modeled) {
      missingRows += 1;
      logPauGradeFallback("section_row_missing", { sectionKey: section.key, modeledCount: modeledRows.length });
      return gradePaperHeuristic({
        sections: input.sections,
        drafts: input.drafts,
        requirements: input.requirements,
        thesis: input.thesis,
        sentences,
        storyAngle: input.storyAngle,
      }).sections.find((row) => row.sectionKey === section.key)!;
    }
    const scorePercent = Math.max(0, Math.min(100, Math.round(modeled.scorePercent ?? 0)));
    const meetsBar = scorePercent >= MEETS_BAR;
    const row: PauGradeSectionResult = {
      sectionKey: section.key,
      title: section.title,
      scorePercent,
      note: modeled.note?.trim() || (meetsBar ? "Meets the bar." : "Room to strengthen this section."),
      meetsBar,
    };
    if (!meetsBar) {
      row.improvementHint = improvementHintForSection({
        kind: section.kind,
        thesis: input.thesis,
        sentences,
        sectionIndex: index,
        usedExamples,
      });
    }
    return row;
  });
  return { sectionResults, indexFallbacks, missingRows };
}

async function gradeWithModel(input: GradeModelInput): Promise<PauGradeSnapshot | null> {
  const scoreKeys = input.sectionKeysToScore ? new Set(input.sectionKeysToScore) : null;
  const first = await requestPauGradeModel(input);
  if (!first.ok) {
    logPauGradeFallback("model_response_not_ok");
    return null;
  }

  try {
    const initial = sectionResultsFromModeledRows(input, first.sections);
    let sectionResults = initial.sectionResults;
    const { indexFallbacks, missingRows } = initial;
    let modelReasoning = first.reasoning;

    if (input.sectionKeysToScore?.length && input.priorSnapshot) {
      let staleKeys = staleIncrementalNoteSectionKeys({
        scoredSections: sectionResults,
        priorSnapshot: input.priorSnapshot,
        changedSectionKeys: input.sectionKeysToScore,
      });
      if (staleKeys.length) {
        const retry = await requestPauGradeModel({
          ...input,
          sectionKeysToScore: staleKeys,
          noteRetrySectionKeys: staleKeys,
        });
        if (retry.ok) {
          const retryBuilt = sectionResultsFromModeledRows(
            { ...input, sectionKeysToScore: staleKeys },
            retry.sections,
          );
          sectionResults = mergeRetriedSectionRows(sectionResults, retryBuilt.sectionResults);
          if (retry.reasoning?.trim()) modelReasoning = retry.reasoning;
          staleKeys = staleIncrementalNoteSectionKeys({
            scoredSections: sectionResults,
            priorSnapshot: input.priorSnapshot,
            changedSectionKeys: input.sectionKeysToScore,
          });
        }
        if (staleKeys.length) {
          sectionResults = applyNeutralNotesForStaleSections({
            scoredSections: sectionResults,
            priorSnapshot: input.priorSnapshot,
            sectionKeys: staleKeys,
          });
        }
      }
    }

    if (!sectionResults.length) {
      logPauGradeFallback("no_sections_scored");
      return null;
    }
    if (indexFallbacks > 0) {
      console.info("[pau-grade] modeled section key mismatch; used index fallback", {
        indexFallbacks,
        modeledKeys: first.sections.map((row) => row.sectionKey),
      });
    }
    if (missingRows === sectionResults.length) {
      logPauGradeFallback("all_sections_unmatched", { modeledCount: first.sections.length });
      return null;
    }

    const sentences = flattenPaperSentences({
      sections: input.sections.map((s) => ({
        key: s.key,
        title: s.title,
        kind: s.kind,
        status: s.status,
        ideas: [],
      })),
      drafts: input.drafts,
      sectionSentences: input.sectionSentences,
    });

    const allSectionsForReasoning = scoreKeys
      ? input.sections
          .filter((s) => s.status === "confirmed")
          .map((section) => {
            const scored = sectionResults.find((row) => row.sectionKey === section.key);
            if (scored) return scored;
            const prior = input.priorSnapshot?.sections.find((row) => row.sectionKey === section.key);
            if (prior) return prior;
            return gradePaperHeuristic({
              sections: input.sections,
              drafts: input.drafts,
              requirements: input.requirements,
              thesis: input.thesis,
              sentences,
              storyAngle: input.storyAngle,
            }).sections.find((row) => row.sectionKey === section.key)!;
          })
      : sectionResults;

    const base: PauGradeSnapshot = {
      v: 1,
      at: Date.now(),
      totalPercent: rollupSectionScores(allSectionsForReasoning.map((s) => s.scorePercent)),
      reasoning: pauGradeOverallReasoning({
        modelReasoning: modelReasoning,
        sections: allSectionsForReasoning,
        drafts: input.drafts,
      }),
      basis: input.basis,
      sections: sectionResults,
      gradeSource: "model",
    };
    return enrichPauGradeSnapshot({
      snapshot: base,
      requirements: input.requirements,
      sections: input.sections,
      drafts: input.drafts,
      sectionSentences: input.sectionSentences,
      changedSectionKeys: input.sectionKeysToScore,
    });
  } catch (error) {
    logPauGradeFallback("model_json_parse_error", { message: String((error as Error)?.message ?? error).slice(0, 120) });
    return null;
  }
}

export type RunPauGradeOptions = {
  sectionKeysToScore?: string[];
  priorSnapshot?: PauGradeSnapshot | null;
  gradeWithModelFn?: typeof gradeWithModel;
};

export async function runPauGrade(input: {
  sections: SectionInput[];
  drafts: Record<string, string | null | undefined>;
  sectionSentences?: Record<string, string[]>;
  requirements: AssignmentRequirements | null;
  thesis: string;
  storyAngle: string;
}, opts?: RunPauGradeOptions): Promise<PauGradeSnapshot> {
  const { basis, rubricLines, goalLines } = gradingBasisFromRequirements(input.requirements);
  const sentences = flattenPaperSentences({
    sections: input.sections.map((s) => ({
      key: s.key,
      title: s.title,
      kind: s.kind,
      status: s.status,
      ideas: [],
    })),
    drafts: input.drafts,
    sectionSentences: input.sectionSentences,
  });
  const scoreKeys = opts?.sectionKeysToScore;
  const heuristicSnap = gradePaperHeuristic({ ...input, sentences });
  const fallbackSections = scoreKeys
    ? heuristicSnap.sections.filter((row) => scoreKeys.includes(row.sectionKey))
    : heuristicSnap.sections;
  const fallback =
    scoreKeys && scoreKeys.length
      ? { ...heuristicSnap, sections: fallbackSections }
      : heuristicSnap;
  if (!hasSupabaseConfig()) return fallback;
  const gradeFn = opts?.gradeWithModelFn ?? gradeWithModel;
  const modeled = await gradeFn({
    ...input,
    basis,
    rubricLines,
    goalLines,
    sectionKeysToScore: scoreKeys,
    priorSnapshot: opts?.priorSnapshot,
  });
  if (modeled) return modeled;
  logPauGradeFallback("grade_with_model_null", { partial: Boolean(scoreKeys?.length) });
  const enrichedFallback = enrichPauGradeSnapshot({
    snapshot: {
      ...fallback,
      gradeSource: "heuristic",
      fallbackReason: "grade_with_model_null",
    },
    requirements: input.requirements,
    sections: input.sections,
    drafts: input.drafts,
    sectionSentences: input.sectionSentences,
    changedSectionKeys: scoreKeys,
  });
  return enrichedFallback;
}