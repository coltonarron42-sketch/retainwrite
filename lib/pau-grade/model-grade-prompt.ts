// SOP: coaching only, never generate submission text

import type { PauGradeSnapshot } from "@/lib/pau-grade/types";
import { studentDraftText } from "@/lib/drafting/write-order";

export const PAU_GRADE_MODEL_SYSTEM =
  "Grade a student paper section by section. Return scores 0-100 per section on existing text only. Never write replacement sentences or coaching examples for the student.";

export const PAU_GRADE_INCREMENTAL_SYSTEM_SUFFIX =
  " On a partial regrade you receive the whole paper for context but must return rows only for the section keys marked SCORE. Each section to score includes its previous score and note: change the score only when the edited text clearly makes that section better or worse, and say in the note what changed about the writing.";

type SectionInput = { key: string; title: string; kind: string; status: string };

export function buildPauGradeModelUserPrompt(input: {
  sections: SectionInput[];
  drafts: Record<string, string | null | undefined>;
  thesis: string;
  storyAngle: string;
  basisText: string;
  sectionKeysToScore?: string[];
  priorSnapshot?: PauGradeSnapshot | null;
}): string {
  const scoreKeys = input.sectionKeysToScore?.length ? new Set(input.sectionKeysToScore) : null;
  const priorByKey = new Map(
    (input.priorSnapshot?.sections ?? []).map((row) => [row.sectionKey, row]),
  );
  const sectionBlocks = input.sections
    .filter((section) => section.status === "confirmed")
    .map((section) => {
      const text = studentDraftText(input.drafts, section.key).slice(0, 1200);
      const scoreThis = !scoreKeys || scoreKeys.has(section.key);
      const header = scoreThis
        ? `[${section.key}] ${section.title} (SCORE THIS SECTION)`
        : `[${section.key}] ${section.title} (context only — do not score)`;
      if (!scoreThis) {
        return `${header}\n${text}`;
      }
      const prior = priorByKey.get(section.key);
      const priorLines =
        scoreKeys && prior
          ? `Previous score: ${prior.scorePercent}\nPrevious note: ${prior.note.replace(/\s+/g, " ").trim()}`
          : scoreKeys
            ? "Previous score: (none)\nPrevious note: (none)"
            : "";
      return priorLines ? `${header}\n${priorLines}\n${text}` : `${header}\n${text}`;
    })
    .join("\n\n");

  const scoreList =
    scoreKeys && scoreKeys.size
      ? `\nReturn section rows only for these keys: ${[...scoreKeys].join(", ")}.\n`
      : "";

  return `${input.basisText}${scoreList}\nThesis: ${input.thesis.slice(0, 300)}\nStory: ${input.storyAngle.slice(0, 300)}\n\nSections:\n${sectionBlocks.slice(0, 6000)}`;
}

export function pauGradeModelSystemPrompt(sectionKeysToScore?: string[]): string {
  if (sectionKeysToScore?.length) {
    return PAU_GRADE_MODEL_SYSTEM + PAU_GRADE_INCREMENTAL_SYSTEM_SUFFIX;
  }
  return PAU_GRADE_MODEL_SYSTEM;
}