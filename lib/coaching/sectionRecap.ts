// One skippable recap after a section locks, before the next teach.
// Generic concept only. Never the student's sentences.

export const RECAP_ASK = "Want to go deeper on the concept, or ready for the next section?";

const NEXT = /\b(?:ready|skip|next|move on|let'?s go|keep going|no thanks)\b/i;
const DEEPER = /\b(?:deeper|go deeper|more on the concept|tell me more)\b/i;

export function sectionRecapLines(input: {
  concept: string | null | undefined;
  parts: string[];
}): string[] {
  const concept = (input.concept ?? "").replace(/\s+/g, " ").trim() || "This concept";
  const parts = input.parts.map((part) => part.replace(/\s+/g, " ").trim()).filter(Boolean).slice(0, 3);
  const fromCourse = parts.length > 0;
  const line1 = fromCourse
    ? `${concept} covers ${parts.join(", ")}.`
    : `${concept} is general background, not from the course materials on this paper.`;
  const line2 = "It is what this part of the paper has to make clear.";
  return [line1, line2, RECAP_ASK];
}

export function recapDeeperLines(concept: string | null | undefined): string[] {
  const name = (concept ?? "").replace(/\s+/g, " ").trim() || "the concept";
  return [
    `A closer look at ${name}: name its parts, then use the one this section needs. That is general background.`,
    RECAP_ASK,
  ];
}

export function recapChoice(text: string): "deeper" | "next" {
  const t = text.replace(/\s+/g, " ").trim();
  if (DEEPER.test(t) && !NEXT.test(t)) return "deeper";
  return "next";
}
