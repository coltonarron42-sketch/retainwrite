import { defaultDraftSectionKey, type DraftSectionRow } from "@/lib/drafting/write-order";
import { paperDraftsFromRows } from "@/lib/papers/draft-box";
import { draftSectionsFromSession } from "@/lib/papers/draft-sections";

export function draftRedirectForClaim(sections: DraftSectionRow[], drafts: Record<string, string>): string {
  const key = defaultDraftSectionKey({ sections, drafts });
  return key
    ? `/app/papers/{paperId}/draft?section=${encodeURIComponent(key)}`
    : `/app/papers/{paperId}/draft`;
}

type ClaimAutosaveRow = { field_key: string; draft_text: string | null };

/** Build the in-app draft URL for an already-claimed checker paper. */
export function claimRedirectFromAutosaves(paperId: string, rows: ClaimAutosaveRow[]): string {
  const drafts = paperDraftsFromRows(rows);
  const loopRaw = rows.find((row) => row.field_key === "loop_session")?.draft_text ?? null;
  let session: unknown = null;
  if (loopRaw) {
    try {
      session = JSON.parse(loopRaw);
    } catch {
      session = null;
    }
  }
  const sections = draftSectionsFromSession(session);
  if (!sections.length) return `/app/papers/${paperId}/draft`;
  return draftRedirectForClaim(sections, drafts).replace("{paperId}", paperId);
}