"use client";

import { PauPauGroup } from "@/components/stages/stage1/chat-bubbles";
import { ExportActions } from "@/components/papers/export-actions";
import { HandGradedExportActions } from "@/components/papers/hand-graded-export-actions";
import { composerDockClearanceStyle } from "@/lib/chat/composer-dock-metrics";
import type { PauGradeImproveStop } from "@/lib/pau-grade/improve-walk-stops";

export const PAU_GRADE_IMPROVE_OFFER =
  "Want to improve your score? We can walk through the biggest gaps one section at a time.";

export const PAU_GRADE_IMPROVE_END_PROMPT = "Want to see your updated grade?";

export function PauGradeImproveOffer({
  onYes,
  onExport,
  paperId,
  emptyTitles,
}: {
  onYes: () => void;
  onExport: () => void;
  paperId: string;
  emptyTitles: string[];
}) {
  return (
    <div
      className="mt-4 rounded-lg border border-[#c5dcc0] bg-white px-4 py-3 text-sm text-ds-ink"
      data-pau-grade-improve-offer
      style={composerDockClearanceStyle()}
    >
      <p>{PAU_GRADE_IMPROVE_OFFER}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          className="rounded-[18px] border border-[#2d5a3d] bg-[#2d5a3d] px-4 py-2 text-[14px] font-semibold text-white"
          data-pau-grade-improve-yes
          onClick={onYes}
        >
          Yes, let&apos;s improve it
        </button>
        <button
          type="button"
          className="rounded-[18px] border border-ds-border bg-white px-4 py-2 text-[14px] font-semibold text-ds-ink"
          data-pau-grade-improve-export
          onClick={onExport}
        >
          Ok, let&apos;s export
        </button>
      </div>
      <div className="mt-3" data-pau-grade-improve-export-actions>
        <ExportActions paperId={paperId} emptyTitles={emptyTitles} labels={{ docx: "Word", pdf: "PDF" }} />
        <HandGradedExportActions paperId={paperId} labels={{ docx: "Graded Word", pdf: "Graded PDF" }} />
      </div>
    </div>
  );
}

export function PauGradeImproveStopPanel({
  stop,
  stopIndex,
  stopTotal,
  paperId,
  emptyTitles,
  onSkip,
  onNext,
  onStopExport,
}: {
  stop: PauGradeImproveStop;
  stopIndex: number;
  stopTotal: number;
  paperId: string;
  emptyTitles: string[];
  onSkip: () => void;
  onNext: () => void;
  onStopExport: () => void;
}) {
  return (
    <div className="mt-4 space-y-3" data-pau-grade-improve-stop style={composerDockClearanceStyle()}>
      <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-ds-muted" data-pau-grade-improve-progress>
        Improve stop {stopIndex + 1} of {stopTotal} · {stop.sectionTitle}
      </p>
      <PauPauGroup bubbles={[`${stop.criterionName}: ${stop.gapSummary}`, stop.whyItMatters]} />
      <p className="text-sm text-ds-muted" data-pau-grade-improve-structure>
        {stop.structureNote}
      </p>
      {stop.leadIn ? <p className="text-sm text-ds-muted">{stop.leadIn}</p> : null}
      <p
        className={`text-sm text-ds-muted ${stop.exampleProtected ? "select-none" : ""}`}
        data-pau-grade-improve-example
        data-flow-example-protected={stop.exampleProtected ? "true" : undefined}
        onCopy={stop.exampleProtected ? (event) => event.preventDefault() : undefined}
        onCut={stop.exampleProtected ? (event) => event.preventDefault() : undefined}
        onContextMenu={stop.exampleProtected ? (event) => event.preventDefault() : undefined}
      >
        {stop.exampleSentence}
      </p>
      <p className="text-sm text-ds-ink">
        Write your next sentence in the box below, then save it the way you usually do.
      </p>
      <div data-pau-grade-improve-export-strip>
        <ExportActions paperId={paperId} emptyTitles={emptyTitles} labels={{ docx: "Word", pdf: "PDF" }} />
        <HandGradedExportActions paperId={paperId} labels={{ docx: "Graded Word", pdf: "Graded PDF" }} />
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="rounded-[18px] border border-ds-border bg-white px-4 py-2 text-[14px] font-semibold text-ds-ink"
          data-pau-grade-improve-skip
          onClick={onSkip}
        >
          Skip
        </button>
        <button
          type="button"
          className="rounded-[18px] border border-[#2d5a3d] bg-[#2d5a3d] px-4 py-2 text-[14px] font-semibold text-white"
          data-pau-grade-improve-next
          onClick={onNext}
        >
          Next
        </button>
        <button
          type="button"
          className="rounded-[18px] border border-ds-border px-4 py-2 text-[14px] font-semibold text-ds-ink"
          data-pau-grade-improve-stop-export
          onClick={onStopExport}
        >
          Stop and export
        </button>
      </div>
    </div>
  );
}

export function PauGradeImproveEndPrompt({
  onYesRegrade,
  onNo,
}: {
  onYesRegrade: () => void;
  onNo: () => void;
}) {
  return (
    <div
      className="mt-4 rounded-lg border border-ds-border bg-white px-4 py-3 text-sm"
      data-pau-grade-improve-end-prompt
      style={composerDockClearanceStyle()}
    >
      <PauPauGroup bubbles={[PAU_GRADE_IMPROVE_END_PROMPT]} />
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          className="font-semibold text-ds-accent underline"
          data-pau-grade-improve-regrade-yes
          onClick={onYesRegrade}
        >
          Yes
        </button>
        <button type="button" className="text-ds-muted" data-pau-grade-improve-regrade-no onClick={onNo}>
          No
        </button>
      </div>
    </div>
  );
}