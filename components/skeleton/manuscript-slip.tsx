"use client";

import type { SkeletonPauHandoff } from "@/lib/skeleton/pau-handoff";

export function ManuscriptSlip({
  handoff,
  onDismiss,
}: {
  handoff: SkeletonPauHandoff;
  onDismiss?: () => void;
}) {
  const label = `Skeleton · ${handoff.sectionTitle} · Sentence ${handoff.sentenceIndex + 1}`;
  return (
    <div
      className="rounded-[10px] border border-ds-sage/40 bg-ds-sage-wash/40 px-4 py-3 text-left"
      data-manuscript-slip
      data-skeleton-slip-section={handoff.sectionKey}
      data-skeleton-slip-index={handoff.sentenceIndex}
    >
      <div className="flex items-start justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-ds-sage-ink" data-manuscript-slip-label>
          {label}
        </p>
        {onDismiss ? (
          <button
            type="button"
            className="skel-hand-focus inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-ds-muted hover:bg-white/60"
            aria-label="Dismiss sentence focus"
            data-manuscript-slip-dismiss
            onClick={onDismiss}
          >
            ×
          </button>
        ) : null}
      </div>
      <p className="mt-2 font-display text-[16px] leading-[1.6] text-ds-ink" data-manuscript-slip-text>
        {handoff.sentenceText}
      </p>
    </div>
  );
}