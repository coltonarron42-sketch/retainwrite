"use client";

import Link from "next/link";
import { PauPauBubble } from "@/components/stages/stage1/chat-bubbles";
import { PauGradeReportCard } from "@/components/stages/chat/pau-grade-report-card";
import {
  AI_CHECKER_CLAIM_PATH,
  AI_CHECKER_HEURISTIC_GRADE_NOTE,
  AI_CHECKER_IMPROVE_CTA,
  AI_CHECKER_NEXT_THREE_STEPS_HEADING,
  AI_CHECKER_PAU_PANEL_BODY,
  AI_CHECKER_PAU_PANEL_HEADLINE,
} from "@/lib/ai-checker/copy";
import { AiCheckerEmailReport } from "@/components/ai-checker/ai-checker-email-report";
import { AiCheckerWritingSignalsPanel } from "@/components/ai-checker/ai-checker-writing-signals-panel";
import { buildAiCheckerNextThreeSteps } from "@/lib/ai-checker/next-three-steps";
import { writeAiCheckerPendingClaim } from "@/lib/ai-checker/pending-claim";
import type { PauGradeSnapshot } from "@/lib/pau-grade/types";

type Props = {
  draftText: string;
  rubricText: string;
  snapshot: PauGradeSnapshot;
  rubricGradeNotice?: string;
  pdfBase64: string;
  docxBase64: string;
  emailReportEnabled: boolean;
  onDownloadPdf: () => void;
  onDownloadDocx: () => void;
};

function claimHref(kind: "signup" | "login"): string {
  const next = encodeURIComponent(AI_CHECKER_CLAIM_PATH);
  return kind === "signup" ? `/signup?next=${next}` : `/login?next=${next}`;
}

export function AiCheckerGradeResult({
  draftText,
  rubricText,
  snapshot,
  rubricGradeNotice,
  pdfBase64,
  emailReportEnabled,
  onDownloadPdf,
  onDownloadDocx,
}: Props) {
  const nextThreeSteps = buildAiCheckerNextThreeSteps(snapshot);

  const onImprove = () => {
    writeAiCheckerPendingClaim({ draftText, rubricText, snapshot, rubricGradeNotice });
  };

  return (
    <div className="mt-8 space-y-6" data-ai-checker-grade-result>
      <div className="space-y-2">
        <h3 className="font-display text-lg text-[#f0ebe3]">Professor Pau&apos;s estimated grade</h3>
        {rubricGradeNotice ? (
          <p className="text-sm font-semibold text-[#e8c468]" data-ai-checker-rubric-notice>
            {rubricGradeNotice}
          </p>
        ) : null}
        {snapshot.gradeSource === "heuristic" ? (
          <p className="text-sm text-[#c5cdd9]" data-ai-checker-heuristic-label>
            {AI_CHECKER_HEURISTIC_GRADE_NOTE}
          </p>
        ) : null}
      </div>

      <PauGradeReportCard
        snapshot={snapshot}
        theme="nightLibrary"
        readOnly
        criteriaExpandedByDefault
        showAssignmentRubricDisclaimer={Boolean(rubricText.trim())}
      />

      <AiCheckerWritingSignalsPanel draftText={draftText} />

      {snapshot.reasoning ? (
        <p className="text-sm leading-relaxed text-[#c5cdd9]" data-ai-checker-reasoning>
          {snapshot.reasoning}
        </p>
      ) : null}

      {snapshot.sections.length ? (
        <ul className="space-y-3" data-ai-checker-section-notes>
          {snapshot.sections.map((row) => (
            <li key={row.sectionKey} className="rounded-lg border border-[#2a3448] px-3 py-2 text-sm text-[#dde3ec]">
              <p className="font-semibold text-[#f0ebe3]">
                {row.title} ({row.scorePercent}%)
              </p>
              <p className="mt-1 text-[#b0bccf]">{row.note}</p>
            </li>
          ))}
        </ul>
      ) : null}

      <div data-ai-checker-next-steps>
        <h4 className="font-display text-base text-[#f0ebe3]">{AI_CHECKER_NEXT_THREE_STEPS_HEADING}</h4>
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm leading-relaxed text-[#c5cdd9]">
          {nextThreeSteps.map((step) => (
            <li key={step} data-ai-checker-next-step>
              {step}
            </li>
          ))}
        </ol>
      </div>

      <div className="rounded-2xl border border-[#3a4458] bg-[#101828] p-4">
        <PauPauBubble showName className="text-[15px] leading-relaxed text-[#e9e4da]">
          <span className="block font-semibold text-[#f4f0e8]" data-ai-checker-pau-headline>
            {AI_CHECKER_PAU_PANEL_HEADLINE}
          </span>
          <span className="mt-2 block" data-ai-checker-pau-body>
            {AI_CHECKER_PAU_PANEL_BODY}
          </span>
        </PauPauBubble>
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <Link
            href={claimHref("signup")}
            className="rounded-2xl bg-[#c9a227] px-5 py-2.5 text-sm font-semibold text-[#1a1408] hover:bg-[#dbb23a]"
            data-ai-checker-improve-cta
            onClick={onImprove}
          >
            {AI_CHECKER_IMPROVE_CTA}
          </Link>
          <Link
            href={claimHref("login")}
            className="text-sm font-semibold text-[#c9b896] underline"
            data-ai-checker-improve-login
            onClick={onImprove}
          >
            Sign in
          </Link>
        </div>
        <div className="mt-5 flex flex-wrap gap-3 border-t border-[#2a3448] pt-4">
          <button
            type="button"
            className="rounded-lg bg-[#c9a227] px-4 py-2 text-sm font-semibold text-[#1a1408] hover:bg-[#dbb23a]"
            data-ai-checker-download-pdf
            onClick={onDownloadPdf}
          >
            Download PDF
          </button>
          <button
            type="button"
            className="rounded-lg border border-[#5a6a88] px-4 py-2 text-sm font-semibold text-[#e9e4da] hover:border-[#8b9ab5]"
            data-ai-checker-download-docx
            onClick={onDownloadDocx}
          >
            Download Word
          </button>
        </div>
        <AiCheckerEmailReport
          emailReportEnabled={emailReportEnabled}
          draftText={draftText}
          snapshot={snapshot}
          pdfBase64={pdfBase64}
          rubricGradeNotice={rubricGradeNotice}
        />
      </div>
    </div>
  );
}