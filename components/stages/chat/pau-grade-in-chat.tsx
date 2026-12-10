"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { PauPauGroup } from "@/components/stages/stage1/chat-bubbles";
import { PauGradeReportCard } from "@/components/stages/chat/pau-grade-report-card";
import { composerDockClearanceStyle } from "@/lib/chat/composer-dock-metrics";
import type { PauGradeSnapshot } from "@/lib/pau-grade/types";

type GradeResponse = {
  ok?: boolean;
  phase?: string;
  snapshot?: PauGradeSnapshot;
  outOfDate?: boolean;
  unchanged?: boolean;
  unchangedMessage?: string;
};

export function scrollPauGradeBlockIntoView(node: HTMLElement | null) {
  node?.scrollIntoView({ block: "end", behavior: "smooth" });
}

export function PauGradeInChat({
  paperId,
  enabled,
  draftRevision,
}: {
  paperId: string;
  /** True when the paper has at least one saved student sentence. */
  enabled: boolean;
  /** Bumps after each saved sentence to refresh server outOfDate. */
  draftRevision?: number;
}) {
  const [snapshot, setSnapshot] = useState<PauGradeSnapshot | null>(null);
  const [outOfDate, setOutOfDate] = useState(false);
  const [grading, setGrading] = useState(false);
  const [unchangedOffer, setUnchangedOffer] = useState(false);
  const storedCardRef = useRef<HTMLDivElement>(null);
  const unchangedOfferRef = useRef<HTMLDivElement>(null);

  const loadLatest = useCallback(async () => {
    if (!enabled) return;
    try {
      const res = await fetch(`/api/papers/${paperId}/pau-grade`);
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
    void loadLatest();
  }, [loadLatest]);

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
          <PauPauGroup bubbles={["Here is your estimated grade from the rubric on your assignment sheet."]} />
          <PauGradeReportCard
            snapshot={snapshot}
            outOfDate={outOfDate}
            grading={grading}
            unchangedOffer={unchangedOffer}
            unchangedOfferRef={unchangedOfferRef}
            onRegrade={() => void runGrade()}
            onContinueAnyway={() => void runGrade(true)}
            onDismissUnchanged={() => setUnchangedOffer(false)}
          />
        </div>
      ) : null}
    </div>
  );
}