// One skippable recap after a section locks, before the next teach.
// The concept and its parts come from the section's own lesson, never the student's sentences.

import { conceptTeachCard, type TeachCard } from "@/lib/coaching/teach";

export const RECAP_ASK = "Want to go deeper on the concept, or ready for the next section?";

const NEXT = /^(?:ready|skip|next|move on|let'?s go|keep going|no thanks|i'?m ready|ready for the next section)[.!? ]*$/i;
const DEEPER = /\b(?:deeper|go deeper|more on the concept)\b/i;
const FILLER = "It is what this part of the paper has to make clear.";
const PLACEHOLDER = /\bassigned concept\b/i;
const GENERIC_PARTS = new Set([
  "a clear definition in your words",
  "a few visible qualities",
  "a moment where it shows up",
  "a definition",
  "the parts people usually name",
  "a moment it shows up",
]);

/** A stand-in from the lesson extractor. It is not a concept the student was taught. */
export function isPlaceholderConcept(concept: string | null | undefined): boolean {
  const text = clean(concept ?? "").toLowerCase();
  return !text || text === "this concept" || text === "the concept" || PLACEHOLDER.test(text);
}

export type SectionTeach = {
  concept: string;
  job: string;
  parts: string[];
  definition: string;
  why: string | null;
  general: boolean;
};

function clean(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** The lesson Pau can teach for this section. Student sentences are not an input. */
export function teachForSection(input: { concept: string | null | undefined; rubricRef?: string | null }): {
  card: TeachCard;
  general: boolean;
} | null {
  const concept = clean(input.concept ?? "");
  if (isPlaceholderConcept(concept)) return null;
  const ref = input.rubricRef || "lesson_concept";
  const known = conceptTeachCard({ decision: { pick: concept, answer: "" } }, ref);
  if (!known || isPlaceholderConcept(known.concept)) return null;
  const parts = known.qualities.map(clean).filter(Boolean);
  if (!parts.length || parts.every((part) => GENERIC_PARTS.has(part.toLowerCase()))) return null;
  return { card: known, general: false };
}

/**
 * The recap for one section. Parts come from that section's taught concept.
 * A placeholder or the generic rubric headings produce no recap.
 */
export function recapTeachFor(input: {
  concept: string | null | undefined;
  title: string;
  job: string;
  assignment?: string | null;
  rubricRef?: string | null;
}): SectionTeach | null {
  const taught = teachForSection({ concept: input.concept, rubricRef: input.rubricRef });
  if (!taught) return null;
  const parts = taught.card.qualities.map(clean).filter(Boolean).slice(0, 3);
  const why = assignmentWhy(input.assignment, input.title, taught.card.concept);
  const blob = [taught.card.concept, taught.card.definition, why ?? "", ...parts].join(" ");
  if (PLACEHOLDER.test(blob)) return null;
  return {
    concept: taught.card.concept,
    job: clean(input.job),
    parts,
    definition: taught.card.definition,
    why,
    general: false,
  };
}

/** A sentence from the assignment that actually talks about this section or its concept. */
export function assignmentWhy(assignment: string | null | undefined, title: string, concept: string): string | null {
  const text = clean(assignment ?? "");
  if (!text) return null;
  const keys = [title, concept]
    .join(" ")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length > 4);
  if (!keys.length) return null;
  const sentences = text.split(/(?<=[.!?])\s+/);
  const hit = sentences.find((sentence) => keys.some((key) => sentence.toLowerCase().includes(key)));
  return hit ? clean(hit) : null;
}

function partsOf(teach: SectionTeach): string[] {
  const given = teach.parts.map(clean).filter(Boolean).slice(0, 3);
  if (given.length) return given;
  return ["a definition", "the parts people usually name", "a moment it shows up"];
}

export function sectionRecapLines(teach: SectionTeach): string[] {
  const concept = clean(teach.concept);
  if (isPlaceholderConcept(concept) || PLACEHOLDER.test([concept, ...teach.parts, teach.definition, teach.why ?? ""].join(" "))) return [];
  const parts = partsOf(teach);
  if (parts.every((part) => GENERIC_PARTS.has(part.toLowerCase()))) return [];
  const tag = teach.general ? " (general background)" : "";
  const line1 = `${concept} covers ${parts.join(", ")}${tag}.`;
  const why = clean(teach.why ?? "");
  const job = clean(teach.job);
  const line2 = why || job || `The professor is testing whether you can show what ${concept} means in this section.`;
  return [line1, line2 === FILLER ? `The professor is testing whether you can show what ${concept} means in this section.` : line2, RECAP_ASK];
}

/** Definition, one line per part, then one question. Not a quiz. */
export function recapDeeperLines(teach: SectionTeach): string[] {
  const concept = clean(teach.concept);
  if (isPlaceholderConcept(concept)) return [];
  const definition = clean(teach.definition) || `${concept} is the idea this section has to make visible.`;
  const parts = partsOf(teach).map((part) => `${part}: one piece of how ${concept} works.`);
  return [definition, ...parts, `Which part of ${concept} fits what this section has to do?`];
}

export function recapChoice(text: string): "deeper" | "next" | "teach" {
  const t = clean(text);
  if (!t) return "teach";
  if (NEXT.test(t)) return "next";
  if (DEEPER.test(t)) return "deeper";
  return "teach";
}
