// SOP: coaching only, never generate submission text.
// One drafting paragraph per locked Stage 2 section, in the student's own words and casing.

import { confirmedNotes } from "@/lib/coaching/locked-notes";
import { paragraphMinimum, type FrameworkParagraph, type ParagraphKind } from "@/lib/drafting/framework";

export type LockedSection = {
  key: string;
  title: string;
  kind: string;
  ideas?: string[] | null;
  lockedNotes?: string[] | null;
  status?: string | null;
};

function kindOf(kind: string): ParagraphKind {
  if (kind === "intro" || kind === "conclusion" || kind === "counter") return kind;
  if (kind === "counterargument") return "counter";
  return "body";
}

/**
 * Draft only sections the student locked. Titles stay exactly as typed
 * (no title case). Notes are their ideas, never a generated sentence.
 * Unfinished and skipped sections are left out.
 */
export function planFromLockedSections(sections: LockedSection[]): FrameworkParagraph[] {
  const locked = sections.filter((section) => (section.status ?? "confirmed") === "confirmed" && section.key.trim());
  const bodyCount = locked.filter((section) => kindOf(section.kind) === "body" || kindOf(section.kind) === "counter").length;
  return locked.map((section, index) => {
    const kind = kindOf(section.kind);
    const title = section.title.replace(/\s+/g, " ").trim();
    return {
      key: section.key,
      sectionKey: section.key,
      title: title || section.key,
      kind,
      sortOrder: index,
      notes: (section.lockedNotes ?? []).map((idea) => idea.trim()).filter(Boolean).length
        ? (section.lockedNotes ?? []).map((idea) => idea.trim()).filter(Boolean)
        : confirmedNotes(section.ideas),
      minWords: paragraphMinimum(kind, Math.max(1, bodyCount)),
    };
  });
}
