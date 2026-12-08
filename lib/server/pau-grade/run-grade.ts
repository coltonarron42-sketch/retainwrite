import "server-only";

import { MODEL_FAST, grokChatJson } from "@/lib/ai/grok";
import type { AssignmentRequirements } from "@/lib/assignment/schema";
import { flattenPaperSentences } from "@/lib/flow-checks/paper-sentences";
import { hasSupabaseConfig } from "@/lib/env";
import { gradingBasisFromRequirements } from "@/lib/pau-grade/grading-basis";
import { gradePaperHeuristic } from "@/lib/pau-grade/grade-heuristic";
import { improvementHintForSection } from "@/lib/pau-grade/improvement-hint";
import { rollupSectionScores } from "@/lib/pau-grade/rollup";
import type { PauGradeSnapshot, PauGradeSectionResult } from "@/lib/pau-grade/types";
import { studentDraftText } from "@/lib/drafting/write-order";

const MEETS_BAR = 85;

type SectionInput = { key: string; title: string; kind: string; status: string };

async function gradeWithModel(input: {
  sections: SectionInput[];
  drafts: Record<string, string | null | undefined>;
  requirements: AssignmentRequirements | null;
  thesis: string;
  storyAngle: string;
  basis: "rubric" | "student_goals";
  rubricLines: string[];
  goalLines: string[];
  sectionKeysToScore?: string[];
}): Promise<PauGradeSnapshot | null> {
  const scoreKeys = input.sectionKeysToScore ? new Set(input.sectionKeysToScore) : null;
  const corpus = input.sections
    .filter((section) => !scoreKeys || scoreKeys.has(section.key))
    .map((section) => {
      const text = studentDraftText(input.drafts, section.key);
      return `[${section.key}] ${section.title}\n${text.slice(0, 1200)}`;
    })
    .join("\n\n");
  const basisText =
    input.basis === "rubric"
      ? `Rubric:\n${input.rubricLines.join("\n")}`
      : `Student goals:\n${input.goalLines.join("\n")}`;

  const res = await grokChatJson({
    model: MODEL_FAST,
    system:
      "Grade a student paper section by section. Return scores 0-100 per section on existing text only. Never write replacement sentences for the student. improvementExample must be a complete off-topic coaching sentence when score < 85.",
    user: `${basisText}\nThesis: ${input.thesis.slice(0, 300)}\nStory: ${input.storyAngle.slice(0, 300)}\n\nSections:\n${corpus.slice(0, 6000)}`,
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
                improvementExample: { type: "string" },
              },
            },
          },
        },
      },
    },
  });
  if (!res.ok) return null;
  try {
    const parsed = JSON.parse(res.text) as {
      reasoning?: string;
      sections?: { sectionKey: string; scorePercent: number; note: string; improvementExample?: string }[];
    };
    const sentences = flattenPaperSentences({
      sections: input.sections.map((s) => ({
        key: s.key,
        title: s.title,
        kind: s.kind,
        status: s.status,
        ideas: [],
      })),
      drafts: input.drafts,
    });
    const byKey = new Map(parsed.sections?.map((row) => [row.sectionKey, row]));
    const sectionResults: PauGradeSectionResult[] = input.sections
      .filter((s) => s.status === "confirmed")
      .filter((s) => !scoreKeys || scoreKeys.has(s.key))
      .map((section) => {
        const text = studentDraftText(input.drafts, section.key);
        const modeled = byKey.get(section.key);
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
        const scorePercent = Math.max(0, Math.min(100, Math.round(modeled?.scorePercent ?? 60)));
        const meetsBar = scorePercent >= MEETS_BAR;
        const row: PauGradeSectionResult = {
          sectionKey: section.key,
          title: section.title,
          scorePercent,
          note: modeled?.note?.trim() || (meetsBar ? "Meets the bar." : "Room to strengthen this section."),
          meetsBar,
        };
        if (!meetsBar) {
          row.improvementHint = improvementHintForSection({
            kind: section.kind,
            thesis: input.thesis,
            sentences,
            modelExample: modeled?.improvementExample,
          });
        }
        return row;
      });

    return {
      v: 1,
      at: Date.now(),
      totalPercent: rollupSectionScores(sectionResults.map((s) => s.scorePercent)),
      reasoning: parsed.reasoning?.trim() || "Graded on your written sections.",
      basis: input.basis,
      sections: sectionResults,
    };
  } catch {
    return null;
  }
}

export type RunPauGradeOptions = {
  sectionKeysToScore?: string[];
  gradeWithModelFn?: typeof gradeWithModel;
};

export async function runPauGrade(input: {
  sections: SectionInput[];
  drafts: Record<string, string | null | undefined>;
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
  });
  return modeled ?? fallback;
}