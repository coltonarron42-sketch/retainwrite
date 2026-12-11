// SOP: coaching only, never generate submission text
// Pure data model for the Living Skeleton UI.

import { FLOW_CHECKS_PROGRESS_KEY } from "@/lib/flow-checks/types";
import { sectionSentenceList } from "@/lib/flow-checks/fix";
import { reconcileSentenceStoreWithPlainText } from "@/lib/papers/section-sentence-save";
import {
  isSentenceStorageFieldKey,
  parseSectionSentenceStore,
  stripSentenceIdeaLinks,
  type DraftSentenceRecord,
} from "@/lib/papers/sentence-records";
import { savedSectionText } from "@/lib/papers/student-paper";
import type { PaperSection } from "@/lib/skeleton/sections";

export const LABEL_VIEW_IDEAS = "View ideas";
export const LABEL_EDIT = "Edit";
export const LABEL_NO_IDEAS = "No ideas";
export const SAVED_WORDS_CUE = "Saved as your words. Tighten only if you want to.";

export type SectionProgressState = "empty" | "ideas_only" | "partial" | "drafted";

export type SkeletonIdeaItem = {
  id: string;
  text: string;
};

export type LivingSentenceItem = {
  id: string;
  text: string;
  pos: number;
  sourceIdeaIds: string[];
  linkedIdeas: SkeletonIdeaItem[];
};

export type LivingSectionModel = {
  section: PaperSection;
  sectionKey: string;
  pos: number;
  total: number;
  progress: SectionProgressState;
  draftedShare: number;
  canExpand: boolean;
  ideas: SkeletonIdeaItem[];
  sentences: LivingSentenceItem[];
  remainingIdeas: SkeletonIdeaItem[];
  prose: string;
};

/** Always plural: View ideas, regardless of whether zero, one, or many ideas are linked. */
export function viewIdeasLabel(linkedCount?: number): string {
  void linkedCount;
  return LABEL_VIEW_IDEAS;
}

/** Compare view content for a selected sentence. Zero linked ideas shows exact "No ideas". */
export function compareIdeasDisplay(linkedIdeas: readonly SkeletonIdeaItem[]): {
  hasIdeas: boolean;
  emptyLabel: string | null;
  ideas: SkeletonIdeaItem[];
} {
  if (!linkedIdeas.length) {
    return { hasIdeas: false, emptyLabel: LABEL_NO_IDEAS, ideas: [] };
  }
  return { hasIdeas: true, emptyLabel: null, ideas: [...linkedIdeas] };
}

/** Build stable canonical idea items for a section without mutating or deleting notes. */
export function ideasForSection(
  sectionKey: string,
  notes: readonly string[] | null | undefined,
): SkeletonIdeaItem[] {
  if (!Array.isArray(notes) || !notes.length) return [];
  const clean: SkeletonIdeaItem[] = [];
  let slot = 0;
  for (const raw of notes) {
    const text = String(raw ?? "").replace(/\s+/g, " ").trim();
    if (!text) continue;
    clean.push({ id: `${sectionKey}:${slot}`, text });
    slot += 1;
  }
  return clean;
}

/** Resolve zero, one, or many source idea ids against the paper's idea map. */
export function resolveSentenceLinkedIdeas(
  sourceIdeaIds: readonly string[],
  ideaMap: ReadonlyMap<string, SkeletonIdeaItem>,
): SkeletonIdeaItem[] {
  if (!sourceIdeaIds.length) return [];
  const seen = new Set<string>();
  const out: SkeletonIdeaItem[] = [];
  for (const id of sourceIdeaIds) {
    if (!id || seen.has(id)) continue;
    const item = ideaMap.get(id);
    if (!item) continue;
    seen.add(id);
    out.push(item);
  }
  return out;
}

function legacySentencesFromText(sectionKey: string, prose: string): LivingSentenceItem[] {
  const parts = sectionSentenceList(prose);
  return parts.map((text, pos) => ({
    id: `legacy:${sectionKey}:${pos}`,
    text,
    pos,
    sourceIdeaIds: [],
    linkedIdeas: [],
  }));
}

function hasOwnKey(obj: Record<string, unknown> | null | undefined, key: string): boolean {
  return Boolean(obj && Object.prototype.hasOwnProperty.call(obj, key));
}

function anyDraftTextPresent(
  drafts: Record<string, string> | null | undefined,
  sentenceRecords: Record<string, DraftSentenceRecord[]> | null | undefined,
): boolean {
  if (drafts) {
    for (const val of Object.values(drafts)) {
      if (savedSectionText(val).length > 0) return true;
    }
  }
  if (sentenceRecords) {
    for (const list of Object.values(sentenceRecords)) {
      if (Array.isArray(list) && list.some((row) => row.text.trim().length > 0)) return true;
    }
  }
  return false;
}

