import { derivedPaperTitle } from "@/lib/copy/topic-phrase";
import type { FieldSource } from "@/lib/assignment/schema";

/** Numbered choice lines on an assignment sheet (e.g. "1. Abraham Lincoln's Gettysburg Address (1863)"). */
export function numberedAssignmentOptions(sheetText: string): string[] {
  const text = (sheetText ?? "").replace(/\r\n/g, "\n");
  const lines = text.split(/\n/);
  const out: string[] = [];
  for (const line of lines) {
    const m = line.trim().match(/^(\d{1,2})[.)]\s+(.+)$/);
    if (!m) continue;
    const body = m[2]!.replace(/\s+/g, " ").trim().replace(/[.;]+$/, "");
    if (body.length >= 8 && body.length <= 160 && !looksLikeNumberedRequirement(body)) out.push(body);
  }
  if (out.length) return out;
  const inline = [
    ...text.replace(/\s+/g, " ").matchAll(/\b(\d{1,2})[.)]\s+([^]+?)(?=\s+\d{1,2}[.)]\s+|$)/g),
  ];
  for (const m of inline) {
    const body = m[2]!.replace(/\s+/g, " ").trim().replace(/[.;]+$/, "");
    if (body.length >= 8 && body.length <= 160 && !looksLikeNumberedRequirement(body)) out.push(body);
  }
  return out;
}

function looksLikeNumberedRequirement(text: string): boolean {
  return /^(?:essay|paper|length|word|page|pages|minimum|maximum|must|should|do not|don't)\b/i.test(text);
}

/** Numbered lines that are topic choices, not length rules or reading lists. */
export function sheetHasNumberedTopicChoices(sheetText: string): boolean {
  const text = (sheetText ?? "").replace(/\s+/g, " ");
  if (!/\b(?:one of the following|choose|pick|select)\b/i.test(text)) return false;
  return numberedAssignmentOptions(sheetText).length > 0;
}

/** When the sheet offers exactly one numbered/bulleted choice under a pick-one prompt (QA n=133 C). */
export function soleNumberedTopicChoice(sheetText: string): string | null {
  const text = (sheetText ?? "").replace(/\s+/g, " ");
  if (!/\b(?:one of the following|choose|pick|select)\b/i.test(text)) return null;
  const opts = numberedAssignmentOptions(sheetText);
  return opts.length === 1 ? opts[0]! : null;
}

function optionMatchesTopic(option: string, topic: string): boolean {
  const o = option.toLowerCase();
  const t = topic.replace(/\s+/g, " ").trim().toLowerCase();
  if (!t) return false;
  if (o.includes(t) || t.includes(o)) return true;
  const keys = o.split(/[^a-z0-9]+/).filter((w) => w.length > 4);
  const hits = keys.filter((w) => t.includes(w)).length;
  return hits >= 2;
}

/**
 * When the sheet is a multi-sentence prompt with numbered choices, the paper title
 * should be the chosen option — never the whole prompt.
 */
export function paperTitleFromAssignmentSheet(
  sheetText: string,
  topicOrPrompt: string | null | undefined,
): string {
  const topic = (topicOrPrompt ?? "").replace(/\s+/g, " ").trim();
  const options = numberedAssignmentOptions(sheetText);
  const choicePrompt = sheetHasNumberedTopicChoices(sheetText);
  if (choicePrompt && options.length === 1) return derivedPaperTitle(options[0]!);
  if (options.length > 1 && topic) {
    const pick = options.find((opt) => optionMatchesTopic(opt, topic));
    if (pick) return derivedPaperTitle(pick);
  }
  if (choicePrompt && topic.length > 100 && options.length === 1) return derivedPaperTitle(options[0]!);
  return derivedPaperTitle(topic);
}

export function exportPaperTitle(input: {
  storedTitle: string | null | undefined;
  assignmentSheet: string;
  topicValue?: string | null;
  promptValue?: string | null;
  topicSource?: FieldSource | null;
}): string {
  const stored = (input.storedTitle ?? "").replace(/\s+/g, " ").trim();
  if (input.topicSource === "student_edited" && stored) return stored;
  const topic = input.topicValue?.trim() || input.promptValue?.trim() || "";
  const fromSheet = paperTitleFromAssignmentSheet(input.assignmentSheet, topic || stored);
  if (fromSheet && topic.length > 80 && fromSheet.length < topic.length) return fromSheet;
  return stored || fromSheet || derivedPaperTitle(topic) || "Untitled paper";
}