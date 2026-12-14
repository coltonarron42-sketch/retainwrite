"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  buildSentenceUndoOps,
  type SharedDocumentSection,
  type SharedPaperDocument,
} from "@/lib/papers/shared-document";
import { applySharedDocumentOps, flushSharedDocument } from "@/lib/papers/use-shared-document";
import {
  EMPTY_SKELETON_HINT,
  type SkeletonSyncStatus,
  type SkeletonWorkspaceSection,
} from "@/lib/skeleton/floating-state";
import {
  buildDeleteSectionUndoOps,
  buildReorderIds,
  editNoteInSection,
  moveSectionByDelta,
} from "@/lib/skeleton/section-actions";
import { SkeletonTitleEditor } from "@/components/skeleton/skeleton-title-editor";
import { SkeletonSectionEditor } from "@/components/skeleton/skeleton-section-editor";

type Props = {
  mode: "desktop" | "phone";
  paperId: string;
  paperTitle?: string | null;
  sharedDoc?: SharedPaperDocument | null;
  sections: readonly SkeletonWorkspaceSection[];
  syncStatus: SkeletonSyncStatus;
  demoMode?: boolean;
  initialSectionId?: string | null;
  onClose: () => void;
  onStudentEdit?: (nextDoc: SharedPaperDocument) => void;
  returnFocus?: () => HTMLElement | null;
};

type UndoBanner =
  | {
      type: "section";
      label: string;
      deletedSection: SharedDocumentSection;
      priorPos: number;
    }
  | {
      type: "sentence";
      label: string;
      sectionId: string;
      priorSentences: string[];
    };

