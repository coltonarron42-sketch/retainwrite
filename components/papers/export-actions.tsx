"use client";

import { useState } from "react";
import { emptySectionNote } from "@/lib/papers/student-paper";

type Format = "docx" | "pdf";

/** Export links. An empty section gets a soft note first, with a way to download anyway. */
export function ExportActions({
  paperId,
  emptyTitles,
  labels = { docx: "Export Word", pdf: "Export PDF" },
  withGrade = false,
}: {
  paperId: string;
  emptyTitles: string[];
  labels?: { docx: string; pdf: string };
  withGrade?: boolean;
}) {
  const [format, setFormat] = useState<Format | null>(null);
  const note = emptySectionNote(emptyTitles);
  const gradeQuery = withGrade ? "&withGrade=1" : "";
  const href = (next: Format) =>
    next === "docx"
      ? `/api/papers/${paperId}/export?format=docx${gradeQuery}`
      : `/api/papers/${paperId}/export?format=pdf${gradeQuery}`;

  function start(next: Format) {
    if (note) {
      setFormat(next);
      return;
    }
    window.location.assign(href(next));
  }

  return (
    <>
      <button
        type="button"
        className="ds-focus text-[16px] font-semibold text-ds-ink underline decoration-ds-accent decoration-2 underline-offset-4 disabled:opacity-60"
        onClick={() => start("docx")}
      >
        {labels.docx}
      </button>
      <button
        type="button"
        className="ds-focus text-[16px] font-semibold text-ds-ink underline decoration-ds-accent decoration-2 underline-offset-4 disabled:opacity-60"
        onClick={() => start("pdf")}
      >
        {labels.pdf}
      </button>
      {format && note ? (
        <div className="basis-full rounded-[10px] border border-ds-border bg-ds-surface px-4 py-3" data-export-empty>
          <p className="text-[16px] leading-[1.6] text-ds-ink">{note}</p>
          <div className="mt-3 flex flex-wrap gap-4">
            <button type="button" className="ds-focus text-[16px] font-semibold text-ds-ink" onClick={() => setFormat(null)}>
              Keep writing
            </button>
            <a className="ds-focus text-[16px] font-semibold text-ds-ink underline decoration-ds-accent decoration-2 underline-offset-4" href={href(format)}>
              Continue anyway
            </a>
          </div>
        </div>
      ) : null}
    </>
  );
}