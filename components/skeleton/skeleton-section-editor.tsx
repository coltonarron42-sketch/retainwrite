"use client";

import {
  useEffect,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import type { SkeletonWorkspaceSection } from "@/lib/skeleton/floating-state";

type Props = {
  section: SkeletonWorkspaceSection;
  isFirst: boolean;
  isLast: boolean;
  isPhone: boolean;
  isDragOver: boolean;
  autoEditHeading: boolean;
  onAutoEditHandled: () => void;
  onRenameSection: (sectionId: string, nextTitle: string) => void;
  onMoveSection: (sectionId: string, delta: -1 | 1) => void;
  onAddSectionBelow: (sectionId: string) => void;
  onDeleteSection: (sectionId: string) => void;
  onEditNote: (sectionId: string, noteId: string, nextText: string) => void;
  onReplaceSentence: (sectionId: string, sentencePos: number, nextValue: string) => void;
  onFinishSentenceEdit: (
    sectionId: string,
    sectionTitle: string,
    sentencePos: number,
    priorSentences: string[],
    priorText: string,
    currentValue: string,
  ) => void;
  onAddSentence: (sectionId: string, insertAt: number, nextValue: string) => void;
  onDragStartSection: (sectionId: string) => void;
  onDragOverSection: (sectionId: string) => void;
  onDropSection: (sectionId: string) => void;
  onDragEndSection: () => void;
};

type LocalEdit =
  | { type: "sentence"; sentencePos: number; draft: string; priorText: string; priorSentences: string[] }
  | { type: "add"; draft: string }
  | { type: "note"; noteId: string; draft: string };

function DragGripIcon() {
  return (
    <svg width="12" height="16" viewBox="0 0 12 16" fill="none" aria-hidden="true">
      <circle cx="3.5" cy="3.5" r="1.2" fill="currentColor" />
      <circle cx="8.5" cy="3.5" r="1.2" fill="currentColor" />
      <circle cx="3.5" cy="8" r="1.2" fill="currentColor" />
      <circle cx="8.5" cy="8" r="1.2" fill="currentColor" />
      <circle cx="3.5" cy="12.5" r="1.2" fill="currentColor" />
      <circle cx="8.5" cy="12.5" r="1.2" fill="currentColor" />
    </svg>
  );
}

function MoreDotsIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="3.5" cy="8" r="1.25" fill="currentColor" />
      <circle cx="8" cy="8" r="1.25" fill="currentColor" />
      <circle cx="12.5" cy="8" r="1.25" fill="currentColor" />
    </svg>
  );
}

