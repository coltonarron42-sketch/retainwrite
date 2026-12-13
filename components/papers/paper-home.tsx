"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ExportActions } from "@/components/papers/export-actions";
import { skeletonHandSectionHref } from "@/lib/skeleton/pau-handoff";
import { decisionLineFromNotes } from "@/lib/coaching/skeletonRow";
import { ATTENTION_TAG as NEEDS_ATTENTION } from "@/lib/chat/loop-steps";
import { sectionDisplayText, sectionSavedBlank, type DraftSectionRow } from "@/lib/papers/student-paper";
import { getDemoPaper, type DemoPaper } from "@/lib/demo/store";
import { continueCoachingHref, paperListStatus } from "@/lib/papers/status";
import {
  continueDraftTarget as continueDraftingHref,
  continueDraftLabel as continueDraftingLabel,
  canShowContinueDraft as showContinueDrafting,
} from "@/lib/drafting/resume-beat";
import type { LaterStep, ResumePointer } from "@/lib/papers/resume";
import type { PaperSection } from "@/lib/skeleton/sections";

type LiveProps = {
  mode: "live";
  paperId: string;
  title: string;
  status: string;
  laterStep?: LaterStep | null;
  stage: number;
  rows: PaperSection[];
  drafts: Record<string, string>;
  resume?: ResumePointer | null;
  draftSections?: DraftSectionRow[];
};

export function PaperHome(props: LiveProps) {
  return (
    <SkeletonPage
      paperId={props.paperId}
      title={props.title}
      status={props.status}
      laterStep={props.laterStep ?? null}
      stage={props.stage}
      rows={props.rows}
      drafts={props.drafts}
      resume={props.resume}
      draftSections={props.draftSections ?? []}
      live
    />
  );
}

export function DemoPaperHome({ paperId }: { paperId: string }) {
  const [paper, setPaper] = useState<DemoPaper | null | undefined>(undefined);
  useEffect(() => {
    setPaper(getDemoPaper(paperId) ?? null);
  }, [paperId]);
  if (paper === undefined) {
    return <p className="px-6 py-12 font-ds-sans text-[16px] text-ds-muted">Loading…</p>;
  }
  if (!paper) {
    return (
      <main className="mx-auto max-w-[720px] px-6 py-16 font-ds-sans">
        <h1 className="font-display text-[32px] font-semibold text-ds-ink">Paper not found</h1>
        <Link href="/app" className="ds-btn-secondary mt-6 inline-flex">
          Back to your papers
        </Link>
      </main>
    );
  }
  return (
    <SkeletonPage
      paperId={paper.id}
      title={paper.title || "Untitled paper"}
      status={paperListStatus(paper)}
      stage={paper.current_stage}
      rows={[]}
      drafts={{}}
      live={false}
    />
  );
}

