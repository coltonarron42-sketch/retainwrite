import { splitSentences } from "@/lib/text/sentences";
import type { SharedPaperDocument } from "@/lib/papers/shared-document";

type SectionLike = {
  sentences?: { text?: string | null; order?: number }[] | null;
  prose?: string | null;
};

/**
 * #496: every sentence the student has in a Skeleton section, in order, whichever way it got there
 * (typed in chat, or added or edited with the Skeleton's "+ Add sentence"). The grade, the flag and
 * chat context, and the welcome back all read the section through this one reader.
 * The sentence list is the section; prose is only used when a section has no sentence list.
 */
export function sectionStudentSentences(sec: SectionLike | null | undefined): string[] {
  if (!sec) return [];
  const listed = (sec.sentences ?? [])
    .slice()
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    .map((s) => (s.text ?? "").replace(/\s+/g, " ").trim())
    .filter(Boolean);
  if (listed.length) return listed;
  return splitSentences((sec.prose ?? "").replace(/\s+/g, " ").trim())
    .map((s) => s.trim())
    .filter(Boolean);
}

/** The section's student writing as one text, every sentence included. */
export function sectionStudentText(sec: SectionLike | null | undefined): string {
  return sectionStudentSentences(sec).join(" ");
}

/** Every section's student sentences, keyed by section id. */
export function documentStudentSentences(doc: SharedPaperDocument | null | undefined): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const s of doc?.sections ?? []) out[s.id] = sectionStudentSentences(s);
  return out;
}
