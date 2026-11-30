"use client";

// SOP: coaching only. The first Stage 2 frame: the roadmap, then one confirm.

import { useEffect, useState } from "react";
import { resolveRoadmapEdit, type RoadmapRow } from "@/lib/stages/stage2-roadmap";

type Props = {
  proposed: boolean;
  lines: string[];
  rows: RoadmapRow[];
  busy?: boolean;
  doneTitles?: string[];
  onConfirm: (rows: RoadmapRow[]) => void | Promise<void>;
  /** Save a rename without leaving the roadmap. This looks right is the only confirm. */
  onRevise?: (rows: RoadmapRow[]) => void | Promise<void>;
};

export function Stage2Roadmap({ proposed, lines, rows, busy, doneTitles = [], onConfirm, onRevise }: Props) {
  const [list, setList] = useState(rows);
  const [draft, setDraft] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const rowKey = rows.map((row) => `${row.key}:${row.title}`).join("|");
  const jobKey = rows.map((row) => row.job).join("|");
  useEffect(() => {
    setList((current) => {
      const sameTitles =
        current.length === rows.length && current.every((row, index) => row.title === rows[index]?.title);
      if (!sameTitles) return rows;
      return current.map((row, index) => ({ ...row, job: rows[index]!.job, estimate: rows[index]!.estimate }));
    });
    // A saved job updates the line. An unsaved title edit stays until the parent catches up.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rowKey, jobKey]);

  function applyEdit(next: RoadmapRow[] | null, confirm: boolean) {
    if (!next?.length) {
      setNote("Name the sections in the order you want, and I'll update the roadmap.");
      return;
    }
    setList(next);
    setDraft("");
    setNote(null);
    if (confirm) void onConfirm(next);
    else void onRevise?.(next);
  }

  function adjust() {
    applyEdit(resolveRoadmapEdit(list, draft), false);
  }

  return (
    <div className="mx-auto max-w-[680px]" data-stage2-roadmap data-roadmap-proposed={proposed ? "yes" : "no"}>
      {lines.slice(0, 1).map((line) => (
        <p key={line} className="text-[16px] leading-[1.6] text-ds-ink">
          {line}
        </p>
      ))}
      <ol className="mt-4 space-y-3">
        {list.map((row, index) => (
          <li key={`${row.key}-${index}`} data-roadmap-section={row.key} className="text-[16px] leading-[1.6] text-ds-ink">
            <span className="font-semibold">{index + 1}. {row.title}.</span> {row.job}
            {doneTitles.some((title) => title.toLowerCase() === row.title.toLowerCase()) ? <span data-roadmap-done> Done.</span> : null}
            {row.estimate ? <span className="text-ds-muted"> {row.estimate}.</span> : null}
          </li>
        ))}
      </ol>
      <p className="mt-4 text-[16px] leading-[1.6] text-ds-ink">
        Does this order work? You can rename or reorder anything the assignment allows.
      </p>
      {note ? <p className="mt-2 text-[14px] text-ds-muted">{note}</p> : null}
      {list.length ? (
        <div className="mt-4 flex flex-wrap gap-3">
          <button
            type="button"
            className="ds-btn-primary"
            data-roadmap-confirm
            disabled={busy}
            onClick={() => applyEdit(resolveRoadmapEdit(list, ""), true)}
          >
            This looks right
          </button>
        </div>
      ) : null}
      <label className="mt-4 block text-[14px] text-ds-muted">
        Rename or reorder
        <textarea
          className="mt-1 w-full rounded-[8px] border border-ds-border bg-ds-page px-3 py-2 text-[16px] text-ds-ink"
          rows={2}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
        />
      </label>
      <button type="button" className="mt-2 text-[15px] font-semibold text-ds-ink" onClick={adjust}>
        Update the roadmap
      </button>
    </div>
  );
}
