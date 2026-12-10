"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { emptySectionNote } from "@/lib/papers/student-paper";

type Format = "docx" | "pdf";

const FLOW_OFFER_COPY =
  "You changed a sentence since your last flow check. Run another quick check before you export, or skip and download now.";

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
  const router = useRouter();
  const [format, setFormat] = useState<Format | null>(null);
  const [flowOfferFormat, setFlowOfferFormat] = useState<Format | null>(null);
  const [checkingFlow, setCheckingFlow] = useState(false);
  const note = emptySectionNote(emptyTitles);
  const gradeQuery = withGrade ? "&withGrade=1" : "";
  const href = (next: Format) =>
    next === "docx"
      ? `/api/papers/${paperId}/export?format=docx${gradeQuery}`
      : `/api/papers/${paperId}/export?format=pdf${gradeQuery}`;

  function proceed(next: Format) {
    window.location.assign(href(next));
  }

  async function start(next: Format) {
    if (note) {
      setFormat(next);
      return;
    }
    setCheckingFlow(true);
    try {
      const res = await fetch(`/api/papers/${paperId}/export/flow-offer`);
      const data = (await res.json().catch(() => null)) as { offer?: boolean } | null;
      if (res.ok && data?.offer) {
        setFlowOfferFormat(next);
        return;
      }
    } catch {
      /* export anyway */
    } finally {
      setCheckingFlow(false);
    }
    proceed(next);
  }

  return (
    <>
      <button
        type="button"
        className="ds-focus text-[16px] font-semibold text-ds-ink underline decoration-ds-accent decoration-2 underline-offset-4 disabled:opacity-60"
        onClick={() => void start("docx")}
        disabled={checkingFlow}
      >
        {labels.docx}
      </button>
      <button
        type="button"
        className="ds-focus text-[16px] font-semibold text-ds-ink underline decoration-ds-accent decoration-2 underline-offset-4 disabled:opacity-60"
        onClick={() => void start("pdf")}
        disabled={checkingFlow}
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
      {flowOfferFormat ? (
        <div className="basis-full rounded-[10px] border border-ds-border bg-ds-surface px-4 py-3" data-export-flow-offer>
          <p className="text-[16px] leading-[1.6] text-ds-ink">{FLOW_OFFER_COPY}</p>
          <div className="mt-3 flex flex-wrap gap-4">
            <button
              type="button"
              className="ds-focus text-[16px] font-semibold text-ds-ink underline decoration-ds-accent decoration-2 underline-offset-4"
              data-export-flow-check
              onClick={() => router.push(`/app/papers/${paperId}/flow-checks`)}
            >
              Run a flow check
            </button>
            <button
              type="button"
              className="ds-focus text-[16px] font-semibold text-ds-ink"
              data-export-skip-flow
              onClick={() => {
                const next = flowOfferFormat;
                setFlowOfferFormat(null);
                proceed(next);
              }}
            >
              Skip and export
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}