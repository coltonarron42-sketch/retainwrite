// SOP: coaching only, never generate submission text

import { labeledExample } from "@/lib/drafting/example-language";
import { sectionKindOf } from "@/lib/drafting/section-kind";

export type OrientationTone = "full" | "short";

const LESS_SUMMARY = /\b(less summary|shorter|skip the recap|get to the point|just the question)\b/i;
const STYLE_TWEAK = /\b(more example|different style|less formal|simpler)\b/i;

export function orientationToneFromMessage(message: string | null | undefined): OrientationTone {
  if (!message?.trim()) return "full";
  if (LESS_SUMMARY.test(message) || STYLE_TWEAK.test(message)) return "short";
  return "full";
}

export function bodySectionOrientation(input: {
  sectionTitle: string;
  sectionIndex: number;
  totalSections: number;
  priorSectionTitle?: string | null;
  lockedIdea: string;
  priorSnippet?: string | null;
  tone?: OrientationTone;
  suggestionCore?: string | null;
}): string[] {
  const where = `We're in ${input.sectionTitle}, section ${input.sectionIndex + 1} of ${input.totalSections}.`;
  const prior = input.priorSnippet?.trim()
    ? `In ${input.priorSectionTitle ?? "the last section"}, you wrote: ${input.priorSnippet.trim()}`
    : input.priorSectionTitle
      ? `You just finished ${input.priorSectionTitle}.`
      : null;
  const idea = input.suggestionCore?.trim() || input.lockedIdea.trim();
  const teach = idea
    ? `Your locked idea here is about ${idea}. Teach: one claim in this section, then a line that shows it.`
    : `Teach: one claim in this section, then a line that shows it.`;
  const opener = idea
    ? `You could open the next sentence by naming the piece you care about, then tying it to ${idea.split(/\s+/).slice(0, 6).join(" ")}.`
    : "You could open by naming what this section will show, then why it matters.";
  const example = labeledExample("body");
  const invite = "Write the next sentence in your own words.";
  if (input.tone === "short") {
    return [where, teach, opener, invite].filter(Boolean);
  }
  return [where, ...(prior ? [prior] : []), teach, opener, `Example (${example.label}): ${example.example}`, invite];
}

export function orientationForKind(
  kind: string,
  input: Omit<Parameters<typeof bodySectionOrientation>[0], "sectionTitle"> & { sectionTitle: string },
): string[] {
  const k = sectionKindOf(kind);
  if (k === "body" || k === "counter") return bodySectionOrientation(input);
  if (k === "intro") {
    return [
      `We're opening ${input.sectionTitle}.`,
      "Teach: a short scene or fact that sets up your main point.",
      "Write your first intro sentence in your own words.",
    ];
  }
  if (k === "conclusion") {
    return [
      `Last section: ${input.sectionTitle}.`,
      "Teach: look back at what you showed, then land why it matters.",
      "Write your closing sentence in your own words.",
    ];
  }
  return bodySectionOrientation(input);
}