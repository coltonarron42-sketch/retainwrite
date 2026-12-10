"use client";

import { useCallback, useEffect, useState } from "react";
import { PauPauGroup } from "@/components/stages/stage1/chat-bubbles";
import { PauGradeReportCard } from "@/components/stages/chat/pau-grade-report-card";
import type { PauGradeSnapshot } from "@/lib/pau-grade/types";

type GradeResponse = {
  ok?: boolean;
  snapshot?: PauGradeSnapshot;
  unchanged?: boolean;
  unchangedMessage?: string;
};

export function PauGradeInChat({
  paperId,
  enabled,
  draftRevision,
}: {
  paperId: string;
  /** Student may request a grade any time; chip shows when flow checks finished. */
  enabled: boolean;
  /** Increments when saved section text changes after a grade. */
  draftRevision?: number;
}) {
  const [snapshot, setSnapshot] = useState<PauGradeSnapshot | null>(null);
  const [visible, setVisible] = useState(false);
  const [grading, setGrading] = useState(false);
  const [unchangedOffer, setUnchangedOffer] = useState(false);
  const [gradedRevision, setGradedRevision] = useState<number | null>(null);
  const outOfDate =
    gradedRevision != null && draftRevision != null && draftRevision > gradedRevision;

  const loadLatest = useCallback(async () => {
    try {
      const res = await fetch(`/api/papers/${paperId}/pau-grade`);
      const data = (await res.json()) as GradeResponse;
      if (data.snapshot) {
        setSnapshot(data.snapshot);
        setVisible(true);
      }
    } catch {
      /* ignore */
    }
  }, [paperId]);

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
        if (data.snapshot) setSnapshot(data.snapshot);
        setVisible(true);
        setUnchangedOffer(true);
        return;
      }
      if (data.snapshot) {
        setSnapshot(data.snapshot);
        setVisible(true);
        if (draftRevision != null) setGradedRevision(draftRevision);
      }
    } finally {
      setGrading(false);
    }
  }

  if (!enabled) return null;

  return (
    <div data-pau-grade-in-chat>
      {!visible ? (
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
      {visible && snapshot ? (
        <div className="mt-4 space-y-2">
          <PauPauGroup bubbles={["Here is your estimated grade from the rubric on your assignment sheet."]} />
          <PauGradeReportCard
            snapshot={snapshot}
            outOfDate={outOfDate}
            grading={grading}
            unchangedOffer={unchangedOffer}
            onRegrade={() => void runGrade()}
            onContinueAnyway={() => void runGrade(true)}
            onDismissUnchanged={() => setUnchangedOffer(false)}
          />
        </div>
      ) : null}
      {visible && !snapshot ? (
        <button type="button" className="mt-2 text-sm font-semibold text-ds-accent" onClick={() => void loadLatest()}>
          Refresh grade
        </button>
      ) : null}
    </div>
  );
}