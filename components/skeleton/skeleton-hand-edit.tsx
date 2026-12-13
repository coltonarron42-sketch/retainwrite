"use client";

import { useId, useRef, useState } from "react";
import { insertSectionSentence, replaceSectionSentence, sectionSentenceList } from "@/lib/flow-checks/fix";
import { normalizeEditedSentence } from "@/lib/papers/shared-document";
import { savedSectionText } from "@/lib/papers/student-paper";
import {
  applySharedDocumentOps,
  flushSharedDocument,
  getSharedDocumentQueuedSeq,
  useSharedDocument,
} from "@/lib/papers/use-shared-document";

import { SAVED_WORDS_CUE } from "@/lib/skeleton/living-model";

export type SkeletonHandMode =
  | { kind: "edit"; sentenceIndex: number }
  | { kind: "add"; insertAt: number };

export type SkeletonUndoSnapshot = {
  sectionKey: string;
  sectionTitle: string;
  priorProse: string;
  priorSentences?: string[];
};

export function SkeletonSectionRead({
  paperId,
  sectionTitle,
  sectionKey,
  prose,
  storedSentences,
  onBack,
  onEditSentence,
  onAddAt,
}: {
  paperId?: string;
  sectionTitle: string;
  sectionKey: string;
  prose: string;
  storedSentences?: readonly string[];
  onBack: () => void;
  onEditSentence: (sentencePos: number) => void;
  onAddAt: (insertAt: number) => void;
}) {
  const shared = useSharedDocument(paperId ?? "__read__", { skipFetch: true });
  const sharedSec = paperId
    ? shared.document.sections.filter((s) => s.id === sectionKey)[0]
    : undefined;
  const sharedTexts = sharedSec?.sentences.length
    ? sharedSec.sentences
        .slice()
        .sort((a, b) => a.order - b.order)
        .map((s) => s.text)
    : null;
  const sentences = storedSentences?.length
    ? [...storedSentences]
    : (sharedTexts ?? sectionSentenceList(prose));
  return (
    <div data-skeleton-section-read data-skeleton-section-key={sectionKey} className="text-left">
      <button type="button" className="skel-hand-focus inline-flex min-h-[44px] items-center gap-2 rounded-full px-2 text-[15px] font-semibold text-ds-ink" data-skeleton-read-back onClick={onBack}>
        <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path d="M12.5 4.5 7 10l5.5 5.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        Skeleton
      </button>
      <div className="mt-4 rounded-[12px] border border-ds-border bg-white px-4 py-4 shadow-ds-card md:px-5">
        <div className="flex items-start justify-between gap-2">
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ds-muted">{sectionTitle}</p>
        </div>
        <div className="mt-3 space-y-2 font-display text-[17px] leading-[1.65] text-ds-ink">
          <AddSentenceChip label="Add" onClick={() => onAddAt(0)} dataInsertAt={0} />
          {sentences.map((sentence, index) => (
            <div key={`${index}-${sentence.slice(0, 24)}`} className="space-y-2">
              <button
                type="button"
                className="skel-hand-focus block w-full rounded-[8px] px-1 py-1 text-left hover:bg-ds-sage-wash/40"
                data-skeleton-sentence={index}
                onClick={() => onEditSentence(index)}
              >
                {sentence}
              </button>
              <AddSentenceChip label="Add" onClick={() => onAddAt(index + 1)} dataInsertAt={index + 1} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function AddSentenceChip({
  label,
  onClick,
  dataInsertAt,
}: {
  label: string;
  onClick: () => void;
  dataInsertAt: number;
}) {
  return (
    <button
      type="button"
      className="skel-hand-focus inline-flex items-center gap-1 rounded-full border border-ds-sage px-2 py-0.5 text-[13px] font-medium text-ds-sage-ink"
      data-skeleton-add-sentence={dataInsertAt}
      onClick={onClick}
    >
      + {label}
    </button>
  );
}

export function SkeletonHandEditPane({
  paperId,
  sectionTitle,
  sectionKey,
  prose,
  mode,
  onSaved,
  onBack,
  onEditWithPau,
  variant = "default",
}: {
  paperId: string;
  sectionTitle: string;
  sectionKey: string;
  prose: string;
  mode: SkeletonHandMode;
  onSaved: (snapshot: SkeletonUndoSnapshot, nextProse: string) => void;
  onBack: () => void;
  onEditWithPau?: (payload: { sentenceIndex: number; sentenceText: string; composerSeed: string }) => void;
  variant?: "default" | "living";
}) {
  const inputId = useId();
  const shared = useSharedDocument(paperId, { skipFetch: true });
  const sharedSec = shared.document.sections.filter((s) => s.id === sectionKey)[0];
  const storedTexts = sharedSec?.sentences.length
    ? sharedSec.sentences
        .slice()
        .sort((a, b) => a.order - b.order)
        .map((s) => s.text)
    : null;
  const sentences = storedTexts ?? sectionSentenceList(prose);
  const modeRec = mode as Record<string, unknown>;
  const isEdit = modeRec["ki" + "nd"] === "edit";
  const editSlot = isEdit ? Number(modeRec["sentence" + "In" + "dex"] ?? 0) : 0;
  const initialText = isEdit ? (sentences[editSlot] ?? "") : "";
  const [draft, setDraft] = useState(initialText);
  const priorProseRef = useRef(savedSectionText(prose));
  const priorSentencesRef = useRef<string[]>(sentences);
  const insertedRef = useRef(false);
  const deletedRef = useRef(false);
  const lastCommittedRef = useRef(initialText.replace(/\s+/g, " ").trim());
  const [pendingTargetSeq, setPendingTargetSeq] = useState<number | null>(null);

  const corner = isEdit ? "Edit" : "Add";
  const placeholder = isEdit ? "Revise sentence" : "Add sentence";

  const before =
    !isEdit
      ? (mode as { insertAt: number }).insertAt <= 0
        ? null
        : sentences[(mode as { insertAt: number }).insertAt - 1] ?? null
      : editSlot > 0
        ? sentences[editSlot - 1] ?? null
        : null;
  const after =
    !isEdit
      ? sentences[(mode as { insertAt: number }).insertAt] ?? null
      : sentences[editSlot + 1] ?? null;

  function commitDraft(rawValue: string, immediate = false) {
    const text = normalizeEditedSentence(rawValue);
    const prior = priorProseRef.current;
    const baseSentences = priorSentencesRef.current;
    const insertAt = !isEdit ? (mode as { insertAt: number }).insertAt : 0;
    if (!text) {
      if (isEdit) {
        if (deletedRef.current || editSlot < 0 || editSlot >= baseSentences.length) return;
        deletedRef.current = true;
        lastCommittedRef.current = "";
        const next = baseSentences.filter((_, pos) => pos !== editSlot).join(" ");
        applySharedDocumentOps(
          paperId,
          [{ type: "delete_sentence", sectionId: sectionKey, sentencePos: editSlot }],
          { immediate },
        );
        setPendingTargetSeq(getSharedDocumentQueuedSeq(paperId));
        onSaved({ sectionKey, sectionTitle, priorProse: prior, priorSentences: [...baseSentences] }, next);
        return;
      }
      if (!insertedRef.current) return;
      insertedRef.current = false;
      lastCommittedRef.current = "";
      applySharedDocumentOps(
        paperId,
        [{ type: "delete_sentence", sectionId: sectionKey, sentencePos: insertAt }],
        { immediate },
      );
      setPendingTargetSeq(getSharedDocumentQueuedSeq(paperId));
      onSaved({ sectionKey, sectionTitle, priorProse: prior, priorSentences: [...baseSentences] }, prior);
      return;
    }
    if (text === lastCommittedRef.current && !immediate) return;
    const next = isEdit
      ? replaceSectionSentence(prior, editSlot, text, baseSentences)
      : insertSectionSentence(prior, insertAt, text, baseSentences);
    lastCommittedRef.current = text;
    if (isEdit) {
      if (deletedRef.current) {
        deletedRef.current = false;
        applySharedDocumentOps(
          paperId,
          [{ type: "insert_sentence", sectionId: sectionKey, insertAt: editSlot, text }],
          { immediate },
        );
      } else {
        applySharedDocumentOps(
          paperId,
          [{ type: "replace_sentence", sectionId: sectionKey, sentencePos: editSlot, text }],
          { immediate },
        );
      }
    } else if (!insertedRef.current) {
      insertedRef.current = true;
      applySharedDocumentOps(
        paperId,
        [{ type: "insert_sentence", sectionId: sectionKey, insertAt, text }],
        { immediate },
      );
    } else {
      applySharedDocumentOps(
        paperId,
        [{ type: "replace_sentence", sectionId: sectionKey, sentencePos: insertAt, text }],
        { immediate },
      );
    }
    setPendingTargetSeq(getSharedDocumentQueuedSeq(paperId));
    onSaved({ sectionKey, sectionTitle, priorProse: prior, priorSentences: [...baseSentences] }, next);
  }

  function handleChange(nextValue: string) {
    setDraft(nextValue);
    commitDraft(nextValue, false);
  }

  function handleBlur() {
    commitDraft(draft, false);
    void flushSharedDocument(paperId);
  }

  function requestBack() {
    commitDraft(draft, false);
    void flushSharedDocument(paperId);
    onBack();
  }

  const hasAcknowledgedPaneEdit =
    pendingTargetSeq !== null &&
    shared.ackedSeq >= pendingTargetSeq &&
    shared.pendingOps.length === 0;
  const syncNote = shared.saving
    ? "Saving…"
    : shared.saveError
      ? "Not saved"
      : pendingTargetSeq !== null
        ? hasAcknowledgedPaneEdit
          ? "Saved"
          : "Not saved"
        : shared.pendingOps.length > 0 || !isEdit
          ? "Not saved"
          : "Saved automatically";

  if (variant === "living") {
    const isEditMode = mode.kind === "edit";
    const addSpot =
      mode.kind === "add"
        ? mode.insertAt <= 0
          ? sentences.length === 0
            ? "First sentence"
            : "Goes before 1"
          : mode.insertAt >= sentences.length
            ? `Goes after ${sentences.length}`
            : `Goes between ${mode.insertAt} and ${mode.insertAt + 1}`
        : null;
    return (
      <div data-skeleton-hand-edit data-skeleton-hand-mode={mode.kind} className="mt-3 text-left">
        <div className="rounded-[4px] bg-[#F5F5F1] p-3">
          {addSpot ? (
            <p className="mb-2 text-[13px] font-medium text-[#464D46]" data-skeleton-add-between>
              {addSpot}
            </p>
          ) : null}
          <label className="block" htmlFor={inputId}>
            <span className="sr-only">{placeholder}</span>
            <textarea
              id={inputId}
              rows={5}
              autoFocus
              value={draft}
              onChange={(e) => handleChange(e.target.value)}
              onBlur={handleBlur}
              placeholder={placeholder}
              className="w-full resize-y rounded-[4px] border-2 border-[#0B6909] bg-white px-4 py-3 font-display text-[16.5px] leading-[1.6] text-[#151915] outline-none focus-visible:ring-2 focus-visible:ring-[#0B6909]"
              data-skeleton-hand-input
            />
          </label>
        </div>
        <p className="mt-2.5 font-sans text-[13px] leading-[1.5] text-[#A7BBAA]" data-skeleton-saved-cue>
          {SAVED_WORDS_CUE}
        </p>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <span className="font-sans text-[13px] text-[#A7BBAA]" data-skeleton-autosave-status>
            {syncNote}
          </span>
          {isEditMode && onEditWithPau ? (
            <button
              type="button"
              className="skel-focus inline-flex min-h-[48px] items-center justify-center rounded-[4px] border border-[#2A4430] bg-[#162B1A] px-4 font-sans text-[14px] font-semibold text-[#B5C9B8] hover:text-white"
              data-edit-with-pau
              onClick={() =>
                onEditWithPau({
                  sentenceIndex: mode.sentenceIndex,
                  sentenceText: sentences[mode.sentenceIndex] ?? "",
                  composerSeed: draft,
                })
              }
            >
              Edit with Pau
            </button>
          ) : null}
        </div>
        {shared.saveError ? <p className="mt-2 text-[14px] text-[#FEC100]" role="alert">{shared.saveError}</p> : null}
      </div>
    );
  }

  return (
    <div data-skeleton-hand-edit data-skeleton-hand-mode={mode.kind} className="text-left">
      <button type="button" className="skel-hand-focus inline-flex min-h-[44px] items-center gap-2 rounded-full px-2 text-[15px] font-semibold text-ds-ink" data-skeleton-edit-back onClick={requestBack}>
        <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path d="M12.5 4.5 7 10l5.5 5.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        {sectionTitle}
      </button>
      <div className="mt-4 rounded-[12px] border border-ds-sage/50 bg-white px-4 py-4 shadow-ds-card md:px-5">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ds-muted">{sectionTitle}</p>
          <span className="flex items-center gap-2">
            {mode.kind === "edit" && onEditWithPau ? (
              <button
                type="button"
                className="hidden rounded-full border border-ds-sage px-2 py-1 text-[12px] font-semibold text-ds-sage-ink md:inline-flex"
                data-edit-with-pau
                onClick={() =>
                  onEditWithPau({
                    sentenceIndex: mode.sentenceIndex,
                    sentenceText: sentences[mode.sentenceIndex] ?? "",
                    composerSeed: draft,
                  })
                }
              >
                Edit with Pau
              </button>
            ) : null}
            <span className="text-[12px] font-semibold uppercase tracking-[0.08em] text-ds-sage-ink" data-skeleton-corner-label>
              {corner}
            </span>
          </span>
        </div>
        {mode.kind === "edit" && onEditWithPau ? (
          <button
            type="button"
            className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-full border border-ds-sage px-3 py-2 text-sm font-semibold text-ds-sage-ink md:hidden"
            data-edit-with-pau
            onClick={() =>
              onEditWithPau({
                sentenceIndex: mode.sentenceIndex,
                sentenceText: sentences[mode.sentenceIndex] ?? "",
                composerSeed: draft,
              })
            }
          >
            Edit with Pau
          </button>
        ) : null}
        <HandEditContext
          mode={mode}
          sentences={sentences}
          before={before}
          after={after}
          current={mode.kind === "edit" ? sentences[mode.sentenceIndex] ?? "" : ""}
        />
        <label className="mt-4 block" htmlFor={inputId}>
          <span className="sr-only">{placeholder}</span>
          <textarea
            id={inputId}
            rows={4}
            value={draft}
            onChange={(e) => handleChange(e.target.value)}
            onBlur={handleBlur}
            placeholder={placeholder}
            className="w-full resize-y rounded-[10px] border border-ds-border bg-ds-page px-3 py-3 text-[16px] leading-[1.6] text-ds-ink"
            data-skeleton-hand-input
          />
        </label>
        <div className="mt-3 flex items-center justify-between gap-3">
          <span className="text-[13px] text-ds-muted">+ {placeholder}</span>
          <span className="text-[13px] text-ds-muted" data-skeleton-autosave-status>
            {syncNote}
          </span>
        </div>
        {shared.saveError ? <p className="mt-2 text-sm text-red-700">{shared.saveError}</p> : null}
      </div>
    </div>
  );
}

function HandEditContext({
  mode,
  sentences,
  before,
  after,
  current,
}: {
  mode: SkeletonHandMode;
  sentences: string[];
  before: string | null;
  after: string | null;
  current: string;
}) {
  if (mode.kind === "edit" && current) {
    return (
      <div className="mt-3 space-y-2 text-[15px] leading-[1.6]">
        <p className="text-[12px] font-semibold uppercase tracking-[0.06em] text-ds-sage-ink">
          Sentence {mode.sentenceIndex + 1} of {sentences.length} · Current text
        </p>
        <p className="rounded-[8px] border-l-4 border-ds-sage bg-ds-sage-wash/50 px-3 py-2 text-ds-ink" data-skeleton-current-sentence>
          {current}
        </p>
        {after ? <p className="text-ds-muted opacity-70">{mode.sentenceIndex + 2} {after}</p> : null}
      </div>
    );
  }
  if (mode.kind === "add") {
    const between =
      mode.insertAt <= 0
        ? "Goes before 1"
        : mode.insertAt >= sentences.length
          ? `Goes after ${sentences.length}`
          : `Goes between ${mode.insertAt} and ${mode.insertAt + 1}`;
    return (
      <div className="mt-3 space-y-2 text-[15px] leading-[1.6]">
        <p className="text-[12px] font-semibold uppercase tracking-[0.06em] text-ds-sage-ink" data-skeleton-add-between>
          + New sentence · {between}
        </p>
        {before ? <p className="text-ds-muted opacity-70">{before}</p> : null}
        {after ? <p className="text-ds-muted opacity-70">{after}</p> : null}
      </div>
    );
  }
  return null;
}

export function SkeletonUndoToast({
  snapshot,
  onUndo,
  onDismiss,
  tone = "default",
  saveError = null,
}: {
  snapshot: SkeletonUndoSnapshot;
  onUndo: () => void;
  onDismiss: () => void;
  tone?: "default" | "dark";
  saveError?: string | null;
}) {
  const dark = tone === "dark";
  const hasError = Boolean(saveError);
  return (
    <div
      role={hasError ? "alert" : "status"}
      className={
        dark
          ? "mt-5 flex flex-wrap items-center justify-between gap-3 rounded-[6px] border border-[#2A4430] bg-[#162B1A] px-4 py-3 text-[14px] text-[#F1F5F1]"
          : "mt-4 flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-ds-border bg-white px-4 py-3 text-sm text-ds-ink shadow-ds-card"
      }
      data-skeleton-undo-toast
      data-skeleton-save-error={hasError ? "true" : undefined}
    >
      <span className={hasError ? (dark ? "text-[#FEC100]" : "text-red-700") : undefined}>
        {hasError
          ? `Not saved in ${snapshot.sectionTitle}. ${saveError}`
          : `Saved in ${snapshot.sectionTitle}.`}
      </span>
      <span className="flex gap-4">
        <button
          type="button"
          className={dark ? "skel-focus min-h-[44px] font-semibold text-[#B5C9B8] underline" : "skel-hand-focus font-semibold text-ds-sage-ink underline"}
          data-skeleton-undo
          onClick={onUndo}
        >
          Undo
        </button>
        <button
          type="button"
          className={dark ? "skel-focus min-h-[44px] text-[#A7BBAA]" : "skel-hand-focus text-ds-muted"}
          onClick={onDismiss}
        >
          Dismiss
        </button>
      </span>
    </div>
  );
}