const POST_DRAFTING_SCREENS = new Set(["flow_checks", "formatting", "export", "pau_grade"]);

/**
 * True when the paper has moved past active drafting (Flow checks, formatting,
 * export, Pau's grade, or a ready paper with saved draft prose).
 */
export function isPaperPastDrafting(input: {
  paperStage?: number | null;
  resumeScreen?: string | null;
  flowProgressRaw?: string | null;
  drafts?: Record<string, string> | null;
  sentenceRecords?: Record<string, DraftSentenceRecord[]> | null;
}): boolean {
  const screen = (input.resumeScreen ?? "").trim();
  if (POST_DRAFTING_SCREENS.has(screen)) return true;
  if (Boolean(input.flowProgressRaw?.trim())) return true;
  if (typeof input.paperStage === "number" && input.paperStage >= 6) return true;
  if (screen === "ready" && anyDraftTextPresent(input.drafts, input.sentenceRecords)) return true;
  return false;
}

/** Extract the raw flow_checks progress JSON string from an autosave payload. */
export function flowProgressRawFromAutosavePayload(payload: {
  drafts?: { fieldKey?: string | null; field_key?: string | null; text?: string | null; draft_text?: string | null }[] | null;
} | null | undefined): string | null {
  for (const row of payload?.drafts ?? []) {
    const fieldKey = String(row.fieldKey ?? row.field_key ?? "");
    if (fieldKey === FLOW_CHECKS_PROGRESS_KEY) {
      const raw = String(row.text ?? row.draft_text ?? "").trim();
      return raw || null;
    }
  }
  return null;
}

/**
 * Derive Living Skeleton section models from PaperSection rows, plain-text drafts,
 * and durable sentence records. Ideas remain intact after use; legacy plain-text
 * drafts without sentence rows render with empty idea links ("No ideas").
 */
export function buildLivingSections(input: {
  sections: PaperSection[];
  drafts?: Record<string, string>;
  sentenceRecords?: Record<string, DraftSentenceRecord[]>;
  pastDrafting?: boolean;
}): LivingSectionModel[] {
  const { sections, drafts, sentenceRecords, pastDrafting = false } = input;
  const legacyDirectMode = drafts == null && sentenceRecords == null;

  const ideasBySection = new Map<string, SkeletonIdeaItem[]>();
  const globalIdeaMap = new Map<string, SkeletonIdeaItem>();
  for (const section of sections) {
    const key = section.sectionKey ?? section.id;
    const items = ideasForSection(key, section.notes);
    ideasBySection.set(key, items);
    for (const item of items) {
      if (!globalIdeaMap.has(item.id)) globalIdeaMap.set(item.id, item);
    }
  }

  const total = sections.length;
  return sections.map((section, pos) => {
    const sectionKey = section.sectionKey ?? section.id;
    const ideas = ideasBySection.get(sectionKey) ?? [];
    const draftKey = hasOwnKey(drafts, sectionKey)
      ? sectionKey
      : section.id !== sectionKey && hasOwnKey(drafts, section.id)
        ? section.id
        : null;
    const explicitDraft = draftKey ? drafts![draftKey] : null;
    const storedRecords =
      sentenceRecords?.[sectionKey]?.length
        ? sentenceRecords[sectionKey]!
        : section.id !== sectionKey && sentenceRecords?.[section.id]?.length
          ? sentenceRecords[section.id]!
          : null;

    let sentences: LivingSentenceItem[] = [];
    if (typeof explicitDraft === "string") {
      const cleanProse = savedSectionText(explicitDraft);
      if (cleanProse) {
        if (storedRecords && storedRecords.length > 0) {
          const reconciled = reconcileSentenceStoreWithPlainText(
            { v: 1, sentences: storedRecords },
            cleanProse,
          );
          sentences = reconciled.sentences.map((rec, slot) => ({
            id: rec.id,
            text: rec.text,
            pos: slot,
            sourceIdeaIds: [...rec.sourceIdeaIds],
            linkedIdeas: resolveSentenceLinkedIdeas(rec.sourceIdeaIds, globalIdeaMap),
          }));
        } else {
          sentences = legacySentencesFromText(sectionKey, cleanProse);
        }
      }
    } else if (storedRecords && storedRecords.length > 0) {
      const ordered = storedRecords.slice().sort((a, b) => a.order - b.order);
      sentences = ordered.map((rec, slot) => ({
        id: rec.id,
        text: rec.text,
        pos: slot,
        sourceIdeaIds: [...rec.sourceIdeaIds],
        linkedIdeas: resolveSentenceLinkedIdeas(rec.sourceIdeaIds, globalIdeaMap),
      }));
    } else if ((legacyDirectMode || pastDrafting) && section.completed) {
      const fallbackText = savedSectionText(
        (section.notes?.length ? section.notes : section.preview).join(" "),
      );
      if (fallbackText) {
        sentences = legacySentencesFromText(sectionKey, fallbackText);
      }
    }

    const usedIdeaIds = new Set<string>();
    for (const sentence of sentences) {
      for (const ideaId of sentence.sourceIdeaIds) {
        usedIdeaIds.add(ideaId);
      }
    }

    let remainingIdeas: SkeletonIdeaItem[];
    if (sentences.length === 0) {
      remainingIdeas = ideas;
    } else if (pastDrafting) {
      remainingIdeas = [];
    } else if (usedIdeaIds.size > 0) {
      remainingIdeas = ideas.filter((item) => !usedIdeaIds.has(item.id));
    } else if (sentences.length >= ideas.length) {
      remainingIdeas = [];
    } else {
      remainingIdeas = ideas.slice(sentences.length);
    }

    let progress: SectionProgressState;
    let draftedShare = 0;
    if (sentences.length > 0) {
      if (remainingIdeas.length > 0) {
        progress = "partial";
        const denom = Math.max(ideas.length, sentences.length + remainingIdeas.length, 1);
        draftedShare = Math.max(0.25, Math.min(0.85, sentences.length / denom));
      } else {
        progress = "drafted";
        draftedShare = 1;
      }
    } else if (ideas.length > 0) {
      progress = "ideas_only";
      draftedShare = 0;
    } else {
      progress = "empty";
      draftedShare = 0;
    }

    const prose = sentences.map((item) => item.text).join(" ").trim();
    return {
      section,
      sectionKey,
      pos,
      total,
      progress,
      draftedShare,
      canExpand: progress !== "empty",
      ideas,
      sentences,
      remainingIdeas,
      prose,
    };
  });
}

