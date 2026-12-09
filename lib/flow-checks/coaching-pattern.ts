// SOP: coaching only, never generate submission text

import type { FlowFlagType } from "@/lib/flow-checks/types";
import type { LocatedSentence } from "@/lib/flow-checks/types";

/** Owner lead-in for concept-style flags (not transition). */
export const COACHING_CONCEPT_LEAD_IN = "Consider how we could write it like this:";

/** Where the subject sits vs where support or the bridge sits, per flag type. */
export const COACHING_STRUCTURE_NOTES: Record<FlowFlagType, string> = {
  transition: "The subject names what you are leaving behind; the bridge to the next section sits in the rest of the line.",
  thesis_support: "Your main claim stays the subject; the detail that proves it is the support in the same sentence.",
  repeated_idea: "Put the fresh angle in the subject; fold or replace the repeated idea in the support.",
  choppy_order: "Lead with what came before in the subject; use the next phrase to connect this line forward.",
  logic_fit: "State the setup in the subject; let the turn word carry the contrast in the support.",
  intro_conclusion: "Match what the intro promises with what the conclusion delivers.",
  citation_count: "The count is about the whole draft; each new citation supports a specific claim in a sentence.",
  citation_claim: "Your claim stays in your words; the citation shows which source backs it.",
};

/** Complete coaching sentences on a neutral topic (not the student's paper). */
export const OFF_TOPIC_COACHING_EXAMPLES: Record<FlowFlagType, string> = {
  transition:
    "After the first part of the argument is in place, the next section can take up the question we still need to answer.",
  thesis_support:
    "Because the river flooded the lower trail, hikers could see why the ranger closed that loop for the season.",
  repeated_idea:
    "Instead of repeating the lunch menu, she added how the chef sources herbs from the hillside garden.",
  choppy_order: "The gears slipped on the uphill climb, which is why the rider shifted before the crest.",
  logic_fit: "First the choir held the low note, however the soprano lifted the phrase at the chorus.",
  intro_conclusion:
    "The intro promised tighter campus hours, and the conclusion shows how those hours helped students finish projects.",
  citation_count: "The assignment asks for five sources, and three in-text citations are on the page so far.",
  citation_claim: "A detail about the river level belongs in your sentence, and the park report would carry the citation.",
};

export function hintHasBlankPlaceholder(text: string): boolean {
  return /\b___\b|\[your\b|\[\s*\]/i.test(text) || /\.{3}\s*$/.test(text.trim());
}

const ADVICE_LINE_LEAD =
  /^(?:always|never|make sure|be sure|try|don't|do not|you should|you must|you need to|you have to)\b/i;

/** Sentence-initial imperative / coaching verb (declarative examples start with a subject). */
const IMPERATIVE_VERB_LEAD =
  /^(?:introduce|open|state|explain|show|describe|discuss|argue|hook|close|summarize|summarise|develop|tell|give|write|start|begin|end|present|outline|support|address|examine|explore|analyze|analyse|define|establish|preview|connect|tie|pull|make|say|set|lay|wrap|compare|contrast|name|use|keep|add|include|focus|build|restate|clarify|highlight|illustrate|demonstrate|prove|defend|challenge|acknowledge|concede|refute|link|frame|ground|mention|note|offer|provide|identify|consider|reflect|remind|cover|trace|follow|lead|finish|conclude|bring|draw|avoid|cite|ensure|remember|review|check)\b/i;

/** Imperative coaching lines are not pasteable example sentences (#254 / #265). */
export function hintIsImperativeInstruction(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return true;
  if (ADVICE_LINE_LEAD.test(trimmed)) return true;
  if (/^(imagine|think about|consider|try|describe|picture|visualize)\b/i.test(trimmed)) return true;
  if (/\b(imagine describing|think about how|consider writing|try writing|describe how|make sure|be sure|you should)\b/i.test(trimmed)) return true;
  if (IMPERATIVE_VERB_LEAD.test(trimmed)) return true;
  return false;
}

/** True when the hint is not a complete enough example sentence. */
export function hintSentenceInvalid(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || hintHasBlankPlaceholder(trimmed)) return true;
  if (hintIsImperativeInstruction(trimmed)) return true;
  const words = trimmed.split(/\s+/).filter(Boolean);
  if (words.length < 6) return true;
  if (!/[.!?]$/.test(trimmed)) return true;
  return false;
}

function significantTokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 3);
}

/** Overlap with thesis or student sentences → treat as on-topic (non-copyable in UI). */
export function exampleOverlapsStudentTopic(
  example: string,
  thesis: string,
  sentences: LocatedSentence[],
): boolean {
  const hay = new Set([
    ...significantTokens(thesis),
    ...sentences.flatMap((row) => significantTokens(row.text)),
  ]);
  if (!hay.size) return false;
  const ex = significantTokens(example);
  const hits = ex.filter((token) => hay.has(token)).length;
  return hits >= 2;
}

/** Declarative, subject-led coaching examples suitable for the Pau grade pool. */
export function isCuratedCoachingPoolSentence(text: string): boolean {
  const trimmed = text.trim();
  if (hintSentenceInvalid(trimmed)) return false;
  return /^(?:this|that|these|those|the|a|an|it|they|each|every|its|because|after|instead|first|when|while|although|if|since|as|one|two|three|she|he|we|they|my|our|their|his|her)\b/i.test(
    trimmed,
  );
}

export const CURATED_OFF_TOPIC_COACHING_POOL = Object.values(OFF_TOPIC_COACHING_EXAMPLES);

export function sanitizeCoachingExample(type: FlowFlagType, raw: string | null | undefined): string {
  const trimmed = raw?.trim() ?? "";
  if (type === "citation_count" || type === "citation_claim") {
    return trimmed;
  }
  if (!hintSentenceInvalid(trimmed)) return trimmed;
  return OFF_TOPIC_COACHING_EXAMPLES[type];
}

export function coachingStructureNote(type: FlowFlagType): string {
  return COACHING_STRUCTURE_NOTES[type];
}