"use client";

import { useState, type RefObject } from "react";
import { composerDockClearanceStyle } from "@/lib/chat/composer-dock-metrics";
import type { PauGradeCriterionResult, PauGradeSnapshot } from "@/lib/pau-grade/types";
import { dedupeCriteriaByNameForDisplay } from "@/lib/pau-grade/dedupe-rubric-criteria";
import {
  PAU_GRADE_ESTIMATED_DISCLAIMER,
  PAU_GRADE_UNCHANGED_MESSAGE,
} from "@/lib/pau-grade/regrade-messages";

export function PauGradeReportCard({
  snapshot,
  outOfDate,
  grading,
  unchangedOffer,
  unchangedOfferRef,
  onRegrade,
  onContinueAnyway,
  onDismissUnchanged,
  theme = "light",
  readOnly = false,
  criteriaExpandedByDefault = false,
  showAssignmentRubricDisclaimer = true,
  rubricDisclaimer,
}: {
  snapshot: PauGradeSnapshot;
  outOfDate?: boolean;
  grading?: boolean;
  unchangedOffer?: boolean;
  unchangedOfferRef?: RefObject<HTMLDivElement | null>;
  onRegrade?: () => void;
  onContinueAnyway?: () => void;
  onDismissUnchanged?: () => void;
  theme?: "light" | "nightLibrary";
  readOnly?: boolean;
  /** When true, criterion rows start open (checker result view). */
  criteriaExpandedByDefault?: boolean;
  /** When false, hide the assignment-sheet rubric disclaimer (checker without a rubric). */
  showAssignmentRubricDisclaimer?: boolean;
  /** Override disclaimer copy (e.g. checker-import papers). */
  rubricDisclaimer?: string;
}) {
  const criteria = dedupeCriteriaByNameForDisplay(snapshot.criteria ?? []);
  const letter = snapshot.letterGrade;
  const night = theme === "nightLibrary";

  return (
    <article
      className={
        night
          ? "mx-auto w-full max-w-[420px] rounded-2xl border border-[#3d4d68] bg-[#141a26] p-4 shadow-[0_16px_40px_rgba(0,0,0,0.35)]"
          : "mx-auto w-full max-w-[420px] rounded-2xl border border-[#2d5a3d] bg-[#f4faf3] p-4 shadow-sm"
      }
      data-pau-grade-report-card
      data-pau-grade-theme={theme}
      style={composerDockClearanceStyle()}
    >
      <p
        className={
          night
            ? "text-[11px] font-semibold uppercase tracking-[0.12em] text-[#8fb89a]"
            : "text-[11px] font-semibold uppercase tracking-[0.12em] text-[#2d5a3d]"
        }
      >
        Estimated grade
      </p>
      <div className="mt-2 flex flex-wrap items-end gap-3">
        {letter ? (
          <span
            className={`font-display text-[56px] font-semibold leading-none ${night ? "text-[#c9e4c5]" : "text-[#2d5a3d]"}`}
            data-pau-grade-letter
          >
            {letter}
          </span>
        ) : null}
        <span
          className={`font-display text-[40px] font-semibold leading-none ${night ? "text-[#f0ebe3]" : "text-ds-ink"}`}
          data-pau-grade-percent
        >
          {snapshot.totalPercent}%
        </span>
        {outOfDate ? (
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[12px] font-semibold text-amber-900" data-pau-grade-out-of-date>
            Out of date
          </span>
        ) : null}
      </div>
      {showAssignmentRubricDisclaimer ? (
        <p
          className={`mt-2 text-[13px] leading-snug ${night ? "text-[#b8c4d8]" : "text-ds-muted"}`}
          data-pau-grade-disclaimer
        >
          {rubricDisclaimer ?? PAU_GRADE_ESTIMATED_DISCLAIMER}
        </p>
      ) : null}
      {snapshot.basisScoringNote ? (
        <p className={`mt-2 text-[13px] ${night ? "text-[#b8c4d8]" : "text-ds-muted"}`} data-pau-grade-basis-note>
          {snapshot.basisScoringNote}
        </p>
      ) : null}
      {snapshot.openSectionTitles?.length ? (
        <p className="mt-2 text-[13px] text-[#1F4FA3]" data-pau-grade-open-sections>
          Still open: {snapshot.openSectionTitles.join(", ")}.
        </p>
      ) : null}
      {criteria.length ? (
        <ul className="mt-4 space-y-2" data-pau-grade-criteria>
          {criteria.map((row) => (
            <CriterionRow
              key={row.name}
              row={row}
              theme={theme}
              defaultExpanded={criteriaExpandedByDefault}
            />
          ))}
        </ul>
      ) : null}
      {!readOnly ? (
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            className="rounded-[18px] border border-[#2d5a3d] bg-white px-4 py-2 text-[14px] font-semibold text-[#2d5a3d]"
            data-pau-grade-regrade
            disabled={grading}
            onClick={onRegrade}
          >
            {outOfDate ? "Update grade" : "Regrade"}
          </button>
        </div>
      ) : null}
      {unchangedOffer ? (
        <div
          ref={unchangedOfferRef}
          className="mt-4 rounded-lg border border-ds-border bg-white px-3 py-3 text-sm text-ds-ink"
          data-pau-grade-unchanged
          style={composerDockClearanceStyle()}
        >
          <p>{PAU_GRADE_UNCHANGED_MESSAGE}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              className="font-semibold text-ds-accent underline"
              data-pau-grade-continue-anyway
              onClick={onContinueAnyway}
            >
              Continue anyway
            </button>
            <button type="button" className="text-ds-muted" onClick={onDismissUnchanged}>
              Keep this grade
            </button>
          </div>
        </div>
      ) : null}
    </article>
  );
}

