"use client";

import { useState } from "react";
import { extractFileText } from "@/lib/assignment/client-extract";
import { persistField } from "@/lib/papers/persist";

/**
 * Optional earlier writing. Not a step and not a gate.
 * Skipping it does not block Begin coaching.
 */
export function PriorWriting({ paperId, demoMode }: { paperId: string; demoMode?: boolean }) {
  const [text, setText] = useState("");
  const [note, setNote] = useState<string | null>(null);

  async function keep(next: string) {
    setText(next);
    setNote(null);
    if (demoMode || !next.trim()) return;
    await persistField(paperId, { fieldKey: "prior_writing", text: next, submitted: true });
  }

  return (
    <details className="mt-4 rounded-[12px] border border-ds-border bg-ds-surface px-4 py-3" data-prior-writing>
      <summary className="cursor-pointer text-[16px] font-semibold text-ds-ink">
        Add a paper you wrote before (optional)
      </summary>
      <p className="mt-2 text-[13px] leading-[1.6] text-ds-muted">
        Paste it or add a PDF. Skip this if you don&apos;t have one.
      </p>
      <textarea
        className="mt-3 w-full rounded-[8px] border border-ds-border bg-ds-page px-3 py-2 text-[16px] leading-[1.6] text-ds-ink"
        rows={4}
        value={text}
        placeholder="Paste a previous paper, if you want."
        onChange={(event) => void keep(event.target.value)}
      />
      <label className="mt-3 block text-[13px] text-ds-muted">
        PDF or text file
        <input
          className="mt-1 block text-[16px] text-ds-ink"
          type="file"
          accept=".pdf,.docx,.txt,application/pdf,text/plain"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (!file) return;
            setNote("Reading…");
            void extractFileText(paperId, file)
              .then((result) => {
                if (!result.ok || !result.text.trim()) {
                  setNote("Couldn't read that file. You can paste it instead, or skip this.");
                  return;
                }
                void keep(result.text);
                setNote("Saved. You can leave this and keep going.");
              })
              .catch(() => setNote("Couldn't read that file. You can paste it instead, or skip this."));
          }}
        />
      </label>
      {note ? <p className="mt-2 text-[13px] text-ds-muted">{note}</p> : null}
    </details>
  );
}
