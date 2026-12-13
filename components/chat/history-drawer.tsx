"use client";

import { useEffect, useState, type ReactNode } from "react";
import {
  INTAKE_PAST_KEY,
  intakeAnswersToPastLines,
  normalizePauLabel,
  readPastLines,
  type IntakeAnswerRecord,
  type PastLine,
} from "@/lib/chat/past-chat";

export {
  shortDirection,
  wordsForBlock,
  type SkeletonWords,
} from "@/lib/skeleton/sections";
export type { PastLine };

function applyStage1Heading(lines: PastLine[]): PastLine[] {
  return lines.map((entry, pos) => ({
    ...entry,
    heading: pos === 0 ? "Stage 1 · Getting started" : null,
  }));
}

export function useIntakePastLines(
  paperId: string | null | undefined,
  enabled = true,
): PastLine[] {
  const [historyLines, setHistoryLines] = useState<PastLine[]>([]);

  useEffect(() => {
    if (!enabled || !paperId) return;
    let active = true;
    void (async () => {
      try {
        const res = await fetch(`/api/papers/${paperId}/autosave`, { cache: "no-store" });
        const saved = res.ok ? await res.json() : null;
        const drafts = (saved?.drafts as { fieldKey?: string; text?: string }[] | undefined) ?? [];
        const match = drafts.filter((item) => item.fieldKey === INTAKE_PAST_KEY)[0];
        const parsed = readPastLines(match?.text);
        if (parsed.length > 0) {
          if (active) setHistoryLines(applyStage1Heading(parsed));
          return;
        }
        const ansRes = await fetch(`/api/papers/${paperId}/intake/answers`, { cache: "no-store" });
        const payload = ansRes.ok ? await ansRes.json() : { answers: [] };
        const rows = (payload as { answers?: IntakeAnswerRecord[] }).answers ?? [];
        if (active) setHistoryLines(intakeAnswersToPastLines(rows));
      } catch {
        // Ignore network errors for optional history drawer.
      }
    })();
    return () => {
      active = false;
    };
  }, [paperId, enabled]);

  return historyLines;
}

export function ChatHistoryDrawer({
  lines,
  onClose,
}: {
  lines: PastLine[];
  onClose: () => void;
}) {
  useEffect(() => {
    const handleKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") onClose();
    };
    globalThis.addEventListener("keydown", handleKey);
    return () => globalThis.removeEventListener("keydown", handleKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50">
      <button
        type="button"
        aria-label="Close Past chat"
        className="absolute inset-0 bg-black/30"
        onClick={onClose}
      />
      <section
        role="dialog"
        aria-modal="true"
        aria-label="Past chat"
        data-past-chat=""
        className="absolute inset-x-0 bottom-0 flex max-h-[85vh] flex-col rounded-t-[16px] border border-ds-border bg-ds-surface shadow-ds-card md:inset-x-auto md:left-1/2 md:top-[8vh] md:bottom-auto md:max-h-[84vh] md:w-[680px] md:-translate-x-1/2 md:rounded-[10px]"
      >
        <div className="flex items-center justify-between gap-2 border-b border-ds-border py-3 px-5">
          <h2 className="font-display text-[18px] font-semibold text-ds-ink">Past chat</h2>
          <button
            type="button"
            className="ds-focus rounded px-2 py-1 text-[14px] font-semibold text-ds-ink underline underline-offset-4"
            onClick={onClose}
          >
            Close
          </button>
        </div>
        <div className="overflow-y-auto px-5 py-4">
          {lines.length > 0 ? (
            <ol
              className="space-y-3"
              aria-label="Earlier conversation, read-only"
            >
              {lines.map((entry, pos) => (
                <li key={pos}>
                  {entry.heading ? (
                    <p className="mb-1 mt-3 text-[12px] font-semibold uppercase tracking-wide text-ds-muted">
                      {entry.heading}
                    </p>
                  ) : null}
                  <p
                    className={
                      entry.who === "pau"
                        ? "leading-[1.6] text-[15px] text-ds-ink"
                        : "ml-8 rounded-[10px] bg-ds-page py-2 px-3 text-[15px] leading-[1.6] text-ds-ink"
                    }
                  >
                    <span className="sr-only">{entry.who === "pau" ? "Pau: " : "You: "}</span>
                    {entry.who === "pick"
                      ? `Picked: ${entry.text.replace(/^\s*picked:\s*/i, "")}`
                      : entry.who === "pau"
                        ? normalizePauLabel(entry.text)
                        : entry.text}
                  </p>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-ds-muted text-[15px]">Nothing here yet.</p>
          )}
        </div>
      </section>
    </div>
  );
}

export function ChatToolsBar({
  onPast,
  hasPast,
  menu,
}: {
  onSkeleton?: () => void;
  onPast: () => void;
  hasPast: boolean;
  menu?: ReactNode;
}) {
  if (!menu && !hasPast) return null;
  return (
    <div
      className="mt-2 flex flex-wrap items-start gap-2"
      data-focus-bar
    >
      {hasPast ? (
        <button
          type="button"
          className="ds-focus rounded-full border border-ds-border px-3 py-1 text-[13px] font-semibold text-ds-ink"
          data-past-chat-open
          onClick={onPast}
        >
          Past chat
        </button>
      ) : null}
      {menu ? (
        <details
          className="w-full sm:w-auto"
          data-section-tools
        >
          <summary
            className="ds-focus inline-block cursor-pointer rounded-full border border-ds-border px-3 py-1 text-[13px] font-semibold text-ds-ink"
          >
            Section tools
          </summary>
          <div className="mt-2 rounded-ds border border-ds-border p-3 bg-ds-surface">
            {menu}
          </div>
        </details>
      ) : null}
    </div>
  );
}
