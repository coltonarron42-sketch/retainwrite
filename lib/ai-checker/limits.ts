import { wordCount } from "@/lib/utils";

export const AI_CHECKER_MIN_WORDS = 120;
export const AI_CHECKER_MAX_WORDS = 4_000;
export const AI_CHECKER_MAX_CHARS = 30_000;
export const AI_CHECKER_MAX_RUBRIC_CHARS = 20_000;

export const AI_CHECKER_SNAPSHOT_MAX_SECTIONS = 40;
export const AI_CHECKER_SNAPSHOT_MAX_CRITERIA = 40;

export type AiCheckerLimitIssue = "too_short" | "too_long_words" | "too_many_chars" | "empty_rubric" | "rubric_too_long";

export function aiCheckerLimitMessage(issue: AiCheckerLimitIssue): string {
  switch (issue) {
    case "too_short":
      return `Paste at least ${AI_CHECKER_MIN_WORDS} words.`;
    case "too_long_words":
      return `Paste up to ${AI_CHECKER_MAX_WORDS.toLocaleString()} words (about 8 pages). For a longer paper, check one section at a time.`;
    case "too_many_chars":
      return `Keep the draft under ${AI_CHECKER_MAX_CHARS.toLocaleString()} characters.`;
    case "empty_rubric":
      return "Add your assignment rubric or grading criteria (paste or upload).";
    case "rubric_too_long":
      return `Keep the rubric under ${AI_CHECKER_MAX_RUBRIC_CHARS.toLocaleString()} characters.`;
    default:
      return "Check your draft and rubric, then try again.";
  }
}

export function validateAiCheckerDraft(text: string): { ok: true } | { ok: false; issue: AiCheckerLimitIssue } {
  const trimmed = text.trim();
  if (!trimmed) return { ok: false, issue: "too_short" };
  if (text.length > AI_CHECKER_MAX_CHARS) return { ok: false, issue: "too_many_chars" };
  const words = wordCount(trimmed);
  if (words < AI_CHECKER_MIN_WORDS) return { ok: false, issue: "too_short" };
  if (words > AI_CHECKER_MAX_WORDS) return { ok: false, issue: "too_long_words" };
  return { ok: true };
}

export function validateAiCheckerRubric(text: string): { ok: true } | { ok: false; issue: AiCheckerLimitIssue } {
  if (!text.trim()) return { ok: false, issue: "empty_rubric" };
  if (text.length > AI_CHECKER_MAX_RUBRIC_CHARS) return { ok: false, issue: "rubric_too_long" };
  return { ok: true };
}