function makeNewSectionId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `sec_${crypto.randomUUID().slice(0, 10)}`;
  }
  return `sec_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function lockBackgroundSiblings(dialog: HTMLElement | null): () => void {
  if (!dialog || typeof document === "undefined") return () => {};
  const changed: HTMLElement[] = [];
  for (const el of Array.from(document.body.children)) {
    if (!(el instanceof HTMLElement) || el === dialog || el.contains(dialog)) continue;
    if (el.inert || /^(script|style|vercel-live-feedback)$/i.test(el.tagName)) continue;
    el.inert = true;
    el.setAttribute("data-skeleton-inert", "");
    changed.push(el);
  }
  return () => {
    for (const el of changed) {
      el.inert = false;
      el.removeAttribute("data-skeleton-inert");
    }
  };
}

function usePhoneSheetScrollLock(active: boolean) {
  useEffect(() => {
    if (!active || typeof document === "undefined") return;
    const y = globalThis.scrollY || 0;
    const body = document.body;
    const prev = {
      position: body.style.position,
      top: body.style.top,
      width: body.style.width,
      overflow: body.style.overflow,
    };
    body.style.position = "fixed";
    body.style.top = `-${y}px`;
    body.style.width = "100%";
    body.style.overflow = "hidden";
    return () => {
      body.style.position = prev.position;
      body.style.top = prev.top;
      body.style.width = prev.width;
      body.style.overflow = prev.overflow;
      globalThis.scrollTo?.({ top: y, left: 0, behavior: "instant" as ScrollBehavior });
    };
  }, [active]);
}

function DocumentMark() {
  return (
    <svg width="16" height="18" viewBox="0 0 16 18" fill="none" aria-hidden="true" className="shrink-0 text-ds-muted">
      <path
        d="M3 2.25h6.5L13 5.75v10a.75.75 0 0 1-.75.75H3.75A.75.75 0 0 1 3 15.75V2.25Z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path
        d="M9.5 2.25v3.5H13M5.5 9h5M5.5 12h3.5"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function positionOfSection(list: readonly { id: string }[], sectionId: string): number {
  for (let pos = 0; pos < list.length; pos += 1) {
    if (list[pos]!.id === sectionId) return pos;
  }
  return -1;
}

export function SkeletonWorkspacePanel({
  mode,
  paperId,
  paperTitle = null,
  sharedDoc = null,
  sections,
  syncStatus,
  demoMode = false,
  initialSectionId = null,
  onClose,
  onStudentEdit,
  returnFocus,
}: Props) {
  const isPhone = mode === "phone";
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  const returnFocusRef = useRef(returnFocus);
  const draggingSectionIdRef = useRef<string | null>(null);
  const [dragOverSectionId, setDragOverSectionId] = useState<string | null>(null);
  const [autoEditHeadingId, setAutoEditHeadingId] = useState<string | null>(null);
  const [undoBanner, setUndoBanner] = useState<UndoBanner | null>(null);

  useEffect(() => {
    onCloseRef.current = onClose;
    returnFocusRef.current = returnFocus;
  }, [onClose, returnFocus]);

  usePhoneSheetScrollLock(isPhone);

  useEffect(() => {
    if (!isPhone) return;
    const undoInert = lockBackgroundSiblings(panelRef.current);
    closeRef.current?.focus({ preventScroll: true });
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape") return;
      const activeTag = document.activeElement?.tagName ?? "";
      if (activeTag === "TEXTAREA" || activeTag === "INPUT") return;
      ev.preventDefault();
      onCloseRef.current();
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      undoInert();
      const target = returnFocusRef.current?.();
      globalThis.setTimeout(() => target?.focus({ preventScroll: true }), 0);
    };
  }, [isPhone]);

  useEffect(() => {
    if (!initialSectionId || !panelRef.current) return;
    const safeId = initialSectionId.replace(/"/g, '\\"');
    const el = panelRef.current.querySelector<HTMLElement>(`[data-skeleton-section="${safeId}"]`);
    el?.scrollIntoView?.({ block: "start", behavior: "smooth" });
  }, [initialSectionId, sections.length]);

  useEffect(() => {
    if (!undoBanner) return;
    const timer = globalThis.setTimeout(() => setUndoBanner(null), 10_000);
    return () => globalThis.clearTimeout(timer);
  }, [undoBanner]);

  const clearAutoEditHeading = useCallback(() => {
    setAutoEditHeadingId(null);
  }, []);

  function handleRenameSection(sectionId: string, nextTitle: string) {
    const nextDoc = applySharedDocumentOps(
      paperId,
      [{ type: "rename_section", sectionId, title: nextTitle }],
      { actor: "student", demoMode, immediate: true },
    );
    onStudentEdit?.(nextDoc);
  }

  function handleMoveSection(sectionId: string, delta: -1 | 1) {
    const nextIds = moveSectionByDelta(sections, sectionId, delta);
    if (!nextIds) return;
    const nextDoc = applySharedDocumentOps(
      paperId,
      [{ type: "reorder_sections", sectionIds: nextIds }],
      { actor: "student", demoMode, immediate: true },
    );
    onStudentEdit?.(nextDoc);
  }

  function handleAddSection(insertAt?: number) {
    const newId = makeNewSectionId();
    const nextDoc = applySharedDocumentOps(
      paperId,
      [
        {
          type: "add_section",
          id: newId,
          title: "New section",
          role: "custom",
          ...(insertAt !== undefined ? { insertAt } : {}),
        },
      ],
      { actor: "student", demoMode, immediate: true },
    );
    onStudentEdit?.(nextDoc);
    setAutoEditHeadingId(newId);
  }

  function handleAddSectionBelow(sectionId: string) {
    const pos = positionOfSection(sections, sectionId);
    handleAddSection(pos >= 0 ? pos + 1 : undefined);
  }

  function handleDeleteSection(sectionId: string) {
    const priorPos = positionOfSection(sections, sectionId);
    if (priorPos < 0) return;
    const viewSec = sections[priorPos]!;
    let rawSec: SharedDocumentSection | null = null;
    if (sharedDoc) {
      for (const candidate of sharedDoc.sections) {
        if (candidate.id === sectionId) {
          rawSec = candidate;
          break;
        }
      }
    }
    const now = new Date().toISOString();
    const snapshot: SharedDocumentSection = rawSec
      ? {
          ...rawSec,
          sentences: rawSec.sentences.map((s) => ({ ...s, sourceIdeaIds: [...s.sourceIdeaIds] })),
          notes: rawSec.notes.map((n) => ({ ...n })),
        }
      : {
          id: viewSec.id,
          title: viewSec.title,
          role: viewSec.role,
          order: priorPos,
          status: viewSec.status,
          prose: viewSec.prose,
          sentences: viewSec.sentences.map((s, slot) => ({
            id: s.id,
            text: s.text,
            order: slot,
            sourceIdeaIds: [],
            updatedAt: now,
            updatedBy: "student",
          })),
          notes: viewSec.notes.map((n) => ({
            id: n.id,
            text: n.text,
            addressed: false,
            tone: n.tone,
            updatedAt: now,
            updatedBy: "student",
          })),
          sectionVersion: 1,
          lastStudentEditAt: now,
          updatedAt: now,
          updatedBy: "student",
        };

    const nextDoc = applySharedDocumentOps(
      paperId,
      [{ type: "delete_section", sectionId }],
      { actor: "student", demoMode, immediate: true },
    );
    onStudentEdit?.(nextDoc);
    setUndoBanner({
      type: "section",
      label: `Removed "${snapshot.title}"`,
      deletedSection: snapshot,
      priorPos,
    });
  }

  function handleEditNote(sectionId: string, noteId: string, nextText: string) {
    let rawNotes: readonly { id: string; text: string; addressed?: boolean; tone?: "idea" | "direction" }[] = [];
    if (sharedDoc) {
      for (const sec of sharedDoc.sections) {
        if (sec.id === sectionId) {
          rawNotes = sec.notes;
          break;
        }
      }
    }
    if (rawNotes.length === 0) {
      const pos = positionOfSection(sections, sectionId);
      if (pos >= 0) {
        rawNotes = sections[pos]!.notes.map((n) => ({ id: n.id, text: n.text, addressed: false, tone: n.tone }));
      }
    }
    const nextNotes = editNoteInSection(rawNotes, noteId, nextText);
    const nextDoc = applySharedDocumentOps(
      paperId,
      [{ type: "set_section_notes", sectionId, notes: nextNotes }],
      { actor: "student", demoMode, immediate: true },
    );
    onStudentEdit?.(nextDoc);
  }

  function handleReplaceSentence(sectionId: string, sentencePos: number, nextValue: string) {
    if (nextValue.trim().length > 0) {
      const nextDoc = applySharedDocumentOps(
        paperId,
        [{ type: "replace_sentence", sectionId, sentencePos, text: nextValue }],
        { actor: "student", demoMode },
      );
      onStudentEdit?.(nextDoc);
    }
  }

  function handleFinishSentenceEdit(
    sectionId: string,
    sectionTitle: string,
    sentencePos: number,
    priorSentences: string[],
    priorText: string,
    currentValue: string,
  ) {
    if (currentValue.trim().length === 0) {
      const nextDoc = applySharedDocumentOps(
        paperId,
        [{ type: "delete_sentence", sectionId, sentencePos }],
        { actor: "student", demoMode, immediate: true },
      );
      onStudentEdit?.(nextDoc);
      setUndoBanner({
        type: "sentence",
        label: `Removed sentence ${sentencePos + 1} from ${sectionTitle}`,
        sectionId,
        priorSentences,
      });
      return;
    }
    void flushSharedDocument(paperId);
    const normPrior = priorText.replace(/\s+/g, " ").trim();
    const normNext = currentValue.replace(/\s+/g, " ").trim();
    if (normNext !== normPrior) {
      setUndoBanner({
        type: "sentence",
        label: `Edited sentence ${sentencePos + 1} in ${sectionTitle}`,
        sectionId,
        priorSentences,
      });
    }
  }

  function handleAddSentence(sectionId: string, insertAt: number, currentValue: string) {
    if (currentValue.trim().length > 0) {
      const target = sections.filter((s) => s.id === sectionId)[0];
      const priorSentences = target ? target.sentences.map((s) => s.text) : [];
      const nextDoc = applySharedDocumentOps(
        paperId,
        [{ type: "insert_sentence", sectionId, insertAt, text: currentValue }],
        { actor: "student", demoMode, immediate: true },
      );
      onStudentEdit?.(nextDoc);
      setUndoBanner({
        type: "sentence",
        label: `Added sentence ${insertAt + 1} to ${target?.title ?? sectionId}`,
        sectionId,
        priorSentences,
      });
    }
  }

  function handleDragStartSection(sectionId: string) {
    draggingSectionIdRef.current = sectionId;
  }

  function handleDragOverSection(sectionId: string) {
    if (draggingSectionIdRef.current && draggingSectionIdRef.current !== sectionId) {
      setDragOverSectionId(sectionId);
    }
  }

  function handleDropSection(targetSectionId: string) {
    const fromId = draggingSectionIdRef.current;
    draggingSectionIdRef.current = null;
    setDragOverSectionId(null);
    if (!fromId || fromId === targetSectionId) return;
    const fromPos = positionOfSection(sections, fromId);
    const toPos = positionOfSection(sections, targetSectionId);
    if (fromPos < 0 || toPos < 0 || fromPos === toPos) return;
    const nextIds = buildReorderIds(sections, fromPos, toPos);
    const nextDoc = applySharedDocumentOps(
      paperId,
      [{ type: "reorder_sections", sectionIds: nextIds }],
      { actor: "student", demoMode, immediate: true },
    );
    onStudentEdit?.(nextDoc);
  }

  function handleDragEndSection() {
    draggingSectionIdRef.current = null;
    setDragOverSectionId(null);
  }

  function handleUndo() {
    if (!undoBanner) return;
    if (undoBanner.type === "section") {
      const ops = buildDeleteSectionUndoOps(undoBanner.deletedSection, undoBanner.priorPos);
      const nextDoc = applySharedDocumentOps(paperId, ops, {
        actor: "student",
        demoMode,
        immediate: true,
      });
      onStudentEdit?.(nextDoc);
      setUndoBanner(null);
      return;
    }
    const pos = positionOfSection(sections, undoBanner.sectionId);
    const currentSentences = pos >= 0 ? sections[pos]!.sentences.map((s) => s.text) : [];
    const ops = buildSentenceUndoOps({
      sectionId: undoBanner.sectionId,
      priorSentences: undoBanner.priorSentences,
      currentSentences,
    });
    if (ops.length > 0) {
      const nextDoc = applySharedDocumentOps(paperId, ops, {
        actor: "student",
        demoMode,
        immediate: true,
      });
      onStudentEdit?.(nextDoc);
    }
    setUndoBanner(null);
  }

  const statusToneClass =
    syncStatus.tone === "error"
      ? "text-[#B42318]"
      : syncStatus.tone === "working"
        ? "text-ds-muted"
        : "text-[#4D6452]";

  const showTitleEditor = sections.length > 0 || Boolean(paperTitle?.trim());

  const content = (
    <>
      <header className="flex min-h-[56px] shrink-0 items-center justify-between gap-3 border-b border-ds-border bg-ds-page px-4 lg:min-h-[60px] lg:px-6">
        {isPhone ? (
          <>
            <button
              ref={closeRef}
              type="button"
              onClick={onClose}
              data-skeleton-back-to-chat
              aria-label="Back to chat"
              className="ds-focus inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-ds-border bg-white px-3.5 font-sans text-[14px] font-medium text-ds-ink shadow-xs hover:bg-ds-surface"
            >
              <span aria-hidden="true">&lt;</span>{" "}
              <span>Chat</span>
            </button>
            <h2
              id="skeleton-workspace-title"
              className="whitespace-nowrap font-sans text-[12px] font-semibold uppercase tracking-[0.14em] text-ds-ink"
            >
              The Skeleton
            </h2>
            <span
              role="status"
              data-skeleton-sync-status
              className={`min-w-[72px] text-right font-sans text-[12px] ${statusToneClass}`}
            >
              {syncStatus.label}
            </span>
          </>
        ) : (
          <>
            <div className="flex items-center gap-2">
              <DocumentMark />
              <h2
                id="skeleton-workspace-title"
                className="whitespace-nowrap font-sans text-[12px] font-semibold uppercase tracking-[0.14em] text-ds-ink"
              >
                The Skeleton
              </h2>
            </div>
            <div className="flex items-center gap-3">
              <span
                role="status"
                data-skeleton-sync-status
                className={`font-sans text-[12px] ${statusToneClass}`}
              >
                {syncStatus.label}
              </span>
              <button
                ref={closeRef}
                type="button"
                onClick={onClose}
                data-skeleton-close
                aria-label="Close The Skeleton"
                className="ds-focus inline-flex h-9 w-9 items-center justify-center rounded-full text-ds-muted transition-colors hover:bg-black/5 hover:text-ds-ink"
              >
                <svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                  <path d="m5 5 10 10M15 5 5 15" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                </svg>
              </button>
            </div>
          </>
        )}
      </header>

      <div
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-5 lg:px-8 lg:py-7"
        style={{ paddingBottom: "max(32px, env(safe-area-inset-bottom))" }}
      >
        <div className="mx-auto w-full max-w-[680px] rounded-[12px] border border-ds-border bg-white px-5 py-6 shadow-ds-card lg:px-8 lg:py-8">
          {showTitleEditor ? (
            <SkeletonTitleEditor
              paperId={paperId}
              title={paperTitle}
              demoMode={demoMode}
              onStudentEdit={onStudentEdit}
            />
          ) : null}

          {sections.length === 0 ? (
            <p
              data-skeleton-empty-hint
              className="py-12 text-center font-sans text-[15px] leading-[1.6] text-ds-muted"
            >
              {EMPTY_SKELETON_HINT}
            </p>
          ) : (
            <>
              <div className="space-y-7">
                {sections.map((sec, pos) => (
                  <SkeletonSectionEditor
                    key={sec.id}
                    section={sec}
                    isFirst={pos === 0}
                    isLast={pos === sections.length - 1}
                    isPhone={isPhone}
                    isDragOver={dragOverSectionId === sec.id}
                    autoEditHeading={autoEditHeadingId === sec.id}
                    onAutoEditHandled={clearAutoEditHeading}
                    onRenameSection={handleRenameSection}
                    onMoveSection={handleMoveSection}
                    onAddSectionBelow={handleAddSectionBelow}
                    onDeleteSection={handleDeleteSection}
                    onEditNote={handleEditNote}
                    onReplaceSentence={handleReplaceSentence}
                    onFinishSentenceEdit={handleFinishSentenceEdit}
                    onAddSentence={handleAddSentence}
                    onDragStartSection={handleDragStartSection}
                    onDragOverSection={handleDragOverSection}
                    onDropSection={handleDropSection}
                    onDragEndSection={handleDragEndSection}
                  />
                ))}
              </div>
              <div className="mt-7 border-t border-ds-border/70 pt-4">
                <button
                  type="button"
                  data-skeleton-add-section
                  onClick={() => handleAddSection()}
                  className="ds-focus inline-flex items-center gap-1.5 rounded-full border border-ds-border px-3.5 py-1.5 font-sans text-[13px] font-medium text-ds-muted transition-colors hover:border-[#2E6B3E] hover:text-ds-ink"
                >
                  + Add section
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {undoBanner ? (
        <div
          role="status"
          data-skeleton-undo-toast
          className="mx-4 mb-3 flex shrink-0 items-center justify-between gap-3 rounded-[10px] border border-[#0F2414]/15 bg-[#0F2414] px-4 py-2.5 font-sans text-[13px] text-white shadow-md lg:mx-6"
        >
          <span className="truncate">{undoBanner.label}</span>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              data-skeleton-undo
              onClick={handleUndo}
              className="ds-focus rounded-full bg-white/15 px-3 py-1 text-[12px] font-semibold text-white transition-colors hover:bg-white/25"
            >
              Undo
            </button>
            <button
              type="button"
              aria-label="Dismiss undo"
              onClick={() => setUndoBanner(null)}
              className="ds-focus inline-flex h-6 w-6 items-center justify-center rounded-full text-white/75 hover:bg-white/10 hover:text-white"
            >
              ×
            </button>
          </div>
        </div>
      ) : null}
    </>
  );

  if (isPhone) {
    return createPortal(
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="skeleton-workspace-title"
        data-skeleton-panel
        data-skeleton-phone-sheet
        className="skel-workspace-panel fixed inset-0 z-[70] flex flex-col bg-ds-page text-ds-ink"
        style={{
          height: "100dvh",
          paddingTop: "env(safe-area-inset-top)",
          paddingLeft: "env(safe-area-inset-left)",
          paddingRight: "env(safe-area-inset-right)",
        }}
      >
        {content}
      </div>,
      document.body,
    );
  }

  return (
    <aside
      ref={panelRef}
      aria-labelledby="skeleton-workspace-title"
      data-skeleton-panel
      data-skeleton-desktop-panel
      className="skel-workspace-panel flex min-w-0 flex-col border-l border-ds-border bg-ds-page text-ds-ink lg:sticky lg:top-0 lg:h-[calc(100dvh-65px)] lg:w-[55%] lg:flex-none"
    >
      {content}
    </aside>
  );
}
