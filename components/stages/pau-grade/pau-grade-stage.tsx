"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { ExportActions } from "@/components/papers/export-actions";
import { HandGradedExportActions } from "@/components/papers/hand-graded-export-actions";
import { continueDraftingHref } from "@/lib/drafting/continue-draft";
import type { DraftSectionRow } from "@/lib/drafting/write-order";
import type { PauGradeSnapshot } from "@/lib/pau-grade/types";

type Props = {
  paperId: string;
  title: string;
  draftSections: DraftSectionRow[];
  drafts: Record<string, string | null | undefined>;
  emptyTitles: string[];
};

type View = {
  ok: boolean;
  snapshot?: PauGradeSnapshot;
  historyCount?: number;
  phase?: string;
};

export function PauGradeStage({ paperId, title, draftSections, drafts, emptyTitles }: Props) {
  const [view, setView] = useState<View | null>(null);
  const [loading, setLoading] = useState(true);
  const [grading, setGrading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/papers/${paperId}/pau-grade`);
      const data = (await res.json()) as View;
      setView(data);
    } catch {
      setError("Couldn't load Pau's grade.");
    } finally {
      setLoading(false);
    }
  }, [paperId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function regrade() {
    setGrading(true);
    setError(null);
    try {
      const res = await fetch(`/api/papers/${paperId}/pau-grade`, { method: "POST" });
      const data = (await res.json()) as View;
      if (!res.ok) {
        setError("Couldn't run a new grade.");
        return;
      }
      setView(data);
    } catch {
      setError("Couldn't run a new grade.");
    } finally {
      setGrading(false);
    }
  }

  const keepEditingHref = continueDraftingHref(paperId, { sections: draftSections, drafts, resume: { stage: 5, screen: "drafting" } });
  const snapshot = view?.snapshot;

  if (loading && !snapshot) {
    return <p className="text-ds-muted" data-pau-grade-loading>Loading Pau&apos;s grade…</p>;
  }

  if (!snapshot) {
    return (
      <div className="space-y-4">
        <p className="text-ds-muted">No grade yet.</p>
        <Button type="button" data-pau-grade-run onClick={() => void regrade()} disabled={grading}>
          Get Pau&apos;s grade
        </Button>
        {error ? <p className="text-sm text-red-700">{error}</p> : null}
      </div>
    );
  }

  return (
    <section className="space-y-6" data-pau-grade>
      <MotionMinimalScore percent={snapshot.totalPercent} />
      <p className="text-[16px] leading-[1.6] text-ds-ink">{snapshot.reasoning}</p>
      <p className="text-sm text-ds-muted">
        Basis: {snapshot.basis === "rubric" ? "Assignment rubric" : "Your stated goals"}
        {view?.historyCount ? ` · ${view.historyCount} snapshot${view.historyCount === 1 ? "" : "s"} saved` : null}
      </p>
      {snapshot.citationAudit?.notes.length ? (
        <div
          className="rounded-lg border border-ds-border bg-ds-surface px-4 py-3 text-sm text-ds-muted"
          data-pau-grade-citation-audit
        >
          <p className="font-medium text-ds-ink">Citation check</p>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {snapshot.citationAudit.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <ul className="space-y-4">
        {snapshot.sections.map((section) => (
          <li key={section.sectionKey} className="rounded-lg border border-ds-border bg-ds-surface px-4 py-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="font-medium text-ds-ink">{section.title}</h3>
              <span className="text-sm font-semibold text-ds-ink">{section.scorePercent}%</span>
            </div>
            <p className="mt-2 text-sm text-ds-muted">{section.note}</p>
            {section.meetsBar ? (
              <p className="mt-2 text-sm text-ds-sage" data-section-meets-bar>
                This section meets the bar.
              </p>
            ) : null}
            {section.helpOnly ? <p className="mt-2 text-sm text-ds-ink">{section.helpOnly}</p> : null}
            {section.improvementHint ? (
              <MotionCoachingHint hint={section.improvementHint} />
            ) : null}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-3">
        <Button type="button" data-pau-grade-regrade onClick={() => void regrade()} disabled={grading}>
          Regrade
        </Button>
        <Link href={keepEditingHref} className="ds-btn-secondary" data-pau-grade-keep-editing>
          Keep editing
        </Link>
        <ExportActions paperId={paperId} emptyTitles={emptyTitles} labels={{ docx: "Word", pdf: "PDF" }} />
        <HandGradedExportActions paperId={paperId} labels={{ docx: "Graded Word", pdf: "Graded PDF" }} />
      </div>
      <Link href="/app" className="ds-focus inline-block text-[16px] font-semibold text-ds-ink">
        Your papers
      </Link>
      {error ? <p className="text-sm text-red-700">{error}</p> : null}
    </section>
  );
}

function MotionMinimalScore({ percent }: { percent: number }) {
  return (
    <div data-pau-grade-total>
      <p className="text-[13px] font-semibold uppercase tracking-[0.08em] text-ds-muted">Total score</p>
      <p className="font-display text-[48px] font-semibold leading-none text-ds-ink">{percent}%</p>
    </div>
  );
}

function MotionCoachingHint({
  hint,
}: {
  hint: NonNullable<PauGradeSnapshot["sections"][0]["improvementHint"]>;
}) {
  return (
    <div className="mt-3 space-y-1 text-sm text-ds-muted" data-pau-grade-hint>
      <p data-flow-structure>{hint.structureNote}</p>
      {hint.leadIn ? <p>{hint.leadIn}</p> : null}
      <p
        className={hint.exampleProtected ? "select-none" : ""}
        data-flow-example
        data-flow-example-protected={hint.exampleProtected ? "true" : undefined}
        onCopy={hint.exampleProtected ? (event) => event.preventDefault() : undefined}
        onCut={hint.exampleProtected ? (event) => event.preventDefault() : undefined}
        onContextMenu={hint.exampleProtected ? (event) => event.preventDefault() : undefined}
      >
        {hint.exampleSentence}
      </p>
    </div>
  );
}