function CriterionRow({
  row,
  theme = "light",
  defaultExpanded = false,
}: {
  row: PauGradeCriterionResult;
  theme?: "light" | "nightLibrary";
  defaultExpanded?: boolean;
}) {
  const [open, setOpen] = useState(defaultExpanded);
  const night = theme === "nightLibrary";
  const label =
    row.highlight === "strength"
      ? "Strength"
      : row.highlight === "biggest_opportunity"
        ? "Biggest opportunity"
        : null;
  return (
    <li
      className={
        night
          ? "rounded-xl border border-[#2a3448] bg-[#101828]"
          : "rounded-xl border border-[#c5dcc0] bg-white"
      }
      data-pau-grade-criterion={row.name}
    >
      <button
        type="button"
        className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="min-w-0">
          <span className={`block text-[14px] font-semibold ${night ? "text-[#f0ebe3]" : "text-ds-ink"}`}>{row.name}</span>
          {label ? (
            <span
              className={`mt-0.5 block text-[11px] font-semibold uppercase tracking-wide ${night ? "text-[#8fb89a]" : "text-[#2d5a3d]"}`}
              data-pau-grade-highlight={row.highlight}
            >
              {label}
            </span>
          ) : null}
        </span>
        <span className={`shrink-0 text-[14px] font-semibold ${night ? "text-[#e9e4da]" : "text-ds-ink"}`}>
          {row.scorePercent}%
        </span>
      </button>
      {open ? (
        <div
          className={`space-y-2 border-t px-3 py-2.5 text-[13px] leading-snug ${night ? "border-[#2a3448] text-[#b0bccf]" : "border-[#e8f0e6] text-ds-muted"}`}
        >
          <p>
            <span className={`font-semibold ${night ? "text-[#e9e4da]" : "text-ds-ink"}`}>What works: </span>
            {row.works}
          </p>
          {row.missing.trim() ? (
            <p>
              <span className={`font-semibold ${night ? "text-[#e9e4da]" : "text-ds-ink"}`}>What&apos;s missing: </span>
              {row.missing}
            </p>
          ) : null}
          <p>
            <span className={`font-semibold ${night ? "text-[#e9e4da]" : "text-ds-ink"}`}>Where: </span>
            {row.where}
          </p>
          <p>
            <span className={`font-semibold ${night ? "text-[#e9e4da]" : "text-ds-ink"}`}>Why: </span>
            {row.why}
          </p>
        </div>
      ) : null}
    </li>
  );
}