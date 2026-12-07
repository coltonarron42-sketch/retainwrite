import type { DraftSectionRow } from "@/lib/drafting/write-order";
import { portalSections } from "@/lib/papers/load";

/** Confirmed locked sections for Continue / Start drafting links. */
export function draftSectionsFromSession(session: unknown): DraftSectionRow[] {
  const { sections } = portalSections(session);
  return sections
    .filter((s) => s.status === "confirmed")
    .map((s) => ({
      key: s.key,
      title: (s.skeletonTitle || s.title).replace(/\s+/g, " ").trim(),
      kind: s.kind,
      status: s.status,
      ideas: s.ideas,
      lockedNotes: s.lockedNotes,
    }));
}