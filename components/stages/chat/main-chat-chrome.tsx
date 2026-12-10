"use client";

import type { ReactNode } from "react";
import { PauScholarIcon } from "@/components/coach/pau-scholar-icon";

export function PinnedAssignmentCard({
  title,
  subtitle,
}: {
  title: string;
  subtitle: string;
}) {
  return (
    <div
      className="flex h-[46px] items-center gap-2 rounded-[4px_10px_10px_4px] border border-ds-border border-l-[3px] border-l-ds-accent bg-white px-3"
      data-pinned-assignment-card
    >
      <svg
        className="shrink-0 text-ds-ink"
        width="19"
        height="19"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
      >
        <rect x="8" y="2.5" width="8" height="4" rx="1" />
        <path d="M16 4.5h2a2 2 0 0 1 2 2V20a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6.5a2 2 0 0 1 2-2h2M8 12h8M8 16h5" />
      </svg>
      <span className="min-w-0 flex-1">
        <b className="block truncate text-[13.5px] font-semibold leading-[1.2] text-ds-ink">{title}</b>
        <small className="block text-[12px] text-ds-muted">{subtitle}</small>
      </span>
    </div>
  );
}

/** Thin section progress segments (main chat v3). */
export function SectionProgressRule({
  total,
  currentIndex,
  partialNext,
}: {
  total: number;
  currentIndex: number;
  /** First segment after current shows partial fill (in-progress section). */
  partialNext?: boolean;
}) {
  if (total < 1) return null;
  return (
    <div className="flex gap-1" data-section-progress-rule aria-hidden>
      {Array.from({ length: total }, (_, i) => {
        let className = "h-[3px] flex-1 rounded-[2px] bg-ds-border";
        if (i < currentIndex) className = "h-[3px] flex-1 rounded-[2px] bg-ds-accent";
        else if (i === currentIndex) {
          className = partialNext
            ? "h-[3px] flex-1 rounded-[2px] bg-gradient-to-r from-ds-accent from-45% to-ds-border to-45%"
            : "h-[3px] flex-1 rounded-[2px] bg-ds-accent";
        }
        return <span key={i} className={className} />;
      })}
    </div>
  );
}

export function SessionSectionPill({
  sectionTitle,
  index,
  total,
}: {
  sectionTitle: string;
  index: number;
  total: number;
}) {
  return (
    <span
      className="inline-flex h-10 items-center gap-2 rounded-full border border-ds-border bg-white px-2.5 text-[15px] font-semibold text-ds-ink"
      data-session-section-pill
    >
      <PauScholarIcon size={22} face="dark" />
      {sectionTitle}{" "}
      <small className="text-[13px] font-normal text-ds-muted">
        {index + 1} of {total}
      </small>
    </span>
  );
}

/** Extra scroll room so the last thread row (e.g. Pau grade offers) clears the fixed composer. */
export const MAIN_CHAT_THREAD_COMPOSER_PAD = "pb-[max(1.5rem,var(--rw-dock-h,7rem))]";

export function MainChatThread({ children }: { children: ReactNode }) {
  return (
    <div
      className={`space-y-3 [mask-image:linear-gradient(transparent,#000_16px)] ${MAIN_CHAT_THREAD_COMPOSER_PAD}`}
      data-main-chat-thread
      data-main-chat-composer-pad
      role="log"
    >
      {children}
    </div>
  );
}