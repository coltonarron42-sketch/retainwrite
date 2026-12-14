// Pure state model for the v3 Floating Skeleton control and workspace panel.
import { sectionSentenceList } from "@/lib/flow-checks/fix";
import type { DraftSentenceRecord } from "@/lib/papers/sentence-records";
import type { DocumentActor, SharedPaperDocument } from "@/lib/papers/shared-document";
import type { LiveSkeleton } from "@/lib/skeleton/live";
import type { PaperSection } from "@/lib/skeleton/sections";

export type SkeletonControlState = "neutral" | "new" | "calm";

type SkeletonWorkspaceNote = {
  id: string;
  text: string;
  tone: "idea" | "direction";
};

type SkeletonWorkspaceSentence = {
  id: string;
  text: string;
  order: number;
};

export type SkeletonWorkspaceSection = {
  id: string;
  title: string;
  role: string;
  status: string;
  prose: string;
  sentences: SkeletonWorkspaceSentence[];
  notes: SkeletonWorkspaceNote[];
};

export type SkeletonSyncStatus = {
  label: "All changes saved" | "Saving…" | "Not saved";
  tone: "calm" | "working" | "error";
};

export const EMPTY_SKELETON_HINT = "Your sections will appear here once Pau reads your assignment.";

const seenByPaper = new Map<string, string>();
const SEEN_KEY_PREFIX = "rw:skeleton-seen:";

function hasSessionStore(): boolean {
  return typeof globalThis !== "undefined" && typeof globalThis.sessionStorage !== "undefined";
}

export function readLastSeenSignature(paperId: string): string {
  const mem = seenByPaper.get(paperId);
  if (mem !== undefined) return mem;
  if (!hasSessionStore()) return "";
  try {
    const raw = globalThis.sessionStorage.getItem(`${SEEN_KEY_PREFIX}${paperId}`) ?? "";
    if (raw) seenByPaper.set(paperId, raw);
    return raw;
  } catch {
    return "";
  }
}

export function writeLastSeenSignature(paperId: string, signature: string): void {
  seenByPaper.set(paperId, signature);
  if (!hasSessionStore()) return;
  try {
    if (signature) {
      globalThis.sessionStorage.setItem(`${SEEN_KEY_PREFIX}${paperId}`, signature);
    } else {
      globalThis.sessionStorage.removeItem(`${SEEN_KEY_PREFIX}${paperId}`);
    }
  } catch {
    // Private mode or storage quota; memory map still tracks the session.
  }
}

export function resetFloatingSkeletonSeenForTests(): void {
  seenByPaper.clear();
}

export function deriveSkeletonOutlineExists(input: {
  sharedDoc?: SharedPaperDocument | null;
  live?: LiveSkeleton | null;
  fallbackSections?: readonly PaperSection[] | null;
}): boolean {
  if ((input.sharedDoc?.sections.length ?? 0) > 0) return true;
  if ((input.live?.rows?.length ?? 0) > 0) return true;
  if ((input.fallbackSections?.length ?? 0) > 0) return true;
  return false;
}

export function skeletonContentSignature(
  doc: SharedPaperDocument | null | undefined,
  fallbackSections?: readonly SkeletonWorkspaceSection[],
): string {
  if (doc && (doc.sections.length > 0 || doc.version > 0)) {
    const ordered = doc.sections.slice().sort((a, b) => a.order - b.order);
    const parts = ordered.map((sec) => {
      const visibleNotes = sec.notes
        .filter((n) => !n.addressed && n.text.trim().length > 0)
        .map((n) => `${n.id}:${n.tone ?? ""}:${n.text.trim()}`)
        .join("|");
      const sentenceSig = sec.sentences
        .slice()
        .sort((a, b) => a.order - b.order)
        .map((s) => `${s.id}:${s.text}`)
        .join("|");
      return `${sec.id}#${sec.title}#${sec.status}#${visibleNotes}#${sentenceSig}#${sec.prose}`;
    });
    return `v${doc.version}:${doc.title ?? ""}:${parts.join("||")}`;
  }
  if (!fallbackSections?.length) return "";
  return fallbackSections
    .map(
      (sec) =>
        `${sec.id}#${sec.title}#${sec.status}#${sec.notes.map((n) => n.text).join("|")}#${sec.sentences.map((s) => s.text).join("|")}#${sec.prose}`,
    )
    .join("||");
}