function SkeletonPage({
  paperId,
  title,
  status,
  laterStep = null,
  stage,
  rows,
  drafts,
  resume = null,
  draftSections = [],
  live,
}: {
  paperId: string;
  title: string;
  status: string;
  laterStep?: LaterStep | null;
  stage: number;
  rows: PaperSection[];
  drafts: Record<string, string>;
  resume?: ResumePointer | null;
  draftSections?: DraftSectionRow[];
  live: boolean;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const textOf = (row: PaperSection) => sectionDisplayText(drafts, row.sectionKey ?? row.id, row.notes ?? []);
  const emptied = (row: PaperSection) => row.completed && sectionSavedBlank(drafts, row.sectionKey ?? row.id);
  const open = rows.find((row) => row.id === openId && (row.completed || emptied(row))) ?? null;
  const openText = open ? textOf(open) : "";
  const emptyTitles = rows.filter((row) => emptied(row)).map((row) => row.title);
  const unfinished = rows.some((row) => !row.completed || emptied(row));
  const coachingHref = continueCoachingHref(paperId, stage, rows);
  const coachingLabel = stage <= 1 ? "Continue your assignment" : "Continue coaching";
  const draftHref =
    live && draftSections.length
      ? continueDraftingHref(paperId, { sections: draftSections, drafts, resume })
      : null;
  const showDraft =
    live &&
    draftSections.length > 0 &&
    showContinueDrafting({
      sections: draftSections,
      drafts,
      resume,
      listStatus: status,
    });

  return (
    <main className="px-6 py-12 font-ds-sans md:px-16">
      <div className="mx-auto max-w-[720px]">
        <p className="inline-flex items-center gap-2 text-[13px] font-semibold uppercase tracking-[0.08em] text-ds-muted" data-paper-status>
          {status === "Ready" ? (
            <svg width="14" height="14" viewBox="0 0 20 20" fill="none" aria-hidden="true" className="text-ds-sage">
              <path d="m5 10.5 3 3 7-7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          ) : (
            <span className="h-2 w-2 rounded-full bg-ds-accent" aria-hidden />
          )}
          {status}
        </p>
        <h1 className="mt-2 font-display text-[32px] font-semibold leading-[1.2] text-ds-ink">{title}</h1>
        <div className="mt-6 flex flex-wrap gap-4">
          {live ? <ExportActions paperId={paperId} emptyTitles={emptyTitles} /> : null}
          <Link href="/app" className="ds-focus text-[16px] font-semibold text-ds-ink">
            Your papers
          </Link>
        </div>

        {open ? (
          <div className="mt-10 rounded-[10px] border border-ds-border bg-ds-surface p-6 shadow-ds-card">
            <h2 className="font-display text-[24px] font-semibold leading-[1.2] text-ds-ink">{open.title}</h2>
            <p className="mt-4 whitespace-pre-wrap text-[16px] leading-[1.6] text-ds-ink">
              {openText || "No saved text yet."}
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link
                href={skeletonHandSectionHref(paperId, open.sectionKey ?? open.id, stage)}
                className="ds-btn-primary"
              >
                Open in chat
              </Link>
              <button type="button" onClick={() => setOpenId(null)} className="ds-btn-secondary">
                Back to skeleton
              </button>
            </div>
          </div>
        ) : (
          <>
            <h2 className="mt-10 font-display text-[24px] font-semibold leading-[1.2] text-ds-ink">The skeleton</h2>
            {!rows.length ? (
              <p className="mt-4 text-[16px] leading-[1.6] text-ds-muted">
                {stage <= 1
                  ? "Your sections show up here after you begin coaching."
                  : "Your sections show up here as you lock them."}
              </p>
            ) : (
              <ol className="mt-6 flex flex-col gap-4" aria-label="Your paper, in order">
                {rows.map((row) =>
                  row.completed && !emptied(row) ? (
                    <li key={row.id}>
                      <button
                        type="button"
                        data-skeleton-block={row.id}
                        onClick={() => setOpenId(row.id)}
                        className="ds-focus w-full rounded-[10px] border border-ds-border bg-ds-surface px-5 py-4 text-left shadow-ds-card"
                      >
                        <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-ds-sage-wash text-ds-sage-ink" aria-hidden="true" data-skeleton-check>
                          <svg width="14" height="14" viewBox="0 0 20 20" fill="none"><path d="m5 10.5 3 3 7-7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
                        </span>
                        <span className="mt-2 block font-display text-[20px] font-semibold leading-[1.2] text-ds-ink" data-skeleton-title>
                          {row.title}
                        </span>
                        {(() => {
                          const line = decisionLineFromNotes([textOf(row)]);
                          return line ? (
                            <span className="mt-2 block text-[15px] leading-[1.6] text-ds-muted">{line}</span>
                          ) : null;
                        })()}
                      </button>
                    </li>
                  ) : row.completed ? (
                    <li key={row.id} data-skeleton-empty={row.id}>
                      <button
                        type="button"
                        data-skeleton-block={row.id}
                        onClick={() => setOpenId(row.id)}
                        className="ds-focus w-full rounded-[10px] border border-dashed border-ds-border px-5 py-4 text-left"
                      >
                        <span className="block font-display text-[20px] font-semibold leading-[1.2] text-ds-ink" data-skeleton-title>
                          {row.title}
                        </span>
                        <span className="mt-2 inline-flex items-center gap-2 text-[13px] font-medium text-ds-muted" data-skeleton-attention>
                          <span className="h-2 w-2 rounded-full bg-ds-accent" aria-hidden />
                          {NEEDS_ATTENTION}
                        </span>
                      </button>
                    </li>
                  ) : (
                    <li key={row.id} data-skeleton-empty={row.id}>
                      <div className="rounded-[10px] border border-dashed border-ds-border px-5 py-4">
                        <span className="block font-display text-[20px] font-semibold leading-[1.2] text-ds-ink" data-skeleton-title>
                          {row.title}
                        </span>
                        <span className="mt-2 inline-flex items-center gap-2 text-[13px] font-medium text-ds-muted" data-skeleton-attention>
                          <span className="h-2 w-2 rounded-full bg-ds-accent" aria-hidden />
                          {NEEDS_ATTENTION}
                        </span>
                      </div>
                    </li>
                  ),
                )}
              </ol>
            )}
            {showDraft && draftHref ? (
              <Link href={draftHref} className="ds-btn-primary mt-8 inline-flex" data-continue-drafting>
                {continueDraftingLabel({
                  resume,
                  sections: draftSections,
                  drafts,
                  hasDraftFlag: Object.keys(drafts).length > 0,
                  laterStep,
                })}
              </Link>
            ) : null}
            {stage <= 1 || unfinished || !rows.length ? (
              <Link href={coachingHref} className="ds-btn-secondary mt-8 inline-flex">
                {coachingLabel}
              </Link>
            ) : null}
          </>
        )}
      </div>
    </main>
  );
}
