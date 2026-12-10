import "server-only";

import type { AssignmentRequirements } from "@/lib/assignment/schema";
import { paperTitleFromAssignmentSheet } from "@/lib/assignment/paper-title";
import { defaultDraftSectionKey, type DraftSectionRow } from "@/lib/drafting/write-order";
import { splitAiCheckerDraft } from "@/lib/ai-checker/split-draft";
import { PAU_GRADE_HISTORY_KEY, type PauGradeHistory, type PauGradeSnapshot } from "@/lib/pau-grade/types";
import { snapshotWithSectionFingerprints } from "@/lib/pau-grade/section-texts";
import {
  encodeSectionSentenceStore,
  sectionSentencesKey,
  sentenceStoreFromLegacyPlainText,
} from "@/lib/papers/sentence-records";
import { sectionContentKey } from "@/lib/papers/draft-box";

export type AiCheckerClaimAutosaveRow = {
  field_key: string;
  draft_text: string;
  submitted: boolean;
};

export function loopSessionJsonFromSplit(sections: ReturnType<typeof splitAiCheckerDraft>["sections"]): string {
  return JSON.stringify({
    aiCheckerClaim: true,
    sections: sections.map((row) => ({
      key: row.key,
      title: row.title,
      kind: row.kind,
      status: row.status,
      ideas: [] as string[],
      mode: row.kind === "intro" ? "lesson" : "memory",
      chosenLead: null,
      teachAspect: null,
    })),
    extraction: { promptType: "mixed" },
    outlineDone: sections.map((row) => row.key),
  });
}

export function buildAiCheckerClaimAutosaves(input: {
  draftText: string;
  snapshot: PauGradeSnapshot;
}): { autosaves: AiCheckerClaimAutosaveRow[]; sections: DraftSectionRow[]; drafts: Record<string, string> } {
  const { sections, drafts } = splitAiCheckerDraft(input.draftText);
  const sectionRows: DraftSectionRow[] = sections.map((row) => ({
    key: row.key,
    title: row.title,
    kind: row.kind,
    status: row.status,
    ideas: [],
  }));
  const storedSnapshot = snapshotWithSectionFingerprints(input.snapshot, sectionRows, drafts);
  const history: PauGradeHistory = { v: 1, snapshots: [storedSnapshot] };
  const autosaves: AiCheckerClaimAutosaveRow[] = [
    {
      field_key: "loop_session",
      draft_text: loopSessionJsonFromSplit(sections),
      submitted: true,
    },
    {
      field_key: PAU_GRADE_HISTORY_KEY,
      draft_text: JSON.stringify(history),
      submitted: true,
    },
  ];
  for (const row of sections) {
    const text = drafts[row.key] ?? "";
    autosaves.push({
      field_key: sectionContentKey(row.key),
      draft_text: text,
      submitted: true,
    });
    autosaves.push({
      field_key: sectionSentencesKey(row.key),
      draft_text: encodeSectionSentenceStore(sentenceStoreFromLegacyPlainText(text)),
      submitted: true,
    });
  }
  return { autosaves, sections: sectionRows, drafts };
}

export function draftRedirectForClaim(sections: DraftSectionRow[], drafts: Record<string, string>): string {
  const key = defaultDraftSectionKey({ sections, drafts });
  return key
    ? `/app/papers/{paperId}/draft?section=${encodeURIComponent(key)}`
    : `/app/papers/{paperId}/draft`;
}

export function paperTitleForClaim(requirements: AssignmentRequirements, rubricText: string, draftText: string): string | null {
  const topic = requirements.topic.value || requirements.promptQuestion.value || "";
  return (
    paperTitleFromAssignmentSheet(rubricText.trim() || draftText.slice(0, 4000), topic) ||
    topic.trim() ||
    "Imported draft"
  );
}