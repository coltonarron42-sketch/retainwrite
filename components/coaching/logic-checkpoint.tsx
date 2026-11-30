"use client";

import { DsButton } from "@/components/ui/ds-button";
import {
  LOGIC_ALERT_LABEL,
  LOGIC_CONTINUE,
  LOGIC_MODERATE_TITLE,
  LOGIC_OPENER,
  LOGIC_PASS,
  LOGIC_STRONG_DETAIL,
  LOGIC_STRONG_HEADLINE,
  LOGIC_TWEAK,
  LOGIC_WRITER,
  LOGIC_YES,
} from "@/lib/coaching/logicCheck";

type Props = {
  phase: "opener" | "pass" | "moderate" | "strong";
  reason?: string;
  claimQuote?: string;
  assignmentQuote?: string;
  questions?: string[];
  /** After Continue anyway: keep the card, hide its choices so Yes / Not yet stay the lock row. */
  settled?: boolean;
  onContinue: () => void;
  onChoice: (choice: "yes" | "tweak" | "keep" | "adjust" | "new_angle" | "revise" | "reframe" | "continued") => void;
};

export function LogicCheckpoint({
  phase,
  reason,
  claimQuote,
  assignmentQuote,
  questions = [],
  settled = false,
  onContinue,
  onChoice,
}: Props) {
  if (phase === "opener") {
    return (
      <section className="rounded-[12px] border border-ds-border bg-ds-surface p-4">
        <p className="font-medium text-ds-ink">{LOGIC_OPENER}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <DsButton type="button" onClick={() => onChoice("yes")}>
            {LOGIC_YES}
          </DsButton>
          <DsButton type="button" variant="secondary" onClick={() => onChoice("tweak")}>
            {LOGIC_TWEAK}
          </DsButton>
        </div>
      </section>
    );
  }

  if (phase === "pass") {
    return (
      <div className="space-y-3">
        <p className="text-sm font-medium text-ds-sage-ink">{LOGIC_PASS}</p>
        <DsButton type="button" onClick={onContinue}>
          Continue
        </DsButton>
      </div>
    );
  }

  if (phase === "moderate") {
    return (
      <section
        className="rounded-[12px] bg-ds-amber-wash p-4"
        role="status"
        data-logic-tier="moderate"
      >
        <p className="flex items-center gap-2 text-[13px] font-semibold uppercase tracking-[0.08em] text-ds-ink">
          <span
            aria-hidden="true"
            className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-ds-amber text-[11px] font-bold text-white"
          >
            !
          </span>
          {LOGIC_MODERATE_TITLE}
        </p>
        {reason ? <p className="mt-2 text-[16px] text-ds-ink">{reason}</p> : null}
        {questions.length ? (
          <ul className="mt-3 list-disc space-y-1 pl-5 text-[16px] text-ds-ink">
            {questions.slice(0, 2).map((question) => (
              <li key={question}>{question}</li>
            ))}
          </ul>
        ) : null}
        <p className="mt-3 text-[16px] font-medium text-ds-ink">{LOGIC_WRITER}</p>
        {settled ? null : <div className="mt-4 flex flex-wrap items-center gap-3" data-choice-row style={{ scrollMarginBottom: "calc(var(--rw-dock-h, 0px) + 16px)" }}>
          <DsButton
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => {
              onChoice("keep");
              onContinue();
            }}
          >
            Keep my angle
          </DsButton>
          <DsButton type="button" size="sm" variant="ghost" onClick={() => onChoice("adjust")}>
            Adjust it
          </DsButton>
          <DsButton type="button" size="sm" variant="ghost" onClick={() => onChoice("continued")}>
            {LOGIC_CONTINUE}
          </DsButton>
        </div>}
      </section>
    );
  }

  return (
    <section
      className="rounded-[12px] bg-ds-accent-wash p-4"
      style={{ borderLeft: "6px solid var(--ds-accent)" }}
      role="alert"
      aria-label={LOGIC_ALERT_LABEL}
      data-logic-tier="strong"
    >
      <p className="flex items-center gap-2 text-[13px] font-semibold uppercase tracking-[0.08em] text-ds-ink">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true" className="text-ds-accent">
          <path
            d="M12 3.5 2.8 20.5h18.4L12 3.5Z"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <path d="M12 10v5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          <circle cx="12" cy="17.5" r="1" fill="currentColor" />
        </svg>
        {LOGIC_ALERT_LABEL}
      </p>
      <h3 className="mt-2 font-display text-[20px] font-semibold leading-[1.2] text-ds-ink">{LOGIC_STRONG_HEADLINE}</h3>
      <p className="mt-2 text-[16px] text-ds-ink">{LOGIC_STRONG_DETAIL}</p>
      {reason ? <p className="mt-2 text-[16px] text-ds-ink">{reason}</p> : null}
      {claimQuote ? (
        <blockquote className="mt-3 rounded-[8px] bg-ds-surface px-4 py-3 text-[16px] text-ds-ink" data-logic-claim>
          <p className="text-[13px] font-semibold uppercase tracking-[0.08em] text-ds-muted">Your claim</p>
          <p className="mt-1">“{claimQuote}”</p>
        </blockquote>
      ) : null}
      {assignmentQuote ? (
        <blockquote className="mt-2 rounded-[8px] bg-ds-surface px-4 py-3 text-[16px] text-ds-ink" data-logic-assignment>
          <p className="text-[13px] font-semibold uppercase tracking-[0.08em] text-ds-muted">Your assignment asks</p>
          <p className="mt-1">“{assignmentQuote}”</p>
        </blockquote>
      ) : null}
      {questions.length ? (
        <ul className="mt-3 list-disc space-y-1 pl-5 text-[16px] text-ds-ink">
          {questions.slice(0, 2).map((question) => (
            <li key={question}>{question}</li>
          ))}
        </ul>
      ) : null}
      {settled ? null : (
      <>
      <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center" data-choice-row style={{ scrollMarginBottom: "calc(var(--rw-dock-h, 0px) + 16px)" }}>
        <DsButton type="button" className="w-full sm:w-auto" onClick={() => onChoice("revise")}>
          Revise my claim
        </DsButton>
        <DsButton type="button" variant="secondary" className="w-full sm:w-auto" onClick={() => onChoice("continued")}>
          {LOGIC_CONTINUE}
        </DsButton>
      </div>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2">
        <button
          type="button"
          className="ds-focus text-[16px] font-semibold text-ds-ink underline decoration-2 decoration-ds-accent underline-offset-4"
          onClick={() => onChoice("new_angle")}
        >
          Pick a new angle
        </button>
        <button
          type="button"
          className="ds-focus text-[16px] font-semibold text-ds-ink underline decoration-2 decoration-ds-accent underline-offset-4"
          onClick={() => onChoice("reframe")}
        >
          Reframe it
        </button>
      </div>
      </>
      )}
    </section>
  );
}
