// SOP: coaching only, never generate submission text

import type { PauGradeSnapshot } from "@/lib/pau-grade/types";
import { savedDraftProse as studentDraftText } from "@/lib/papers/student-paper";
import { splitSentences } from "@/lib/text/sentences";

export const PAU_GRADE_MODEL_SYSTEM =
  "Grade a student paper section by section. Return scores 0-100 per section on existing text only. Read every sentence listed in a section, in whatever order the student saved them: an opening or context sentence can come after the thesis, so judge what each sentence does, not where it sits. Never write replacement sentences or coaching examples for the student.";

export const PAU_GRADE_INCREMENTAL_SYSTEM_SUFFIX =
  " On a partial regrade you receive the whole paper for context but must return rows only for the section keys marked SCORE. Each section to score includes its previous score, note, and when available previous text: compare previous text to current text, describe only what actually changed, and do not claim words or ideas that are not in the current text. When previous text is unavailable, describe the current text only and do not say what was added or removed. Change the score only when the edited text clearly makes that section better or worse. Write a fresh note for every SCORE section. The note must not repeat the previous note word for word, must not describe content that is no longer accurate, and must say briefly what the edit changed or that it did not clearly change how well the section meets the bar. The score may stay the same.";

export const PAU_GRADE_PREVIOUS_TEXT_UNAVAILABLE =
  "Previous text: (unavailable — describe the current text only; do not claim what was added or removed)";

export const PAU_GRADE_NOTE_RETRY_USER_PREFIX =
  "IMPORTANT: Your last notes repeated the previous notes word for word for these sections. Write a NEW note for each listed SCORE section about the student's CURRENT text only. Do not copy the previous note. Say what the edit changed or that the edit did not clearly change how well the section meets the bar. You may keep the same score.";

type SectionInput = { key: string; title: string; kind: string; status: string };

export function buildPauGradeModelUserPrompt(input: {
  sections: SectionInput[];
  drafts: Record<string, string | null | undefined>;
  sectionSentences?: Record<string, string[]>;
  thesis: string;
  storyAngle: string;
  basisText: string;
  sectionKeysToScore?: string[];
  priorSnapshot?: PauGradeSnapshot | null;
  noteRetrySectionKeys?: string[];
}): string {
  const scoreKeys = input.sectionKeysToScore?.length ? new Set(input.sectionKeysToScore) : null;
  const priorByKey = new Map(
    (input.priorSnapshot?.sections ?? []).map((row) => [row.sectionKey, row]),
  );
  const sectionBlocks = input.sections
    .filter((section) => section.status === "confirmed")
    .map((section) => {
      // #496, #510: list every saved sentence on its own numbered line (from Skeleton sentence records when
      // available so unpunctuated sentences are never merged by joining and re-splitting).
      const listed = input.sectionSentences?.[section.key]
        ?.map((x) => x.replace(/\s+/g, " ").trim())
        .filter(Boolean);
      const full = studentDraftText(input.drafts, section.key);
      const sentences = listed?.length
        ? listed
        : splitSentences(full.replace(/\s+/g, " ").trim()).map((x) => x.trim()).filter(Boolean);
      const text = (sentences.length > 0
        ? `${sentences.length} sentence${sentences.length === 1 ? "" : "s"} saved in this section:\n${sentences.map((x, i) => `${i + 1}. ${x}`).join("\n")}`
        : full
      ).slice(0, 4000);
      const scoreThis = !scoreKeys || scoreKeys.has(section.key);
      const header = scoreThis
        ? `[${section.key}] ${section.title} (SCORE THIS SECTION)`
        : `[${section.key}] ${section.title} (context only — do not score)`;
      if (!scoreThis) {
        return `${header}\n${text}`;
      }
      const prior = priorByKey.get(section.key);
      const priorStoredText = input.priorSnapshot?.sectionTexts?.[section.key];
      let priorLines = "";
      if (scoreKeys) {
        if (prior) {
          priorLines = `Previous score: ${prior.scorePercent}\nPrevious note: ${prior.note.replace(/\s+/g, " ").trim()}`;
        } else {
          priorLines = "Previous score: (none)\nPrevious note: (none)";
        }
        if (priorStoredText !== undefined && priorStoredText.trim()) {
          priorLines += `\nPrevious text: ${priorStoredText.replace(/\s+/g, " ").trim().slice(0, 800)}`;
        } else if (scoreKeys.has(section.key)) {
          priorLines += `\n${PAU_GRADE_PREVIOUS_TEXT_UNAVAILABLE}`;
        }
      }
      const body = scoreKeys && priorLines ? `${priorLines}\nCurrent text: ${text}` : text;
      return `${header}\n${body}`;
    })
    .join("\n\n");

  const scoreList =
    scoreKeys && scoreKeys.size
      ? `\nReturn section rows only for these keys: ${[...scoreKeys].join(", ")}.\n`
      : "";

  const retryBanner =
    input.noteRetrySectionKeys?.length
      ? `\n${PAU_GRADE_NOTE_RETRY_USER_PREFIX} Section keys: ${input.noteRetrySectionKeys.join(", ")}.\n`
      : "";

  return `${input.basisText}${scoreList}${retryBanner}\nThesis: ${input.thesis.slice(0, 300)}\nStory: ${input.storyAngle.slice(0, 300)}\n\nSections:\n${sectionBlocks.slice(0, 12000)}`;
}

export function pauGradeModelSystemPrompt(sectionKeysToScore?: string[]): string {
  if (sectionKeysToScore?.length) {
    return PAU_GRADE_MODEL_SYSTEM + PAU_GRADE_INCREMENTAL_SYSTEM_SUFFIX;
  }
  return PAU_GRADE_MODEL_SYSTEM;
}