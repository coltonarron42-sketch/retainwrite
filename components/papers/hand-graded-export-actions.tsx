"use client";

/** Downloads the stored hand-graded deliverable (separate from the clean submission export). */
export function HandGradedExportActions({
  paperId,
  labels = { docx: "Graded Word", pdf: "Graded PDF" },
}: {
  paperId: string;
  labels?: { docx: string; pdf: string };
}) {
  const pdfHref = `/api/papers/${paperId}/pau-grade/hand-export?format=pdf`;
  const docxHref = `/api/papers/${paperId}/pau-grade/hand-export?format=docx`;
  return (
    <div className="flex flex-wrap gap-4" data-paper-hand-export>
      <a
        href={docxHref}
        className="ds-focus text-[16px] font-semibold text-ds-ink underline decoration-ds-accent decoration-2 underline-offset-4"
        data-hand-export-docx
      >
        {labels.docx}
      </a>
      <a
        href={pdfHref}
        className="ds-focus text-[16px] font-semibold text-ds-ink underline decoration-ds-accent decoration-2 underline-offset-4"
        data-hand-export-pdf
      >
        {labels.pdf}
      </a>
    </div>
  );
}