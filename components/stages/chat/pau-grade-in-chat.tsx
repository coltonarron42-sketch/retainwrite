"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { PauPauGroup } from "@/components/stages/stage1/chat-bubbles";
import { PauGradeReportCard } from "@/components/stages/chat/pau-grade-report-card";
import { HandGradedExportActions } from "@/components/papers/hand-graded-export-actions";
import { composerDockClearanceStyle } from "@/lib/chat/composer-dock-metrics";
import type { LocatedSentence } from "@/lib/flow-checks/types";
import {
  PAU_GRADE_CHECKER_GRADE_INTRO,
  PAU_GRADE_ESTIMATED_DISCLAIMER_CHECKER,
} from "@/lib/pau-grade/regrade-messages";
import type { PauGradeSeed } from "@/lib/pau-grade/seed-from-autosaves";
import { signedOut } from "@/lib/session/signedOut";
import type { PauGradeSnapshot } from "@/lib/pau-grade/types";

type GradeResponse = {
  ok?: boolean;
  phase?: string;
  snapshot?: PauGradeSnapshot;
  outOfDate?: boolean;
  unchanged?: boolean;
  unchangedMessage?: string;
  deliverable?: { status: "pending" | "ready" | "failed"; ink?: "red" | "blue" | null; error?: string | null };
};

export type PauGradeImproveBridge = {
  sections: { key: string; title: string; kind: string }[];
  thesis: string;
  sentences: LocatedSentence[];
  emptySectionTitles: string[];
  onFocusSection: (sectionKey: string) => void;
  onWalkExamples: (examples: string[]) => void;
};

export function scrollPauGradeBlockIntoView(node: HTMLElement | null) {
  node?.scrollIntoView({ block: "end", behavior: "smooth" });
}

export function PauGradeInChat({
  paperId,
  enabled,
  initialGrade,
  draftRevision,
}: {
  paperId: string;
  enabled: boolean;
  initialGrade?: PauGradeSeed | null;
  draftRevision?: number;
  improveBridge?: PauGradeImproveBridge | null;
}) {
  const [snapshot, setSnapshot] = useState<PauGradeSnapshot | null>(() => initialGrade?.snapshot ?? null);
  const [outOfDate, setOutOfDate] = useState(() => Boolean(initialGrade?.outOfDate));
  const [grading, setGrading] = useState(false);
  const [unchangedOffer, setUnchangedOffer] = useState(false);
  const storedCardRef = useRef<HTMLDivElement>(null);
  const unchangedOfferRef = useRef<HTMLDivElement>(null);

  const fromAiChecker = snapshot?.snapshotSource === "ai_checker";

  const loadLatest = useCallback(async () => {
    if (!enabled || signedOut()) return;
    try {
      const res = await fetch(`/api/papers/${paperId}/pau-grade`);
      if (res.status === 401 || res.status === 403) return;
      const data = (await res.json()) as GradeResponse;
      if (data.ok && data.snapshot) {
        setSnapshot(data.snapshot);
        setOutOfDate(Boolean(data.outOfDate));
        return;
      }
      if (data.phase === "empty" || data.ok === false) {
        setSnapshot(null);
        setOutOfDate(false);
      }
    } catch {
      /* ignore */
    }
  }, [enabled, paperId]);

  useEffect(() => {
    if (!enabled) return;
    void loadLatest();
  }, [enabled, loadLatest]);

  useEffect(() => {
    if (!enabled || draftRevision == null || draftRevision === 0) return;
    void loadLatest();
  }, [draftRevision, enabled, loadLatest]);

  useEffect(() => {
    if (!snapshot) return;
    const id = window.requestAnimationFrame(() => scrollPauGradeBlockIntoView(storedCardRef.current));
    return () => window.cancelAnimationFrame(id);
  }, [snapshot]);

  useEffect(() => {
    if (!unchangedOffer) return;
    const id = window.requestAnimationFrame(() => scrollPauGradeBlockIntoView(unchangedOfferRef.current));
    return () => window.cancelAnimationFrame(id);
  }, [unchangedOffer]);

  async function runGrade(force?: boolean) {
    setGrading(true);
    setUnchangedOffer(false);
    try {
      const res = await fetch(`/api/papers/${paperId}/pau-grade`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(force ? { force: true } : {}),
      });
      const data = (await res.json()) as GradeResponse;
      if (data.unchanged && !force) {
        if (data.snapshot) {
          setSnapshot(data.snapshot);
          setOutOfDate(Boolean(data.outOfDate));
        }
        setUnchangedOffer(true);
        return;
      }
      if (data.snapshot) {
        setSnapshot(data.snapshot);
        setOutOfDate(Boolean(data.outOfDate));
      }
    } finally {
      setGrading(false);
    }
  }

  if (!enabled) return null;

  const hasGrade = Boolean(snapshot);

  return (
    <div data-pau-grade-in-chat>
      {!hasGrade ? (
        <div className="mt-3 flex justify-center">
          <button
            type="button"
            className="rounded-[18px] border border-[#2d5a3d] bg-white px-4 py-2 text-[14px] font-semibold text-[#2d5a3d]"
            data-pau-grade-request
            disabled={grading}
            onClick={() => void runGrade()}
          >
            Get Pau&apos;s grade
          </button>
        </div>
      ) : null}
      {hasGrade && snapshot ? (
        <div
          ref={storedCardRef}
          className="mt-4 space-y-2"
          data-pau-grade-stored-card
          style={composerDockClearanceStyle()}
        >
          <PauPauGroup
            bubbles={[
              fromAiChecker
                ? PAU_GRADE_CHECKER_GRADE_INTRO
                : "Here is your estimated grade from the rubric on your assignment sheet.",
            ]}
          />
          <PauGradeReportCard
            snapshot={snapshot}
            outOfDate={outOfDate}
            grading={grading}
            unchangedOffer={unchangedOffer}
            unchangedOfferRef={unchangedOfferRef}
            onRegrade={() => void runGrade()}
            onContinueAnyway={() => void runGrade(true)}
            onDismissUnchanged={() => setUnchangedOffer(false)}
            rubricDisclaimer={
              fromAiChecker ? PAU_GRADE_ESTIMATED_DISCLAIMER_CHECKER : undefined
            }
          />
          <div className="mt-3" data-pau-grade-hand-export style={composerDockClearanceStyle()}>
            <HandGradedExportActions paperId={paperId} labels={{ docx: "Graded Word", pdf: "Graded PDF" }} />
          </div>
        </div>
      ) : null}
    </div>
  );
}