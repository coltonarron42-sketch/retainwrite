"use client";

import { useState } from "react";
import { DsButton } from "@/components/ui/ds-button";
import { pasteOffers, type ChatLogEntry, type PasteField, type PasteOffer } from "@/lib/coaching/chat-log";

const FIELD_LABEL: Record<PasteField, string> = {
  assignment: "Paste into the assignment",
  section: "Paste into this section",
  stance: "Paste into your note",
};

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * The conversation with Pau, on the page: scroll it, select it, copy a message.
 * Paste inserts only words the student spoke and then confirmed.
 */
export function ChatLog({
  entries,
  stage,
  onInsert,
  activeSectionKey,
  showPaste = true,
}: {
  entries: ChatLogEntry[];
  stage: 1 | 2;
  onInsert?: (offer: PasteOffer) => void;
  /** When set, only this section's latest Paste is shown. Null hides section Pastes. */
  activeSectionKey?: string | null;
  /** Ready and locked sections keep the log, without a Paste button. */
  showPaste?: boolean;
}) {
  const [copied, setCopied] = useState<string | null>(null);
  const offers = (() => {
    if (!showPaste) return [];
    const all = pasteOffers(entries, stage);
    if (activeSectionKey === undefined) return all;
    if (!activeSectionKey) {
      if (stage === 2) return [];
      return all.filter((offer) => offer.field !== "section");
    }
    return all.filter((offer) => offer.sectionKey === activeSectionKey).slice(-1);
  })();
  if (!entries.length) return null;
  return (
    <section className="mt-4" data-chat-log aria-label="Conversation with Pau">
      <h2 className="text-[13px] font-semibold uppercase tracking-wide text-ds-muted">Conversation with Pau</h2>
      <ol className="mt-2 max-h-80 space-y-3 overflow-y-auto select-text rounded-[10px] border border-ds-border bg-ds-surface p-3">
        {entries.map((entry) => {
          const offer = offers.find((item) => item.messageId === entry.id);
          return (
          <li key={entry.id} data-chat-message={entry.who} className="space-y-1">
            <div className="flex items-start justify-between gap-2">
              <p className={entry.who === "you" ? "text-[15px] leading-[1.6] text-ds-ink" : "text-[15px] leading-[1.6] text-ds-ink"}>
                <span className="mr-2 text-[12px] font-semibold uppercase tracking-wide text-ds-muted">{entry.who === "you" ? "You" : "Pau"}</span>
                {entry.text}
              </p>
              <button
                type="button"
                className="ds-focus shrink-0 text-[13px] font-semibold text-ds-ink underline underline-offset-4"
                data-copy-message
                onClick={() => {
                  void copyText(entry.text).then((ok) => setCopied(ok ? entry.id : null));
                }}
              >
                {copied === entry.id ? "Copied" : "Copy"}
              </button>
            </div>
            {offer && onInsert ? (
              <div data-paste-offer={offer.field}>
                <DsButton
                  type="button"
                  size="sm"
                  variant="secondary"
                  data-paste-insert
                  data-paste-section={offer.sectionKey ?? ""}
                  onClick={() => onInsert(offer)}
                >
                  {FIELD_LABEL[offer.field]}
                </DsButton>
              </div>
            ) : null}
          </li>
          );
        })}
      </ol>
    </section>
  );
}