export function SkeletonSectionEditor({
  section,
  isFirst,
  isLast,
  isPhone,
  isDragOver,
  autoEditHeading,
  onAutoEditHandled,
  onRenameSection,
  onMoveSection,
  onAddSectionBelow,
  onDeleteSection,
  onEditNote,
  onReplaceSentence,
  onFinishSentenceEdit,
  onAddSentence,
  onDragStartSection,
  onDragOverSection,
  onDropSection,
  onDragEndSection,
}: Props) {
  const [editingHeading, setEditingHeading] = useState(autoEditHeading);
  const [headingDraft, setHeadingDraft] = useState(section.title);
  const [menuOpen, setMenuOpen] = useState(false);
  const [edit, setEdit] = useState<LocalEdit | null>(null);
  const [freshNoteIds, setFreshNoteIds] = useState<Set<string>>(() => new Set());
  const seenNotesRef = useRef<Map<string, string> | null>(null);
  const menuWrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const nextMap = new Map<string, string>();
    for (const note of section.notes) {
      nextMap.set(note.id, `${note.tone}:${note.text}`);
    }
    const prevMap = seenNotesRef.current;
    seenNotesRef.current = nextMap;
    if (!prevMap) return;

    const updatedIds: string[] = [];
    for (const [id, sig] of nextMap) {
      if (prevMap.get(id) !== sig) updatedIds.push(id);
    }
    if (!updatedIds.length) return;

    setFreshNoteIds((prev) => {
      const next = new Set(prev);
      for (const id of updatedIds) next.add(id);
      return next;
    });
    const timer = globalThis.setTimeout(() => {
      setFreshNoteIds((prev) => {
        const next = new Set(prev);
        for (const id of updatedIds) next.delete(id);
        return next;
      });
    }, 2200);
    return () => globalThis.clearTimeout(timer);
  }, [section.notes]);

  useEffect(() => {
    if (autoEditHeading) {
      setHeadingDraft(section.title);
      setEditingHeading(true);
      onAutoEditHandled();
    }
  }, [autoEditHeading, onAutoEditHandled, section.title]);

  useEffect(() => {
    if (!editingHeading) {
      setHeadingDraft(section.title);
    }
  }, [editingHeading, section.title]);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (ev: MouseEvent) => {
      if (!menuWrapRef.current?.contains(ev.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  function finishHeadingEdit() {
    const clean = headingDraft.replace(/\s+/g, " ").trim();
    if (clean.length > 0 && clean !== section.title) {
      onRenameSection(section.id, clean);
    }
    setEditingHeading(false);
  }

  function handleHeadingKeyDown(ev: ReactKeyboardEvent<HTMLInputElement>) {
    if (ev.key === "Enter" || ev.key === "Escape") {
      ev.preventDefault();
      finishHeadingEdit();
    }
  }

  function handleTextareaKeyDown(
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

  function handleDragStart(ev: ReactDragEvent<HTMLElement>) {
    try {
      ev.dataTransfer?.setData("text/plain", section.id);
      if (ev.dataTransfer) ev.dataTransfer.effectAllowed = "move";
    } catch {
      // Minimal test environments may omit dataTransfer.
    }
    onDragStartSection(section.id);
  }

  function handleDragOver(ev: ReactDragEvent<HTMLElement>) {
    ev.preventDefault();
    onDragOverSection(section.id);
  }

  function handleDrop(ev: ReactDragEvent<HTMLElement>) {
    ev.preventDefault();
    onDropSection(section.id);
  }

  return (
    <section
      data-skeleton-section={section.id}
      onDragOver={!isPhone ? handleDragOver : undefined}
      onDrop={!isPhone ? handleDrop : undefined}
      className={`space-y-3 rounded-[10px] transition-colors ${
        isDragOver ? "bg-[#F2F7F3] ring-2 ring-[#2E6B3E]/40" : ""
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          {!isPhone ? (
            <button
              type="button"
              draggable
              data-skeleton-drag-handle={section.id}
              aria-label={`Drag to reorder ${section.title}`}
              title="Drag to reorder"
              onDragStart={handleDragStart}
              onDragEnd={onDragEndSection}
              className="ds-focus inline-flex h-7 w-5 shrink-0 cursor-grab items-center justify-center rounded text-ds-muted/60 hover:bg-[#F4F7F4] hover:text-ds-ink active:cursor-grabbing"
            >
              <DragGripIcon />
            </button>
          ) : null}

          {editingHeading ? (
            <input
              type="text"
              autoFocus
              aria-label="Section heading"
              data-skeleton-section-heading-input={section.id}
              value={headingDraft}
              onChange={(ev) => setHeadingDraft(ev.target.value)}
              onBlur={finishHeadingEdit}
              onKeyDown={handleHeadingKeyDown}
              className="min-w-0 flex-1 rounded-[6px] border border-[#2E6B3E] bg-[#FAFCFA] px-2 py-0.5 font-paper text-[18px] font-bold leading-[1.35] text-ds-ink outline-none"
            />
          ) : (
            <button
              type="button"
              data-skeleton-section-heading={section.id}
              onClick={() => {
                setHeadingDraft(section.title);
                setEditingHeading(true);
              }}
              className="ds-focus min-w-0 flex-1 truncate rounded-[6px] px-1 py-0.5 text-left font-paper text-[18px] font-bold leading-[1.35] text-ds-ink transition-colors hover:bg-[#F4F7F4]"
            >
              {section.title}
            </button>
          )}
        </div>

        <div ref={menuWrapRef} className="relative shrink-0">
          <button
            type="button"
            data-skeleton-section-menu={section.id}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-label={`Section actions for ${section.title}`}
            onClick={() => setMenuOpen((prev) => !prev)}
            className="ds-focus inline-flex h-8 w-8 items-center justify-center rounded-full text-ds-muted transition-colors hover:bg-[#F4F7F4] hover:text-ds-ink"
          >
            <MoreDotsIcon />
          </button>

          {menuOpen ? (
            <div
              role="menu"
              aria-label={`Actions for ${section.title}`}
              className="absolute right-0 top-9 z-20 w-44 rounded-[10px] border border-ds-border bg-white py-1 shadow-md"
            >
              <button
                type="button"
                role="menuitem"
                data-skeleton-menu-move-up
                disabled={isFirst}
                onClick={() => {
                  setMenuOpen(false);
                  onMoveSection(section.id, -1);
                }}
                className="block w-full px-3 py-1.5 text-left font-sans text-[13px] text-ds-ink hover:bg-[#F4F7F4] disabled:cursor-not-allowed disabled:opacity-40"
              >
                Move up
              </button>
              <button
                type="button"
                role="menuitem"
                data-skeleton-menu-move-down
                disabled={isLast}
                onClick={() => {
                  setMenuOpen(false);
                  onMoveSection(section.id, 1);
                }}
                className="block w-full px-3 py-1.5 text-left font-sans text-[13px] text-ds-ink hover:bg-[#F4F7F4] disabled:cursor-not-allowed disabled:opacity-40"
              >
                Move down
              </button>
              <button
                type="button"
                role="menuitem"
                data-skeleton-menu-rename
                onClick={() => {
                  setMenuOpen(false);
                  setHeadingDraft(section.title);
                  setEditingHeading(true);
                }}
                className="block w-full px-3 py-1.5 text-left font-sans text-[13px] text-ds-ink hover:bg-[#F4F7F4]"
              >
                Rename
              </button>
              <button
                type="button"
                role="menuitem"
                data-skeleton-menu-add-below
                onClick={() => {
                  setMenuOpen(false);
                  onAddSectionBelow(section.id);
                }}
                className="block w-full px-3 py-1.5 text-left font-sans text-[13px] text-ds-ink hover:bg-[#F4F7F4]"
              >
                Add section below
              </button>
              <button
                type="button"
                role="menuitem"
                data-skeleton-menu-delete
                onClick={() => {
                  setMenuOpen(false);
                  onDeleteSection(section.id);
                }}
                className="block w-full px-3 py-1.5 text-left font-sans text-[13px] text-[#B42318] hover:bg-[#FEF3F2]"
              >
                Delete section
              </button>
            </div>
          ) : null}
        </div>
      </div>

      {section.notes.length === 0 && section.sentences.length === 0 ? (
        <p
          data-skeleton-section-empty
          className="font-sans text-[13px] italic leading-[1.5] text-ds-muted/80"
        >
          Your words will appear here as the conversation goes.
        </p>
      ) : null}

      {section.notes.length > 0 ? (
        <div className="space-y-2">
          {section.notes.map((note) => {
            const isEditingNote = edit?.type === "note" && edit.noteId === note.id;
            const isFresh = freshNoteIds.has(note.id);
            return (
              <div
                key={note.id}
                data-skeleton-note-card={note.tone}
                data-skeleton-note-fresh={isFresh ? "true" : undefined}
                className={
                  note.tone === "direction"
                    ? `rounded-[8px] border-l-[3px] border-[#2E6B3E] bg-[#F2F7F3] px-3.5 py-2.5 transition-shadow duration-500 ${isFresh ? "ring-2 ring-[#E8B931]/60" : ""}`
                    : `rounded-[8px] border border-dashed border-[#B7C2B7] bg-[#FAFBF9] px-3.5 py-2.5 transition-shadow duration-500 ${isFresh ? "ring-2 ring-[#E8B931]/60" : ""}`
                }
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="font-sans text-[10px] font-semibold uppercase tracking-[0.12em] text-ds-muted">
                    {note.tone === "direction" ? "DIRECTION" : "YOUR IDEA"}
                  </p>
                  <button
                    type="button"
                    data-skeleton-note-delete={note.id}
                    aria-label="Remove note"
                    onClick={() => {
                      if (isEditingNote) setEdit(null);
                      onEditNote(section.id, note.id, "");
                    }}
                    className="ds-focus inline-flex h-6 w-6 items-center justify-center rounded-full text-ds-muted/70 transition-colors hover:bg-black/5 hover:text-ds-ink"
                  >
                    <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                      <path
                        d="m4 4 8 8M12 4 4 12"
                        stroke="currentColor"
                        strokeWidth="1.6"
                        strokeLinecap="round"
                      />
                    </svg>
                  </button>
                </div>

                {isEditingNote ? (
                  <textarea
                    autoFocus
                    rows={2}
                    aria-label="Edit note"
                    data-skeleton-note-input={note.id}
                    value={edit.draft}
                    onChange={(ev) =>
                      setEdit({ type: "note", noteId: note.id, draft: ev.target.value })
                    }
                    onBlur={() => {
                      onEditNote(section.id, note.id, edit.draft);
                      setEdit(null);
                    }}
                    onKeyDown={(ev) =>
                      handleTextareaKeyDown(ev, () => {
                        onEditNote(section.id, note.id, edit.draft);
                        setEdit(null);
                      })
                    }
                    className="mt-1.5 w-full resize-y rounded-[6px] border border-[#2E6B3E] bg-white px-2.5 py-1.5 font-sans text-[14px] leading-[1.5] text-ds-ink outline-none"
                  />
                ) : (
                  <button
                    type="button"
                    data-skeleton-note-id={note.id}
                    onClick={() => setEdit({ type: "note", noteId: note.id, draft: note.text })}
                    className="ds-focus mt-1 block w-full rounded-[4px] text-left font-sans text-[14px] leading-[1.5] text-ds-ink hover:bg-black/[0.03]"
                  >
                    {note.text}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      ) : null}

      {section.sentences.length > 0 ? (
        <div className="space-y-1.5 font-paper text-[17px] leading-[1.7] text-ds-ink">
          {section.sentences.map((sent, pos) => {
            const isEditingSent = edit?.type === "sentence" && edit.sentencePos === pos;
            if (isEditingSent) {
              const finishThisSentence = () => {
                onFinishSentenceEdit(
                  section.id,
                  section.title,
                  pos,
                  edit.priorSentences,
                  edit.priorText,
                  edit.draft,
                );
                setEdit(null);
              };
              return (
                <textarea
                  key={sent.id}
                  autoFocus
                  rows={2}
                  aria-label={`Edit sentence ${pos + 1} in ${section.title}`}
                  data-skeleton-inline-input
                  value={edit.draft}
                  onChange={(ev) => {
                    const nextVal = ev.target.value;
                    setEdit({ ...edit, draft: nextVal });
                    onReplaceSentence(section.id, pos, nextVal);
                  }}
                  onBlur={finishThisSentence}
                  onKeyDown={(ev) => handleTextareaKeyDown(ev, finishThisSentence)}
                  className="w-full resize-y rounded-[8px] border border-[#2E6B3E] bg-[#FAFCFA] px-2.5 py-1.5 font-paper text-[17px] leading-[1.65] text-ds-ink outline-none"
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
                  setEdit({
                    type: "sentence",
                    sentencePos: pos,
                    draft: sent.text,
                    priorText: sent.text,
                    priorSentences: section.sentences.map((row) => row.text),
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

      {edit?.type === "add" ? (
        <textarea
          autoFocus
          rows={2}
          aria-label={`Add a sentence to ${section.title}`}
          placeholder="Write your sentence here…"
          data-skeleton-inline-add-input
          value={edit.draft}
          onChange={(ev) => setEdit({ type: "add", draft: ev.target.value })}
          onBlur={() => {
            onAddSentence(section.id, section.sentences.length, edit.draft);
            setEdit(null);
          }}
          onKeyDown={(ev) =>
            handleTextareaKeyDown(ev, () => {
              onAddSentence(section.id, section.sentences.length, edit.draft);
              setEdit(null);
            })
          }
          className="w-full resize-y rounded-[8px] border border-[#2E6B3E] bg-[#FAFCFA] px-2.5 py-1.5 font-paper text-[17px] leading-[1.65] text-ds-ink outline-none"
        />
      ) : (
        <button
          type="button"
          data-skeleton-add-sentence={section.id}
          onClick={() => setEdit({ type: "add", draft: "" })}
          className="ds-focus inline-flex items-center gap-1 rounded-full border border-ds-border px-2.5 py-1 font-sans text-[12px] font-medium text-ds-muted transition-colors hover:border-[#2E6B3E] hover:text-ds-ink"
        >
          + Add sentence
        </button>
      )}
    </section>
  );
}
