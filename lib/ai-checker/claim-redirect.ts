import type { DraftSectionRow } from "@/lib/papers/student-paper";

export function draftRedirectForClaim(_sections: DraftSectionRow[], _drafts: Record<string, string>): string {
  return `/app/papers/{paperId}/chat?mode=coach`;
}

type ClaimAutosaveRow = { field_key: string; draft_text: string | null };

/** Build the in-app paper URL for an already-claimed checker paper. */
export function claimRedirectFromAutosaves(paperId: string, _rows: ClaimAutosaveRow[]): string {
  return `/app/papers/${paperId}/chat?mode=coach`;
}