"use client";

import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import type { SharedPaperDocument } from "@/lib/papers/shared-document";
import { applySharedDocumentOps, flushSharedDocument } from "@/lib/papers/use-shared-document";
import {
  EMPTY_SKELETON_HINT,
  type SkeletonSyncStatus,
  type SkeletonWorkspaceSection,
} from "@/lib/skeleton/floating-state";

type Props = {
  mode: "desktop" | "phone";
  paperId: string;
  paperTitle?: string | null;
  sections: readonly SkeletonWorkspaceSection[];
  syncStatus: SkeletonSyncStatus;
  demoMode?: boolean;
  initialSectionId?: string | null;
  onClose: () => void;
  onStudentEdit?: (nextDoc: SharedPaperDocument) => void;
  returnFocus?: () => HTMLElement | null;
};

type EditingTarget =
  | { type: "sentence"; sectionId: string; sentencePos: number; draft: string }
  | { type: "add"; sectionId: string; draft: string };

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

export function SkeletonWorkspacePanel({
  mode,
  paperId,
  paperTitle = null,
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
  const [editing, setEditing] = useState<EditingTarget | null>(null);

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

  function handleSentenceChange(sectionId: string, sentencePos: number, nextValue: string) {
    setEditing({ type: "sentence", sectionId, sentencePos, draft: nextValue });
    if (nextValue.trim().length > 0) {
      const nextDoc = applySharedDocumentOps(
        paperId,
        [{ type: "replace_sentence", sectionId, sentencePos, text: nextValue }],
        { actor: "student", demoMode },
      );
      onStudentEdit?.(nextDoc);
    }
  }

  function finishSentenceEdit(sectionId: string, sentencePos: number, currentValue: string) {
    if (currentValue.trim().length === 0) {
      const nextDoc = applySharedDocumentOps(
        paperId,
        [{ type: "delete_sentence", sectionId, sentencePos }],
        { actor: "student", demoMode, immediate: true },
      );
      onStudentEdit?.(nextDoc);
    } else {
      void flushSharedDocument(paperId);
    }
    setEditing(null);
  }

  function finishAddSentence(sectionId: string, insertAt: number, currentValue: string) {
    if (currentValue.trim().length > 0) {
      const nextDoc = applySharedDocumentOps(
        paperId,
        [{ type: "insert_sentence", sectionId, insertAt, text: currentValue }],
        { actor: "student", demoMode, immediate: true },
      );
      onStudentEdit?.(nextDoc);
    }
    setEditing(null);
  }

  function handleEditorKeyDown(
    ev: ReactKeyboardEvent<HTMLTextAreaElement>,
    onCommit: () => void,
  ) {
    if (ev.key === "Escape") {
      ev.preventDefault();
      onCommit();
      return;
    }
    if (ev.key === "Enter" && !ev.shiftKey) {
      ev.preventDefault();
      onCommit();
    }
  }

  const statusToneClass =
    syncStatus.tone === "error"
      ? "text-[#B42318]"
      : syncStatus.tone === "working"
        ? "text-ds-muted"
        : "text-[#4D6452]";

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
          {paperTitle?.trim() ? (
            <h3 className="mb-6 text-center font-display text-[20px] font-semibold leading-[1.3] text-ds-ink">
              {paperTitle.trim()}
            </h3>
          ) : null}

          {sections.length === 0 ? (
            <p
              data-skeleton-empty-hint
              className="py-12 text-center font-sans text-[15px] leading-[1.6] text-ds-muted"
            >
              {EMPTY_SKELETON_HINT}
            </p>
          ) : (
            <div className="space-y-7">
              {sections.map((sec) => {
                const isAddingHere = editing?.type === "add" && editing.sectionId === sec.id;
                return (
                  <section key={sec.id} data-skeleton-section={sec.id} className="space-y-3">
                    <h4 className="font-display text-[17px] font-semibold leading-[1.35] text-ds-ink">
                      {sec.title}
                    </h4>

                    {sec.notes.length > 0 ? (
                      <div className="space-y-2">
                        {sec.notes.map((note) => (
                          <div
                            key={note.id}
                            data-skeleton-note-card={note.tone}
                            className={
                              note.tone === "direction"
                                ? "rounded-[8px] border-l-[3px] border-[#2E6B3E] bg-[#F2F7F3] px-3.5 py-2.5"
                                : "rounded-[8px] border border-dashed border-[#B7C2B7] bg-[#FAFBF9] px-3.5 py-2.5"
                            }
                          >
                            <p className="font-sans text-[10px] font-semibold uppercase tracking-[0.12em] text-ds-muted">
                              {note.tone === "direction" ? "DIRECTION" : "YOUR IDEA"}
                            </p>
                            <p className="mt-1 font-sans text-[14px] leading-[1.5] text-ds-ink">
                              {note.text}
                            </p>
                          </div>
                        ))}
                      </div>
                    ) : null}

                    {sec.sentences.length > 0 ? (
                      <div className="space-y-1.5 font-display text-[16px] leading-[1.7] text-ds-ink">
                        {sec.sentences.map((sent, pos) => {
                          const isEditingSent =
                            editing?.type === "sentence" &&
                            editing.sectionId === sec.id &&
                            editing.sentencePos === pos;
                          if (isEditingSent) {
                            return (
                              <textarea
                                key={sent.id}
                                autoFocus
                                rows={2}
                                aria-label={`Edit sentence ${pos + 1} in ${sec.title}`}
                                data-skeleton-inline-input
                                value={editing.draft}
                                onChange={(ev) => handleSentenceChange(sec.id, pos, ev.target.value)}
                                onBlur={() => finishSentenceEdit(sec.id, pos, editing.draft)}
                                onKeyDown={(ev) =>
                                  handleEditorKeyDown(ev, () =>
                                    finishSentenceEdit(sec.id, pos, editing.draft),
                                  )
                                }
                                className="w-full resize-y rounded-[8px] border border-[#2E6B3E] bg-[#FAFCFA] px-2.5 py-1.5 font-display text-[16px] leading-[1.65] text-ds-ink outline-none"
                              />
                            );
                          }
                          return (
                            <button
                              key={sent.id}
                              type="button"
                              data-skeleton-sentence={pos}
                              data-skeleton-sentence-id={sent.id}
                              onClick={() =>
                                setEditing({
                                  type: "sentence",
                                  sectionId: sec.id,
                                  sentencePos: pos,
                                  draft: sent.text,
                                })
                              }
                              className="ds-focus block w-full rounded-[6px] px-1.5 py-1 text-left transition-colors hover:bg-[#F4F7F4]"
                            >
                              {sent.text}
                            </button>
                          );
                        })}
                      </div>
                    ) : null}

                    {isAddingHere ? (
                      <textarea
                        autoFocus
                        rows={2}
                        aria-label={`Add a sentence to ${sec.title}`}
                        placeholder="Write your sentence here…"
                        data-skeleton-inline-add-input
                        value={editing.draft}
                        onChange={(ev) =>
                          setEditing({ type: "add", sectionId: sec.id, draft: ev.target.value })
                        }
                        onBlur={() => finishAddSentence(sec.id, sec.sentences.length, editing.draft)}
                        onKeyDown={(ev) =>
                          handleEditorKeyDown(ev, () =>
                            finishAddSentence(sec.id, sec.sentences.length, editing.draft),
                          )
                        }
                        className="w-full resize-y rounded-[8px] border border-[#2E6B3E] bg-[#FAFCFA] px-2.5 py-1.5 font-display text-[16px] leading-[1.65] text-ds-ink outline-none"
                      />
                    ) : (
                      <button
                        type="button"
                        data-skeleton-add-sentence={sec.id}
                        onClick={() => setEditing({ type: "add", sectionId: sec.id, draft: "" })}
                        className="ds-focus inline-flex items-center gap-1 rounded-full border border-ds-border px-2.5 py-1 font-sans text-[12px] font-medium text-ds-muted transition-colors hover:border-[#2E6B3E] hover:text-ds-ink"
                      >
                        + Add sentence
                      </button>
                    )}
                  </section>
                );
              })}
            </div>
          )}
        </div>
      </div>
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
        className="fixed inset-0 z-[70] flex flex-col bg-ds-page text-ds-ink"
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
      className="flex min-w-0 flex-col border-l border-ds-border bg-ds-page text-ds-ink lg:sticky lg:top-0 lg:h-[calc(100dvh-65px)] lg:w-[55%] lg:flex-none"
    >
      {content}
    </aside>
  );
}
