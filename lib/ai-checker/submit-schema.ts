import { z } from "zod";
import {
  AI_CHECKER_MAX_CHARS,
  AI_CHECKER_MAX_WORDS,
  AI_CHECKER_MIN_WORDS,
  validateAiCheckerDraft,
  validateAiCheckerRubric,
} from "@/lib/ai-checker/limits";
import { wordCount } from "@/lib/utils";

export const aiCheckerSubmitBodySchema = z.object({
  draftText: z.string().max(AI_CHECKER_MAX_CHARS),
  rubricText: z.string().max(AI_CHECKER_MAX_CHARS),
});

export function validateAiCheckerSubmitBody(body: { draftText: string; rubricText: string }):
  | { ok: true; draftText: string; rubricText: string }
  | { ok: false; error: string } {
  const parsed = aiCheckerSubmitBodySchema.safeParse(body);
  if (!parsed.success) {
    return { ok: false, error: "Request is too large. Shorten the draft or rubric and try again." };
  }
  const rubric = validateAiCheckerRubric(parsed.data.rubricText);
  if (!rubric.ok) {
    return { ok: false, error: "Add your assignment rubric or grading criteria (paste or upload)." };
  }
  const draft = validateAiCheckerDraft(parsed.data.draftText);
  if (!draft.ok) {
    if (draft.issue === "too_short") {
      return { ok: false, error: `Paste at least ${AI_CHECKER_MIN_WORDS} words.` };
    }
    if (draft.issue === "too_long_words") {
      return {
        ok: false,
        error: `Paste up to ${AI_CHECKER_MAX_WORDS.toLocaleString()} words (about 8 pages). For a longer paper, check one section at a time.`,
      };
    }
    return { ok: false, error: `Keep the draft under ${AI_CHECKER_MAX_CHARS.toLocaleString()} characters.` };
  }
  if (wordCount(parsed.data.draftText) < AI_CHECKER_MIN_WORDS) {
    return { ok: false, error: `Paste at least ${AI_CHECKER_MIN_WORDS} words.` };
  }
  return { ok: true, draftText: parsed.data.draftText, rubricText: parsed.data.rubricText.trim() };
}