export function resolveControlVisualState(input: {
  hasOutline: boolean;
  isOpen: boolean;
  currentSignature: string;
  lastSeenSignature: string;
  lastUpdatedBy: DocumentActor | null;
}): SkeletonControlState {
  if (!input.hasOutline) return "neutral";
  if (input.isOpen) return "calm";
  if (
    input.currentSignature !== input.lastSeenSignature &&
    (input.lastUpdatedBy === "pau" || input.lastSeenSignature === "")
  ) {
    return "new";
  }
  return "calm";
}

export function buildWorkspaceSections(input: {
  sharedDoc?: SharedPaperDocument | null;
  fallbackSections?: readonly PaperSection[];
  drafts?: Record<string, string>;
  sentenceRecords?: Record<string, DraftSentenceRecord[]>;
  pastDrafting?: boolean;
}): SkeletonWorkspaceSection[] {
  const { sharedDoc, fallbackSections = [], drafts = {}, sentenceRecords = {}, pastDrafting = false } = input;

  if (sharedDoc && (sharedDoc.sections.length > 0 || sharedDoc.version > 0)) {
    return sharedDoc.sections
      .slice()
      .sort((a, b) => a.order - b.order)
      .map((sec) => {
        const sentences: SkeletonWorkspaceSentence[] = sec.sentences.length
          ? sec.sentences
              .slice()
              .sort((a, b) => a.order - b.order)
              .map((s, pos) => ({ id: s.id, text: s.text, order: pos }))
          : sec.prose.trim()
            ? sectionSentenceList(sec.prose).map((text, pos) => ({
                id: `${sec.id}_s_${pos}`,
                text,
                order: pos,
              }))
            : [];
        const notes: SkeletonWorkspaceNote[] = pastDrafting
          ? []
          : sec.notes
              .filter((n) => !n.addressed && n.text.trim().length > 0)
              .map((n) => ({
                id: n.id,
                text: n.text.trim(),
                tone: n.tone ?? (sec.status === "confirmed" ? "direction" : "idea"),
              }));
        return {
          id: sec.id,
          title: sec.title,
          role: sec.role,
          status: sec.status,
          prose: sec.prose,
          sentences,
          notes,
        };
      });
  }

  return fallbackSections.map((row) => {
    const secId = row.sectionKey ?? row.id;
    const prose = (drafts[secId] ?? "").trim();
    const recs = sentenceRecords[secId];
    const sentences: SkeletonWorkspaceSentence[] = recs?.length
      ? recs
          .slice()
          .sort((a, b) => a.order - b.order)
          .map((r, pos) => ({ id: r.id, text: r.text, order: pos }))
      : prose
        ? sectionSentenceList(prose).map((text, pos) => ({
            id: `${secId}_s_${pos}`,
            text,
            order: pos,
          }))
        : [];
    const rawNotes = row.notes?.length ? row.notes : (row.preview ?? []);
    const notes: SkeletonWorkspaceNote[] = pastDrafting
      ? []
      : rawNotes
          .filter((t) => t.trim().length > 0)
          .map((text, pos) => ({
            id: `${secId}_n_${pos}`,
            text: text.trim(),
            tone: row.completed ? "direction" : "idea",
          }));
    return {
      id: secId,
      title: row.title,
      role: row.group,
      status: row.completed ? "confirmed" : "open",
      prose,
      sentences,
      notes,
    };
  });
}

export function resolveSkeletonSyncStatus(input: {
  saving: boolean;
  saveError: string | null;
  pendingCount: number;
}): SkeletonSyncStatus {
  if (input.saveError) return { label: "Not saved", tone: "error" };
  if (input.saving || input.pendingCount > 0) return { label: "Saving…", tone: "working" };
  return { label: "All changes saved", tone: "calm" };
}
