"use client";

import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import type { SharedPaperDocument } from "@/lib/papers/shared-document";
import { applySharedDocumentOps, flushSharedDocument } from "@/lib/papers/use-shared-document";

type Props = {
  paperId: string;
  title: string | null;
  demoMode?: boolean;
  onStudentEdit?: (nextDoc: SharedPaperDocument) => void;
};

function PencilMark() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      data-skeleton-title-pencil
      className="shrink-0 text-ds-muted opacity-70 transition-opacity group-hover:opacity-100"
    >
      <path
        d="M11.333 2a1.886 1.886 0 0 1 2.667 2.667L5.667 13 2 14l1-3.667L11.333 2Z"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function SkeletonTitleEditor({ paperId, title, demoMode = false, onStudentEdit }: Props) {
  const displayTitle = title?.trim() ?? "";
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(displayTitle);
  const lastCommittedRef = useRef(displayTitle);

  useEffect(() => {
    if (!editing) {
      setDraft(displayTitle);
      lastCommittedRef.current = displayTitle;
    }
  }, [displayTitle, editing]);

  function commitTitle(rawValue: string, immediate: boolean) {
    const clean = rawValue.replace(/\s+/g, " ").trim();
    if (clean === lastCommittedRef.current) {
      if (immediate && !demoMode) {
        void flushSharedDocument(paperId);
      }
      return;
    }
    lastCommittedRef.current = clean;
    const nextDoc = applySharedDocumentOps(
      paperId,
      [{ type: "set_title", title: clean.length > 0 ? clean : null }],
      { actor: "student", demoMode, immediate },
    );
    onStudentEdit?.(nextDoc);
  }

  function handleChange(nextValue: string) {
    setDraft(nextValue);
    commitTitle(nextValue, false);
  }

  function finishEdit() {
    commitTitle(draft, true);
    setEditing(false);
  }

  function handleKeyDown(ev: ReactKeyboardEvent<HTMLInputElement>) {
    if (ev.key === "Enter" || ev.key === "Escape") {
      ev.preventDefault();
      finishEdit();
    }
  }

  if (editing) {
    return (
      <div className="mb-6 flex justify-center">
        <input
          type="text"
          autoFocus
          aria-label="Paper title"
          placeholder="Untitled paper"
          data-skeleton-title-input
          value={draft}
          onChange={(ev) => handleChange(ev.target.value)}
          onBlur={finishEdit}
          onKeyDown={handleKeyDown}
          className="w-full max-w-[540px] rounded-[8px] border border-[#2E6B3E] bg-[#FAFCFA] px-3 py-1.5 text-center font-paper text-[21px] font-bold leading-[1.3] text-ds-ink outline-none"
        />
      </div>
    );
  }

  return (
    <div className="mb-6 flex justify-center">
      <button
        type="button"
        data-skeleton-title-button
        aria-label="Edit paper title"
        onClick={() => {
          setDraft(displayTitle);
          lastCommittedRef.current = displayTitle;
          setEditing(true);
        }}
        className="ds-focus group inline-flex max-w-full items-center gap-2 rounded-[8px] px-2.5 py-1 text-center font-paper text-[21px] font-bold leading-[1.3] text-ds-ink transition-colors hover:bg-[#F4F7F4]"
      >
        <span className={displayTitle ? "text-ds-ink" : "font-normal text-ds-muted"}>
          {displayTitle || "Untitled paper"}
        </span>
        <PencilMark />
      </button>
    </div>
  );
}
