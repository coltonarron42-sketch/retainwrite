"use client";

import { useRef, useState } from "react";
import { DsButton } from "@/components/ui/ds-button";
import { canPlaySummaryAudio, SUMMARY_AUDIO_PATH } from "@/lib/coaching/summaryAudio";

const HOW_I_WILL_USE = "How I'll use this";
const LEAD_DROPPED = "We couldn't verify this lead, so we dropped it.";
const LISTEN_SUMMARY = "Listen";
const SHOW_MORE_LEADS = "Show me 3–5 more";
import type { SourceSummaryCard } from "@/lib/coaching/sourceSummary";
import { studentUseOk } from "@/lib/coaching/sourceSummary";

type Props = {
  card: SourceSummaryCard | null;
  dropped?: boolean;
  voiceOn?: boolean;
  studentUse: string;
  onStudentUse: (text: string) => void;
  onUseSource?: () => void;
  onNotForMe?: () => void;
  onShowMore?: () => void;
  onPasteLink?: (url: string) => void;
};

export function SourceSummaryCardView({
  card,
  dropped,
  voiceOn,
  studentUse,
  onStudentUse,
  onUseSource,
  onNotForMe,
  onShowMore,
  onPasteLink,
}: Props) {
  const [playing, setPlaying] = useState(false);
  const [link, setLink] = useState("");
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const canListen = Boolean(card && (voiceOn ?? true) && canPlaySummaryAudio({ spokenScript: card.spokenScript, excerpt: card.excerpt, voiceOn }));

  async function listen() {
    if (!card || !canListen) return;
    setPlaying(true);
    try {
      const res = await fetch(SUMMARY_AUDIO_PATH, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: card.spokenScript }),
      });
      if (!res.ok) return;
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audioRef.current = audio;
      audio.onended = () => {
        setPlaying(false);
        URL.revokeObjectURL(url);
      };
      await audio.play();
    } catch {
      setPlaying(false);
    }
  }

  if (dropped || !card) {
    return (
      <div className="space-y-3 rounded-[10px] border border-ds-border bg-ds-surface p-4" data-source-dropped>
        <p className="text-[16px] text-ds-ink">{LEAD_DROPPED}</p>
        <div className="flex flex-wrap gap-2">
          {onShowMore ? (
            <DsButton type="button" size="sm" variant="secondary" onClick={onShowMore}>
              {SHOW_MORE_LEADS}
            </DsButton>
          ) : null}
        </div>
        {onPasteLink ? (
          <form
            className="mt-2 space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (link.trim()) onPasteLink(link.trim());
            }}
          >
            <label className="block text-[15px] text-ds-muted" htmlFor="paste-source-link">
              I have it — paste a link
            </label>
            <input
              id="paste-source-link"
              type="url"
              value={link}
              onChange={(e) => setLink(e.target.value)}
              className="ds-focus w-full rounded-[8px] border border-ds-border bg-ds-surface px-3 py-2 text-[16px] text-ds-ink"
              placeholder="https://"
            />
            <DsButton type="submit" size="sm" variant="secondary">
              Use this link
            </DsButton>
          </form>
        ) : null}
      </div>
    );
  }

  const useCheck = studentUseOk(studentUse);

  return (
    <article className="space-y-3 rounded-[10px] border border-ds-border bg-ds-surface p-4" data-source-card>
      <header className="flex flex-wrap items-start justify-between gap-2">
        <p className="font-medium text-ds-ink">{card.location || "Source"}</p>
        <span className="text-[13px] font-semibold uppercase tracking-[0.08em] text-ds-sage-ink">
          {card.isCitable ? "Verified" : "To verify"}
        </span>
      </header>
      <blockquote className="rounded-[8px] bg-ds-page px-4 py-3 text-[16px] text-ds-ink" data-source-excerpt>
        <p>“{card.excerpt}”</p>
        {card.location ? <p className="mt-1 text-[13px] text-ds-faint">— {card.location}</p> : null}
      </blockquote>
      <p className="text-[16px] leading-[1.6] text-ds-ink">{card.summaryWritten}</p>
      {canListen ? (
        <DsButton type="button" size="sm" variant="ghost" onClick={() => void listen()} disabled={playing} aria-busy={playing}>
          {playing ? "Playing…" : LISTEN_SUMMARY}
        </DsButton>
      ) : null}
      <p className="text-[16px] text-ds-ink">{card.retrievalQuestion}</p>
      <label className="block text-[15px] font-medium text-ds-ink" htmlFor="how-ill-use">
        {HOW_I_WILL_USE} (your words)
      </label>
      <textarea
        id="how-ill-use"
        value={studentUse}
        onChange={(e) => onStudentUse(e.target.value)}
        rows={3}
        className="ds-focus w-full rounded-[8px] border border-ds-border bg-ds-surface px-3 py-2 text-[16px] text-ds-ink"
      />
      {!useCheck.ok && studentUse.trim() ? (
        <p className="text-[13px] text-ds-muted">
          {useCheck.reason === "pasted" ? "Type this in your own words." : useCheck.reason === "too long" ? "Keep it to one short sentence." : "Try saying how you'll use this, in your words."}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {onUseSource ? (
          <DsButton type="button" size="sm" onClick={onUseSource}>
            Use this source
          </DsButton>
        ) : null}
        {onNotForMe ? (
          <DsButton type="button" size="sm" variant="secondary" onClick={onNotForMe}>
            Not for me
          </DsButton>
        ) : null}
      </div>
    </article>
  );
}
