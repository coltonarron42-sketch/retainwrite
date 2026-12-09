"use client";

/**
 * Pattern 1: one Stage 1 summary card (Sections / Length / Citation style)
 * plus a single Begin coaching button. Facts come only from the stored card.
 * SOP: coaching only, never generate submission text.
 */
import { useEffect, useRef } from "react";
import { DsButton } from "@/components/ui/ds-button";
import { dsCard, dsEyebrow } from "@/lib/ds/classes";
import { BEGIN_COACHING } from "@/lib/stage1/chat-copy";
import {
  NOT_STATED,
  SUMMARY_CARD_EYEBROW,
  summaryCardFacts,
} from "@/lib/stage1/summary-card";
import type { AssignmentRequirements } from "@/lib/assignment/schema";
import type { IntakeSourceCheckEntry } from "@/lib/intake/source-check-types";

type Props = {
  requirements: AssignmentRequirements;
  sheetText?: string;
  /** Sections the student named in chat, when the sheet left Sections blank. */
  namedSections?: string[] | null;
  intakeSourceChecks?: IntakeSourceCheckEntry[];
  onConfirm: () => void;
  confirming?: boolean;
  confirmLabel?: string;
};

export function AssignmentSummaryCard({
  requirements,
  sheetText,
  namedSections,
  intakeSourceChecks,
  onConfirm,
  confirming,
  confirmLabel = BEGIN_COACHING,
}: Props) {
  const facts = summaryCardFacts(requirements, sheetText ?? "", namedSections, intakeSourceChecks);
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const el = btn.current;
    if (!el) return;
    const id = window.setTimeout(() => {
      el.scrollIntoView({ block: "center", inline: "nearest", behavior: "smooth" });
    }, 0);
    return () => window.clearTimeout(id);
  }, [facts.sections.length, facts.length, facts.citation]);

  return (
    <div className="mt-4" data-assignment-summary>
      <div className={`${dsCard} overflow-hidden`}>
        <div className="px-6 py-5 md:px-8 md:py-6">
          <p className={dsEyebrow}>{SUMMARY_CARD_EYEBROW}</p>
          {facts.title ? (
            <h2 className="mt-2 font-display text-[24px] font-semibold leading-[1.2] text-ds-ink">{facts.title}</h2>
          ) : (
            <h2 className="mt-2 font-display text-[24px] font-semibold leading-[1.2] text-ds-muted">{NOT_STATED}</h2>
          )}
        </div>
        <div className="grid border-t border-ds-border md:grid-cols-3">
          <div className="border-b border-ds-border px-6 py-5 md:border-b-0 md:border-r md:px-8">
            <p className={dsEyebrow}>Sections</p>
            {facts.sections.length ? (
              <ol className="mt-3 space-y-2">
                {facts.sections.map((s, i) => (
                  <li key={s.key} className="flex items-start gap-3 text-[16px] leading-[1.4] text-ds-ink">
                    <span className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[color:var(--ds-page)] font-display text-[13px] text-ds-muted">
                      {i + 1}
                    </span>
                    <span className="pt-0.5 text-[16px] leading-[1.4] text-ds-ink">{s.title}</span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="mt-3 text-[16px] text-ds-muted">{NOT_STATED}</p>
            )}
          </div>
          <div className="border-b border-ds-border px-6 py-5 md:border-b-0 md:border-r md:px-8">
            <p className={dsEyebrow}>Length</p>
            {facts.length ? (
              <>
                <p className="mt-3 font-display text-[24px] font-semibold leading-[1.2] text-ds-ink">{facts.length}</p>
                {facts.lengthCaption ? <p className="mt-1 text-[13px] leading-[1.5] text-ds-faint">{facts.lengthCaption}</p> : null}
              </>
            ) : (
              <p className="mt-3 text-[16px] text-ds-muted">{NOT_STATED}</p>
            )}
            {facts.spacing ? <p className="mt-1 text-[16px] leading-[1.4] text-ds-ink" data-assignment-spacing>{facts.spacing}</p> : null}
          </div>
          <div className="px-6 py-5 md:px-8">
            <p className={dsEyebrow}>Citation style</p>
            {facts.citation ? (
              <>
                <p className="mt-3 font-display text-[24px] font-semibold leading-[1.2] text-ds-ink">{facts.citation}</p>
                {facts.citationNote ? <p className="mt-1 text-[13px] leading-[1.5] text-ds-faint">{facts.citationNote}</p> : null}
              </>
            ) : (
              <p className="mt-3 text-[16px] text-ds-muted">{NOT_STATED}</p>
            )}
          </div>
        </div>
        {facts.due || facts.titlePage || facts.rubricCount ? (
          <div className="flex flex-wrap gap-x-6 gap-y-2 border-t border-ds-border bg-[color:var(--ds-page)] px-6 py-3 text-[13px] leading-[1.5] text-ds-muted md:px-8">
            {facts.due ? (
              <p>
                Due <span className="font-semibold text-ds-ink">{facts.due}</span>
              </p>
            ) : null}
            {facts.titlePage ? (
              <p>
                Title page <span className="font-semibold text-ds-ink">{facts.titlePage === "required" ? "Required" : "Not required"}</span>
              </p>
            ) : null}
            {facts.rubricCount ? (
              <p>
                Rubric <span className="font-semibold text-ds-ink">{facts.rubricCount} {facts.rubricCount === 1 ? "criterion" : "criteria"}</span>
              </p>
            ) : null}
          </div>
        ) : null}
        {facts.sources.length ? (
          <div className="border-t border-ds-border px-6 py-5 md:px-8">
            <p className={dsEyebrow}>Saved sources</p>
            <ul className="mt-3 space-y-3 text-[15px] leading-[1.45] text-ds-ink">
              {facts.sources.map((src) => (
                <li key={src.title} data-assignment-source>
                  <p className="font-medium">{src.title}</p>
                  <p className="mt-0.5 text-ds-muted">
                    {[src.author, src.year].filter(Boolean).join(", ") || NOT_STATED}
                    {src.url ? (
                      <>
                        {" · "}
                        <span className="break-all">{src.url}</span>
                      </>
                    ) : null}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
      <div className="flex justify-center pb-24 pt-6" data-begin-coaching-wrap>
        <DsButton
          ref={btn}
          type="button"
          size="default"
          variant="primary"
          disabled={confirming}
          data-begin-coaching
          className="min-w-[220px] scroll-mt-24"
          onClick={() => onConfirm()}
        >
          {confirming ? "Starting…" : confirmLabel}
        </DsButton>
      </div>
    </div>
  );
}
