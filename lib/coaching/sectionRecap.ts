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

/** The lesson saved on the section after Pau taught it. Reloaded with the session. */
export type StoredLesson = {
  concept?: string | null;
  parts?: string[] | null;
  definition?: string | null;
};

function conceptInPhrase(concept: string): string {
  return clean(concept).replace(/\.+$/, "").replace(/^(A|An|The)\b/, (word) => word.toLowerCase());
}

/** The generic idk teach ("A claim" / program, change, result) is not this section's lesson. */
export function isGenericUnsureLesson(taught: StoredLesson | null | undefined): boolean {
  const concept = clean(taught?.concept ?? "").toLowerCase();
  if (concept === "a claim" || concept === "claim") return true;
  const parts = (taught?.parts ?? []).map((part) => clean(part).toLowerCase());
  return ["a program", "a change", "a result"].every((part) => parts.includes(part));
}

function realParts(parts: string[] | null | undefined): string[] | null {
  const given = (parts ?? []).map(clean).filter(Boolean).slice(0, 3);
  if (!given.length || given.every((part) => GENERIC_PARTS.has(part.toLowerCase()))) return null;
  return given;
}

/** Parts of a real teach card: more than one, and none of them is the concept repeated. */
function distinctParts(concept: string, parts: string[]): boolean {
  const conceptKey = clean(concept).replace(/\.+$/, "").toLowerCase();
  const keys = parts.map((part) => part.replace(/\.+$/, "").toLowerCase());
  if (keys.length < 2 || new Set(keys).size !== keys.length) return false;
  return keys.every((key) => key !== conceptKey);
}

function lessonFromCard(
  card: TeachCard,
  job: string,
  title: string,
  assignment: string | null | undefined,
): SectionTeach | null {
  if (isPlaceholderConcept(card.concept)) return null;
  const parts = realParts(card.qualities);
  if (!parts || !distinctParts(card.concept, parts)) return null;
  const why = assignmentWhy(assignment, title, card.concept);
  const blob = [card.concept, card.definition, why ?? "", ...parts].join(" ");
  if (PLACEHOLDER.test(blob)) return null;
  return { concept: card.concept, job: clean(job), parts, definition: card.definition, why, general: false };
}

/** A stored concept counts only when it is a real teach card. The job prompt is not one. */
function lessonFromKnownConcept(
  concept: string | null | undefined,
  ref: string,
  job: string,
  title: string,
  assignment: string | null | undefined,
): SectionTeach | null {
  const name = clean(concept ?? "");
  if (!name || isPlaceholderConcept(name)) return null;
  const card = conceptTeachCard({ decision: { pick: name, answer: "" } }, ref);
  return card ? lessonFromCard(card, job, title, assignment) : null;
}

/**
 * The recap for one section. Only a real teach card with real parts.
 * A job prompt, a placeholder, or the generic unsure lesson is skipped.
 */
export function recapTeachFor(input: {
  concept: string | null | undefined;
  title: string;
  job: string;
  assignment?: string | null;
  rubricRef?: string | null;
  /** Lesson already saved on this section in the loop session. */
  taught?: StoredLesson | null;
  /** Stage 1 pick, the same input conceptTeachCard uses when the section opens. */
  decision?: { pick?: string | null; answer?: string | null } | null;
}): SectionTeach | null {
  const ref = input.rubricRef || "lesson_concept";
  if (!isGenericUnsureLesson(input.taught)) {
    const fromStored = lessonFromKnownConcept(input.taught?.concept, ref, input.job, input.title, input.assignment);
    if (fromStored) return fromStored;
  }
  const pick = clean(input.decision?.pick ?? "");
  if (pick) {
    const fromDecision = conceptTeachCard({ decision: { pick, answer: input.decision?.answer ?? "" } }, ref);
    if (fromDecision) {
      const built = lessonFromCard(fromDecision, input.job, input.title, input.assignment);
      if (built) return built;
    }
  }
  const taught = teachForSection({ concept: input.concept, rubricRef: ref });
  return taught ? lessonFromCard(taught.card, input.job, input.title, input.assignment) : null;
}

