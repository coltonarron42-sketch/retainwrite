"use client";

import { useRef } from "react";
import { DsButton } from "@/components/ui/ds-button";
import { intakeSourceCheckDisplayLabel } from "@/lib/intake/source-check-label";
import { intakeSourceChecksNeedingPdf } from "@/lib/intake/source-check-copy";
import { normalizeIntakeSourceUrl } from "@/lib/intake/source-text-storage";
import type { IntakeSourceCheckEntry } from "@/lib/intake/source-check-types";

type Props = {
  entries: IntakeSourceCheckEntry[];
  busy?: boolean;
  onUpload: (url: string, file: File) => void | Promise<void>;
};

/** Per-source PDF upload controls after intake source check (not the assignment upload flow). */
export function IntakeSourcePdfUploads({ entries, busy, onUpload }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const pendingUrl = useRef<string | null>(null);
  const needs = [
    ...new Map(
      intakeSourceChecksNeedingPdf(entries).map((entry) => [normalizeIntakeSourceUrl(entry.url), entry]),
    ).values(),
  ];
  if (!needs.length) return null;

  return (
    <div className="flex flex-col gap-2 pt-2" data-intake-source-check>
      {needs.map((entry) => {
        const label = intakeSourceCheckDisplayLabel(entry);
        return (
          <DsButton
            key={entry.url}
            type="button"
            size="sm"
            variant="secondary"
            disabled={busy}
            data-intake-source-pdf-upload
            data-source-url={entry.url}
            onClick={() => {
              pendingUrl.current = entry.url;
              inputRef.current?.click();
            }}
          >
            {busy ? "Reading the file…" : `Upload PDF for "${label}"`}
          </DsButton>
        );
      })}
      <input
        ref={inputRef}
        type="file"
        className="hidden"
        accept=".pdf,application/pdf"
        onChange={(e) => {
          const file = e.target.files?.[0];
          const url = pendingUrl.current;
          e.target.value = "";
          pendingUrl.current = null;
          if (file && url) void onUpload(url, file);
        }}
      />
    </div>
  );
}