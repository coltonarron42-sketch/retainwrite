// SOP: coaching only. Labeled examples of how a sentence can work. Never the student's sentence, never inserted.

import type { ParagraphKind } from "@/lib/drafting/framework";

export type LabeledExample = { label: string; example: string };

const EXAMPLES: Record<ParagraphKind, LabeledExample> = {
  intro: {
    label: "Example of how an opening can move",
    example: "A labeled example, not your sentence: name the question, then the point you are heading toward.",
  },
  body: {
    label: "Example of a transition into proof",
    example: "A labeled example, not your sentence: “That shows up when …” then the detail you choose.",
  },
  counter: {
    label: "Example of a transition to the other side",
    example: "A labeled example, not your sentence: “A fair objection is that …” then your own reply.",
  },
  conclusion: {
    label: "Example of how a wrap-up can sound",
    example: "A labeled example, not your sentence: what you covered, what you figured out, and why it matters now.",
  },
};

export function labeledExample(kind: ParagraphKind): LabeledExample {
  return EXAMPLES[kind] ?? EXAMPLES.body;
}

/** They asked for a model of the job or a transition, not for Pau to write the paper. */
export function wantsLabeledExample(text: string): boolean {
  return /\b(example of|show me (?:a |an )?(?:transition|example)|how (?:would|does|can) (?:a |that |this )?(?:sentence|transition|opening|wrap-up)|what does (?:a |that |this )?(?:transition|sentence) (?:look|sound) like)\b/i.test(text);
}

/** A request to write their submission. Still declined. An example request is not this. */
export function wantsPaperWritten(text: string): boolean {
  if (wantsLabeledExample(text)) return false;
  return /\bwrite (?:it|this|that|my|the) (?:for me|sentence|paragraph|paper|intro|conclusion)\b|\bjust write\b/i.test(text);
}