/** Update cached sentence records locally right after a hand edit/add save. */
export function updatedSentenceRecordsForProse(
  prior: readonly DraftSentenceRecord[] | undefined,
  nextProse: string,
): DraftSentenceRecord[] {
  const base = prior?.length ? { v: 1 as const, sentences: [...prior] } : { v: 1 as const, sentences: [] };
  return reconcileSentenceStoreWithPlainText(base, nextProse).sentences;
}

/**
 * Extract sentence-to-idea links from GET /api/papers/[paperId]/autosave payload.
 * Uses server-loaded sentenceRecords for trusted links; any raw draft:{sectionKey}:sentences
 * sibling records always have their links stripped to [].
 */
export function sentenceRecordsFromAutosavePayload(payload: {
  sentenceRecords?: Record<string, DraftSentenceRecord[]> | null;
  drafts?:
    | {
        fieldKey?: string | null;
        field_key?: string | null;
        text?: string | null;
        draft_text?: string | null;
        updatedAt?: string | null;
        updated_at?: string | null;
      }[]
    | null;
} | null | undefined): Record<string, DraftSentenceRecord[]> {
  const out: Record<string, DraftSentenceRecord[]> = {};
  if (payload?.sentenceRecords) {
    for (const [key, list] of Object.entries(payload.sentenceRecords)) {
      if (!key || !Array.isArray(list) || !list.length) continue;
      out[key] = list
        .slice()
        .sort((a, b) => a.order - b.order)
        .map((rec) => ({
          id: rec.id,
          text: rec.text,
          order: rec.order,
          sourceIdeaIds: [...rec.sourceIdeaIds],
        }));
    }
  }
  for (const row of payload?.drafts ?? []) {
    const fieldKey = String(row.fieldKey ?? row.field_key ?? "");
    if (!isSentenceStorageFieldKey(fieldKey)) continue;
    const secKey = fieldKey.slice("draft:".length, -":sentences".length);
    if (!secKey) continue;
    const parsed = parseSectionSentenceStore(row.text ?? row.draft_text ?? null);
    if (!parsed?.sentences.length) continue;
    const stripped = stripSentenceIdeaLinks(parsed.sentences);
    const trusted = out[secKey];
    if (!trusted?.length) {
      out[secKey] = stripped;
      continue;
    }
    const linksById = new Map<string, string[]>();
    for (const rec of trusted) {
      linksById.set(rec.id, [...rec.sourceIdeaIds]);
    }
    out[secKey] = stripped.map((rec) => ({
      ...rec,
      sourceIdeaIds: linksById.get(rec.id) ?? [],
    }));
  }
  return out;
}
