import { flattenPaperSentences } from "@/lib/flow-checks/paper-sentences";
import type { LocatedSentence } from "@/lib/flow-checks/types";
import { portalSections } from "@/lib/papers/load";
import { paperDraftsFromRows } from "@/lib/papers/draft-box";
import {
  draftsRecordFromSharedDocument,
  overlayFresherLegacyDrafts,
  parseSharedDocument,
  SHARED_DOCUMENT_FIELD_KEY,
} from "@/lib/papers/shared-document";
import { sectionStudentSentences } from "@/lib/papers/section-student-sentences";

/** Located sentences straight from the Skeleton's sentence lists, one entry per saved sentence. */
export function locateSkeletonSentences(
  sections: { key: string; title: string; kind: string; status: string }[],
  lists: Record<string, string[]>,
): LocatedSentence[] {
  const out: LocatedSentence[] = [];
  let globalIndex = 0;
  for (const section of sections) {
    (lists[section.key] ?? []).forEach((text, sentenceIndex) => {
      out.push({
        globalIndex,
        sectionKey: section.key,
        sectionTitle: section.title,
        sectionKind: section.kind,
        sentenceIndex,
        text,
      });
      globalIndex += 1;
    });
  }
  return out;
}

export type FlowPaperContext = {
  sections: {
    key: string;
    title: string;
    kind: string;
    status: string;
    ideas: string[];
  }[];
  sectionKinds: Record<string, string>;
  drafts: Record<string, string>;
  thesis: string;
  sentences: LocatedSentence[];
};

export function flowPaperContextFromSaves(
  session: unknown,
  saves: { field_key: string; draft_text: string | null; updated_at?: string | null }[],
): FlowPaperContext {
  const parsed = portalSections(session);
  const sections = parsed.sections
    .filter((s) => s.status === "confirmed")
    .map((s) => ({
      key: s.key,
      title: (s.skeletonTitle || s.title).replace(/\s+/g, " ").trim(),
      kind: s.kind,
      status: s.status,
      ideas: s.ideas,
    }));
  const sectionKinds = Object.fromEntries(sections.map((s) => [s.key, s.kind]));
  const legacyDrafts = paperDraftsFromRows(saves);
  const sharedRow = saves.filter((row) => row.field_key === SHARED_DOCUMENT_FIELD_KEY)[0];
  const parsedShared = parseSharedDocument(sharedRow?.draft_text ?? null);
  const effectiveShared = parsedShared
    ? overlayFresherLegacyDrafts(
        parsedShared,
        saves.map((row) => ({ fieldKey: row.field_key, text: row.draft_text ?? "", updatedAt: row.updated_at })),
      )
    : null;
  const drafts = effectiveShared
    ? { ...legacyDrafts, ...draftsRecordFromSharedDocument(effectiveShared) }
    : legacyDrafts;
  // #500: continuous-chat papers keep their writing in the living Skeleton and have no loop session, so the
  // section list from the loop session was empty and Flow Check read no sentences at all (and called the paper
  // flow-clean). When the Skeleton has the student's writing, its sections are the paper, as for Pau's Grade.
  const skeletonHasText = Boolean(effectiveShared?.sections.some((sec) => sectionStudentSentences(sec).length));
  const flowSections = skeletonHasText
    ? [...effectiveShared!.sections]
        .sort((a, b) => a.order - b.order)
        .map((sec) => ({
          key: sec.id,
          title: sec.title,
          kind: sec.role || "body",
          status: "confirmed",
          ideas: sec.notes.filter((n) => !n.addressed).map((n) => n.text),
        }))
    : sections;
  const flowKinds = skeletonHasText ? Object.fromEntries(flowSections.map((s) => [s.key, s.kind])) : sectionKinds;
  const flowDrafts = skeletonHasText
    ? Object.fromEntries(effectiveShared!.sections.map((sec) => [sec.id, sectionStudentSentences(sec).join(" ")]))
    : drafts;
  // #500 (walk 273): the Skeleton's own sentence list is the unit. Joining it and splitting the text again merged a
  // sentence saved without end punctuation into the next one, so later sentence ids pointed at the wrong lines.
  const skeletonLists = skeletonHasText
    ? Object.fromEntries(effectiveShared!.sections.map((sec) => [sec.id, sectionStudentSentences(sec)]))
    : null;
  const introSkeleton = skeletonHasText
    ? [...effectiveShared!.sections].sort((a, b) => a.order - b.order).find((sec) => sec.role === "intro")
    : null;
  const thesis =
    parsed.sections.find((s) => s.kind === "intro")?.ideas?.find((idea) => idea.trim()) ??
    (introSkeleton ? (sectionStudentSentences(introSkeleton)[0] ?? "") : "");
  const sentences = skeletonLists
    ? locateSkeletonSentences(flowSections, skeletonLists)
    : flattenPaperSentences({ sections: flowSections, drafts: flowDrafts });
  return { sections: flowSections, sectionKinds: flowKinds, drafts: flowDrafts, thesis, sentences };
}