/** Where a lock goes when the recap is shown, skipped, or finished. */
export function lockAdvance(input: {
  hasRecap: boolean;
  target: "section" | "outline";
  active: number;
  nextIndex: number;
}): { activeIndex: number; announceNext: boolean; goToPapers: boolean } {
  if (input.hasRecap) return { activeIndex: input.active, announceNext: false, goToPapers: false };
  if (input.target === "section") return { activeIndex: input.nextIndex, announceNext: true, goToPapers: false };
  return { activeIndex: input.active, announceNext: false, goToPapers: true };
}

/** What the lock writes. A skipped recap saves the next section, or Ready on the last one. */
export function lockSave(
  step: { activeIndex: number; goToPapers: boolean },
  sectionKey: string,
): {
  activeIndex: number;
  resume: { stage: 2; sectionKey: string; screen: "ready" } | null;
  openPapers: boolean;
} {
  return {
    activeIndex: step.activeIndex,
    resume: step.goToPapers ? { stage: 2, sectionKey, screen: "ready" } : null,
    openPapers: step.goToPapers,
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

function sentenceCase(line: string): string {
  const text = clean(line);
  if (!text) return text;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** The concept card's definition, one sentence. Not the assignment prompt. */
function cardSentence(text: string): string {
  const body = clean(text);
  if (!body) return "";
  const match = body.match(/^.*?[.!](?:\s|$)/);
  return clean(match ? match[0] : body);
}

function partsOf(teach: SectionTeach): string[] {
  const given = teach.parts.map(clean).filter(Boolean).slice(0, 3);
  if (given.length) return given;
  return ["a definition", "the parts people usually name", "a moment it shows up"];
}

/** Live recap bubbles: canonical copy from sectionRecap, without the chip ask line. */
export function recapScreenLines(input: {
  recap?: "ask" | "deeper" | "done" | null;
  concept: string | null | undefined;
  title: string;
  job: string;
  assignment?: string | null;
  rubricRef?: string | null;
  taught?: StoredLesson | null;
  decision?: { pick?: string | null; answer?: string | null } | null;
}): string[] {
  if (input.recap !== "ask" && input.recap !== "deeper") return [];
  const teach = recapTeachFor(input);
  if (!teach) return [];
  const raw = input.recap === "deeper" ? recapDeeperLines(teach) : sectionRecapLines(teach);
  return raw.filter((line) => line !== RECAP_ASK);
}

export function sectionRecapLines(teach: SectionTeach): string[] {
  const concept = clean(teach.concept);
  if (isPlaceholderConcept(concept) || PLACEHOLDER.test([concept, ...teach.parts, teach.definition, teach.why ?? ""].join(" "))) return [];
  const parts = partsOf(teach);
  if (parts.every((part) => GENERIC_PARTS.has(part.toLowerCase()))) return [];
  const tag = teach.general ? " (general background)" : "";
  const phrase = conceptInPhrase(concept);
  const line1 = sentenceCase(`${phrase} covers ${parts.join(", ")}${tag}.`);
  const fallback = `The professor is testing whether you can show what ${phrase} means in this section.`;
  const line2 = cardSentence(teach.definition) || fallback;
  return [line1, line2 === FILLER ? fallback : line2, RECAP_ASK];
}

/** Definition, one line per part, then one question. Not a quiz. */
export function recapDeeperLines(teach: SectionTeach): string[] {
  const concept = clean(teach.concept);
  if (isPlaceholderConcept(concept)) return [];
  const definition = clean(teach.definition) || `${concept} is the idea this section has to make visible.`;
  const phrase = conceptInPhrase(concept);
  const parts = partsOf(teach).map((part) => `${part}: one piece of how ${phrase} works.`);
  return [definition, ...parts, `Which part of ${phrase} fits what this section has to do?`];
}

export function recapChoice(text: string): "deeper" | "next" | "teach" {
  const t = clean(text);
  if (!t) return "teach";
  if (NEXT.test(t)) return "next";
  if (DEEPER.test(t)) return "deeper";
  return "teach";
}
