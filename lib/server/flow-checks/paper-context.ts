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
  const thesis = parsed.sections.find((s) => s.kind === "intro")?.ideas?.find((idea) => idea.trim()) ?? "";
  const sentences = flattenPaperSentences({ sections, drafts });
  return { sections, sectionKinds, drafts, thesis, sentences };
}