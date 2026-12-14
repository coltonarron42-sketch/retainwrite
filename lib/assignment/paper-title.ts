import { assertCoachingOnly } from "@/lib/ai/guard";
import { clipWords } from "@/lib/copy/clip";
import { derivedPaperTitle } from "@/lib/copy/topic-phrase";
import type { AssignmentRequirements, FieldSource } from "@/lib/assignment/schema";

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
  return stored || fromSheet || derivedPaperTitle(topic) || "New paper";
}

const PLACEHOLDER_TITLE =
  /^(?:untitled paper|new paper|tbd|your(?: own)? title|a creative title|an? (?:appropriate|original|relevant|descriptive|engaging) title|title of your choice|something catchy|paper title|essay title|insert title(?: here)?)$/i;

function cleanCandidateTitle(raw: string | null | undefined): string {
  const trimmed = (raw ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[“"'\u2018\u2019]+|[”"'\u2018\u2019]+$/g, "")
    .replace(/[\s.;:]+$/, "")
    .trim();
  if (trimmed.length < 2 || trimmed.length > 140) return "";
  if (PLACEHOLDER_TITLE.test(trimmed)) return "";
  return trimmed;
}

/**
 * Extract an explicit required title stated on the assignment sheet, verbatim.
 * Handles quoted directives (Title your paper "...") and labeled lines (Required title: ...).
 */
export function extractRequiredTitle(sheetText: string | null | undefined): string | null {
  const text = (sheetText ?? "").replace(/\r\n/g, "\n");
  if (!text.trim()) return null;

  const quoted = text.match(
    /\b(?:title\s+(?:your|this|the)\s+(?:paper|essay|report|assignment)|use\s+the\s+(?:exact\s+)?title|(?:paper|essay|report)\s+(?:must|should)\s+be\s+titled|(?:must|should)\s+be\s+titled)\s*[:\-–]?\s*[“"']([^”"'\n]{2,140})[”"']/i,
  );
  if (quoted?.[1]) {
    const clean = cleanCandidateTitle(quoted[1]);
    if (clean) return clean;
  }

  const labeled = text.match(
    /^[ \t]*(?:required\s+title|exact\s+title|assigned\s+title|paper\s+title|essay\s+title)\s*[:\-–]\s*(.+?)\s*$/im,
  );
  if (labeled?.[1]) {
    const clean = cleanCandidateTitle(labeled[1]);
    if (clean) return clean;
  }

  return null;
}

/**
 * Propose a provisional paper title:
 * 1. Explicit required title from the assignment sheet (verbatim).
 * 2. Model-suggested provisional title if coaching-safe and clean.
 * 3. Derived title from assignment sheet options / topic / prompt.
 * Returns null if none is available (never "Untitled paper").
 */
export function proposeProvisionalTitle(input: {
  sheetText?: string | null;
  requirements?: Pick<AssignmentRequirements, "topic" | "promptQuestion" | "course" | "paperType"> | null;
  modelTitle?: string | null;
}): string | null {
  const required = extractRequiredTitle(input.sheetText);
  if (required) return required;

  const modelCandidate = cleanCandidateTitle(input.modelTitle);
  if (modelCandidate && modelCandidate.length <= 110 && assertCoachingOnly(modelCandidate).ok) {
    return modelCandidate;
  }

  const topicOrPrompt =
    input.requirements?.topic?.value?.trim() ||
    input.requirements?.promptQuestion?.value?.trim() ||
    "";
  const fromSheet = paperTitleFromAssignmentSheet(input.sheetText ?? "", topicOrPrompt);
  const derived = cleanCandidateTitle(fromSheet || derivedPaperTitle(topicOrPrompt));
  if (!derived) return null;
  return derived.length > 90 ? clipWords(derived, 90) : derived;
}