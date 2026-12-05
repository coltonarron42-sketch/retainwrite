// One skippable recap after a section locks, before the next teach.
// The concept and its parts come from the section's own lesson, never the student's sentences.

import { defaultTeachCard, conceptTeachCard, type TeachCard } from "@/lib/coaching/teach";

export const RECAP_ASK = "Want to go deeper on the concept, or ready for the next section?";

const NEXT = /^(?:ready|skip|next|move on|let'?s go|keep going|no thanks|i'?m ready|ready for the next section)[.!? ]*$/i;
const DEEPER = /\b(?:deeper|go deeper|more on the concept)\b/i;
const FILLER = "It is what this part of the paper has to make clear.";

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
} {
  const concept = clean(input.concept ?? "") || "This concept";
  const ref = input.rubricRef || "lesson_concept";
  const known = conceptTeachCard({ decision: { pick: concept, answer: "" } }, ref);
  if (known) return { card: known, general: false };
  return { card: defaultTeachCard(concept, ref), general: true };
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
  const concept = clean(teach.concept) || "This concept";
  const parts = partsOf(teach);
  const tag = teach.general ? " (general background)" : "";
  const line1 = `${concept} covers ${parts.join(", ")}${tag}.`;
  const why = clean(teach.why ?? "");
  const job = clean(teach.job);
  const line2 = why || job || `The professor is testing whether you can show what ${concept} means in this section.`;
  return [line1, line2 === FILLER ? `The professor is testing whether you can show what ${concept} means in this section.` : line2, RECAP_ASK];
}

/** Definition, one line per part, then one question. Not a quiz. */
export function recapDeeperLines(teach: SectionTeach): string[] {
  const concept = clean(teach.concept) || "This concept";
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
