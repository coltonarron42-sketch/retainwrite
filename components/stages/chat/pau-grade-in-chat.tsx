"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { PauPauGroup } from "@/components/stages/stage1/chat-bubbles";
import { PauGradeReportCard } from "@/components/stages/chat/pau-grade-report-card";
import { ExportActions } from "@/components/papers/export-actions";
import { HandGradedExportActions } from "@/components/papers/hand-graded-export-actions";
import {
  PauGradeImproveEndPrompt,
  PauGradeImproveOffer,
  PauGradeImproveStopPanel,
} from "@/components/stages/chat/pau-grade-improve-walk";
import { composerDockClearanceStyle } from "@/lib/chat/composer-dock-metrics";
import type { LocatedSentence } from "@/lib/flow-checks/types";
import {
  buildImproveWalkStops,
  improveWalkExampleSentences,
  type PauGradeImproveStop,
} from "@/lib/pau-grade/improve-walk-stops";
import {
  progressMatchesSnapshot,
  readImproveWalkProgress,
  writeImproveWalkProgress,
  type PauGradeImproveWalkProgress,
} from "@/lib/pau-grade/improve-walk-storage";
import type { PauGradeSnapshot } from "@/lib/pau-grade/types";

type GradeResponse = {
  ok?: boolean;
  phase?: string;
  snapshot?: PauGradeSnapshot;
  outOfDate?: boolean;
  unchanged?: boolean;
  unchangedMessage?: string;
  deliverable?: { status: "ready" | "failed"; ink?: "red" | "blue" | null; error?: string | null };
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
  draftRevision,
  improveBridge,
}: {
  paperId: string;
  enabled: boolean;
  draftRevision?: number;
  improveBridge?: PauGradeImproveBridge | null;
}) {
  const [snapshot, setSnapshot] = useState<PauGradeSnapshot | null>(null);
  const [outOfDate, setOutOfDate] = useState(false);
  const [grading, setGrading] = useState(false);
  const [unchangedOffer, setUnchangedOffer] = useState(false);
  const [walkStops, setWalkStops] = useState<PauGradeImproveStop[]>([]);
  const [walkProgress, setWalkProgress] = useState<PauGradeImproveWalkProgress | null>(null);
  const [showExportOffer, setShowExportOffer] = useState(false);
  const [pdfStatus, setPdfStatus] = useState<"ready" | "failed" | null>(null);
  const [retryingPdf, setRetryingPdf] = useState(false);
  const storedCardRef = useRef<HTMLDivElement>(null);
  const unchangedOfferRef = useRef<HTMLDivElement>(null);
  const improveOfferRef = useRef<HTMLDivElement>(null);

  const loadLatest = useCallback(async () => {
    if (!enabled) return;
    try {
      const res = await fetch(`/api/papers/${paperId}/pau-grade`);
      const data = (await res.json()) as GradeResponse;
      if (data.ok && data.snapshot) {
        setSnapshot(data.snapshot);
        setOutOfDate(Boolean(data.outOfDate));
        setPdfStatus(data.deliverable?.status ?? null);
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
    void loadLatest();
  }, [loadLatest]);

  useEffect(() => {
    if (!enabled || draftRevision == null || draftRevision === 0) return;
    void loadLatest();
  }, [draftRevision, enabled, loadLatest]);

  useEffect(() => {
    if (!snapshot || !improveBridge) {
      setWalkStops([]);
      return;
    }
    setWalkStops(
      buildImproveWalkStops({
        snapshot,
        sections: improveBridge.sections,
        thesis: improveBridge.thesis,
        sentences: improveBridge.sentences,
      }),
    );
  }, [improveBridge, snapshot]);

  useEffect(() => {
    if (!snapshot || !improveBridge || !walkStops.length) {
      setWalkProgress(null);
      improveBridge?.onWalkExamples([]);
      return;
    }
    const stored = readImproveWalkProgress(paperId);
    if (!progressMatchesSnapshot(stored, snapshot.at)) {
      writeImproveWalkProgress(paperId, null);
      setWalkProgress(null);
      improveBridge.onWalkExamples([]);
      return;
    }
    setWalkProgress(stored);
    if (stored?.phase === "walking" && walkStops[stored.stopIndex]) {
      improveBridge.onWalkExamples(improveWalkExampleSentences(walkStops));
      improveBridge.onFocusSection(walkStops[stored.stopIndex]!.sectionKey);
    } else if (stored?.phase === "complete_prompt") {
      improveBridge.onWalkExamples(improveWalkExampleSentences(walkStops));
    }
  }, [improveBridge, paperId, snapshot, walkStops]);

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

  const persistWalk = useCallback(
    (next: PauGradeImproveWalkProgress | null) => {
      setWalkProgress(next);
      writeImproveWalkProgress(paperId, next);
    },
    [paperId],
  );

  const startImproveWalk = useCallback(() => {
    if (!snapshot || !improveBridge || !walkStops.length) return;
    const next: PauGradeImproveWalkProgress = {
      v: 1,
      snapshotAt: snapshot.at,
      stopIndex: 0,
      phase: "walking",
    };
    persistWalk(next);
    improveBridge.onWalkExamples(improveWalkExampleSentences(walkStops));
    improveBridge.onFocusSection(walkStops[0]!.sectionKey);
    setShowExportOffer(false);
  }, [improveBridge, persistWalk, snapshot, walkStops]);

  const advanceStop = useCallback(
    (nextIndex: number) => {
      if (!snapshot || !improveBridge || !walkStops.length) return;
      if (nextIndex >= walkStops.length) {
        persistWalk({ v: 1, snapshotAt: snapshot.at, stopIndex: walkStops.length, phase: "complete_prompt" });
        return;
      }
      persistWalk({ v: 1, snapshotAt: snapshot.at, stopIndex: nextIndex, phase: "walking" });
      improveBridge.onFocusSection(walkStops[nextIndex]!.sectionKey);
    },
    [improveBridge, persistWalk, snapshot, walkStops],
  );

  const stopWalk = useCallback(() => {
    persistWalk(null);
    improveBridge?.onWalkExamples([]);
    setShowExportOffer(true);
  }, [improveBridge, persistWalk]);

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
        setPdfStatus(data.deliverable?.status ?? null);
      }
    } finally {
      setGrading(false);
    }
  }

  async function retryPdf() {
    setRetryingPdf(true);
    try {
      const res = await fetch(`/api/papers/${paperId}/pau-grade/deliverable`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ retry: true }),
      });
      const data = (await res.json()) as { status?: "ready" | "failed" };
      if (data.status) setPdfStatus(data.status);
    } finally {
      setRetryingPdf(false);
    }
  }

  async function finishWalkWithRegrade() {
    persistWalk(null);
    improveBridge?.onWalkExamples([]);
    await runGrade();
  }

  function dismissEndPrompt() {
    persistWalk(null);
    improveBridge?.onWalkExamples([]);
    void loadLatest();
  }

  useEffect(() => {
    if (!snapshot || !improveBridge || !walkStops.length) return;
    if (walkProgress?.phase === "walking" || walkProgress?.phase === "complete_prompt" || showExportOffer) return;
    const id = window.requestAnimationFrame(() => scrollPauGradeBlockIntoView(improveOfferRef.current));
    return () => window.cancelAnimationFrame(id);
  }, [snapshot, improveBridge, walkStops.length, walkProgress?.phase, showExportOffer]);

  if (!enabled) return null;

  const hasGrade = Boolean(snapshot);
  const walking = walkProgress?.phase === "walking" && walkStops.length > 0;
  const endPrompt = walkProgress?.phase === "complete_prompt";
  const currentStop =
    walking && walkProgress ? walkStops[walkProgress.stopIndex] ?? null : null;
  const emptyTitles = improveBridge?.emptySectionTitles ?? [];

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
          <PauPauGroup bubbles={["Here is your estimated grade from the rubric on your assignment sheet."]} />
          <PauGradeReportCard
            snapshot={snapshot}
            outOfDate={outOfDate}
            grading={grading}
            unchangedOffer={unchangedOffer}
            unchangedOfferRef={unchangedOfferRef}
            pdfStatus={pdfStatus}
            retryingPdf={retryingPdf}
            onRetryPdf={() => void retryPdf()}
            onRegrade={() => void runGrade()}
            onContinueAnyway={() => void runGrade(true)}
            onDismissUnchanged={() => setUnchangedOffer(false)}
          />
          {pdfStatus === "ready" ? (
            <div className="mt-3" data-pau-grade-hand-export style={composerDockClearanceStyle()}>
              <HandGradedExportActions paperId={paperId} labels={{ docx: "Graded Word", pdf: "Graded PDF" }} />
            </div>
          ) : null}
          {!walking && !endPrompt && !showExportOffer && improveBridge && walkStops.length ? (
            <div ref={improveOfferRef} style={composerDockClearanceStyle()}>
              <PauGradeImproveOffer
                paperId={paperId}
                emptyTitles={emptyTitles}
                onYes={startImproveWalk}
                onExport={() => setShowExportOffer(true)}
              />
            </div>
          ) : null}
          {showExportOffer && !walking && !endPrompt ? (
            <div className="mt-3" data-pau-grade-export-only style={composerDockClearanceStyle()}>
              <ExportActions paperId={paperId} emptyTitles={emptyTitles} labels={{ docx: "Word", pdf: "PDF" }} />
              {pdfStatus === "ready" ? (
                <div className="mt-3" data-pau-grade-hand-export>
                  <HandGradedExportActions paperId={paperId} labels={{ docx: "Graded Word", pdf: "Graded PDF" }} />
                </div>
              ) : null}
            </div>
          ) : null}
          {walking && currentStop && walkProgress ? (
            <PauGradeImproveStopPanel
              stop={currentStop}
              stopIndex={walkProgress.stopIndex}
              stopTotal={walkStops.length}
              paperId={paperId}
              emptyTitles={emptyTitles}
              onSkip={() => advanceStop(walkProgress.stopIndex + 1)}
              onNext={() => advanceStop(walkProgress.stopIndex + 1)}
              onStopExport={stopWalk}
            />
          ) : null}
          {endPrompt ? (
            <PauGradeImproveEndPrompt
              onYesRegrade={() => void finishWalkWithRegrade()}
              onNo={dismissEndPrompt}
            />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}