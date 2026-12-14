"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  getDemoProfile,
  listDemoPapers,
  type DemoPaper,
  type DemoProfile,
} from "@/lib/demo/store";
import { ExportActions } from "@/components/papers/export-actions";
import { HandGradedExportActions } from "@/components/papers/hand-graded-export-actions";
import { paperHomeHref, paperLaterStep, paperListLaterStatus } from "@/lib/papers/status";
// paperListLaterStatus delegates to paperListStatus when no later step applies.
import {
  continueDraftTarget as continueDraftingHref,
  continueDraftLabel as continueDraftingLabel,
  canShowContinueDraft as showContinueDrafting,
} from "@/lib/drafting/resume-beat";
import type { DraftSectionRow } from "@/lib/papers/student-paper";

// Stored placeholder titles show the same fallback as the paper header.
const PLACEHOLDER_TITLE = /^untitled\s+paper$/i;
function displayPaperTitle(title: string | null | undefined): string {
  const clean = (title ?? "").trim();
  return clean && !PLACEHOLDER_TITLE.test(clean) ? clean : "New paper";
}

type Listed = DemoPaper & {
  has_draft?: boolean;
  empty_titles?: string[];
  draft_sections?: DraftSectionRow[];
  latest_grade_percent?: number | null;
  flow_progress_raw?: string | null;
  all_sections_done?: boolean;
  resume?: { screen?: string | null; sectionKey?: string | null } | null;
};

function dashboardDraftHref(paper: Listed, listStatus: string): string | null {
  const resume = paper.resume ?? null;
  if (
    !showContinueDrafting({
      sections: paper.draft_sections ?? [],
      drafts: {},
      listStatus,
      hasDraftFlag: paper.has_draft,
      resume,
    })
  ) {
    return null;
  }
  return continueDraftingHref(paper.id, {
    sections: paper.draft_sections ?? [],
    drafts: {},
    resume,
  });
}

type Props = {
  mode?: "live" | "demo";
  papers?: Listed[];
  credits?: number | null;
  freePaperAvailable?: boolean;
};

export function Dashboard({
  mode = "demo",
  papers: accountPapers,
  credits = 0,
  freePaperAvailable = false,
}: Props) {
  const [profile, setProfile] = useState<DemoProfile | null>(null);
  const [papers, setPapers] = useState<Listed[]>(accountPapers ?? []);
  const [confirming, setConfirming] = useState<Listed | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  async function confirmDelete() {
    if (!confirming || deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      const res = await fetch(`/api/papers/${confirming.id}`, { method: "DELETE" });
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        setDeleteError(data?.error ?? "Could not delete the paper. Please try again.");
        return;
      }
      const gone = confirming.id;
      setPapers((list) => list.filter((p) => p.id !== gone));
      setConfirming(null);
    } catch {
      setDeleteError("Could not delete the paper. Please try again.");
    } finally {
      setDeleting(false);
    }
  }

  useEffect(() => {
    if (mode === "live") return;
    setProfile(getDemoProfile());
    setPapers(listDemoPapers());
  }, [mode]);

  const creditCount = mode === "live" ? (credits === undefined ? 0 : credits) : (profile?.paper_credits ?? 0);
  const freeLeft =
    mode === "live" ? freePaperAvailable : Boolean(profile && !profile.free_paper_used);

  return (
    <main className="px-6 py-12 font-ds-sans md:px-16">
      <div className="mx-auto max-w-[1100px]">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div>
            <h1 className="font-display text-[32px] font-semibold leading-[1.2] text-ds-ink">
              Your papers
            </h1>
            <p className="mt-2 text-[16px] leading-[1.6] text-ds-muted">
              {creditCount == null ? "" : `Credits: ${creditCount}`}
              {creditCount != null && freeLeft ? " · " : ""}
              {freeLeft ? "first paper still free" : ""}
            </p>
          </div>
          <Link href="/app/papers/new" className="ds-btn-primary w-full sm:w-auto">
            Start a new paper
          </Link>
        </div>

        <ul className="mt-8 divide-y divide-ds-border rounded-[10px] border border-ds-border bg-ds-surface shadow-ds-card">
          {papers.length === 0 && (
            <li className="p-8 text-[16px] leading-[1.6] text-ds-muted">
              No papers yet. Start your first free paper to begin.
            </li>
          )}
          {papers.map((paper) => {
            const statusInput = {
              ...paper,
              emptySection: Boolean(paper.empty_titles?.length),
            };
            const laterStep = paperLaterStep(statusInput);
            const statusLabel = paperListLaterStatus(statusInput);
            const draftHref = dashboardDraftHref(paper, statusLabel);
            return (
            <li
              key={paper.id}
              className="flex flex-col gap-4 px-6 py-6 sm:flex-row sm:items-center sm:justify-between md:px-8"
            >
              <div className="min-w-0">
                <Link
                  href={paperHomeHref(paper.id)}
                  className="ds-focus rounded-[8px] font-display text-[20px] font-semibold leading-[1.2] text-ds-ink"
                  data-open-paper={paper.id}
                >
                  {displayPaperTitle(paper.title)}
                </Link>
                <p className="mt-2 inline-flex flex-wrap items-center gap-2 text-[13px] leading-[1.6] text-ds-muted" data-paper-status>
                  {statusLabel === "Ready" ? (
                    <svg width="14" height="14" viewBox="0 0 20 20" fill="none" aria-hidden="true" className="text-ds-sage">
                      <path d="m5 10.5 3 3 7-7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  ) : (
                    <span className="h-2 w-2 rounded-full bg-ds-accent" aria-hidden />
                  )}
                  {statusLabel}
                  {paper.latest_grade_percent != null ? (
                    <span data-paper-grade> · Pau&apos;s grade: {paper.latest_grade_percent}%</span>
                  ) : null}
                </p>
              </div>
              {mode === "live" ? (
                <div className="flex shrink-0 flex-wrap gap-4">
                  {draftHref ? (
                    <Link href={draftHref} className="ds-btn-secondary" data-continue-drafting={paper.id}>
                      {continueDraftingLabel({
                        resume: paper.resume,
                        sections: paper.draft_sections ?? [],
                        drafts: {},
                        hasDraftFlag: paper.has_draft,
                        laterStep,
                      })}
                    </Link>
                  ) : null}
                  {paper.latest_grade_percent != null ? (
                    <Link
                      href={`/app/papers/${paper.id}`}
                      className="ds-btn-secondary"
                      data-paper-grade-link={paper.id}
                    >
                      View grade
                    </Link>
                  ) : null}
                  <div data-paper-export={paper.latest_grade_percent != null ? "graded" : undefined}>
                    <ExportActions
                      paperId={paper.id}
                      emptyTitles={paper.empty_titles ?? []}
                      labels={{ docx: "Word", pdf: "PDF" }}
                    />
                  </div>
                  {paper.latest_grade_percent != null ? (
                    <HandGradedExportActions paperId={paper.id} labels={{ docx: "Graded Word", pdf: "Graded PDF" }} />
                  ) : null}
                  <button
                    type="button"
                    className="ds-btn-ghost"
                    data-delete-paper={paper.id}
                    onClick={() => {
                      setDeleteError(null);
                      setConfirming(paper);
                    }}
                  >
                    Delete
                  </button>
                </div>
              ) : null}
            </li>
            );
          })}
        </ul>
      </div>
      {confirming ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-6">
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-paper-title"
            className="w-full max-w-[460px] rounded-[10px] border border-ds-border bg-ds-surface p-6 shadow-ds-card"
          >
            <h2 id="delete-paper-title" className="font-display text-[20px] font-semibold leading-[1.2] text-ds-ink">
              Delete &ldquo;{displayPaperTitle(confirming.title)}&rdquo;?
            </h2>
            <p className="mt-3 text-[15px] leading-[1.6] text-ds-muted">
              This removes the paper, your chat and your Skeleton. It can&apos;t be undone.
            </p>
            {deleteError ? (
              <p role="alert" className="mt-3 text-[14px] leading-[1.5] text-ds-ink">
                {deleteError}
              </p>
            ) : null}
            <div className="mt-6 flex flex-wrap justify-end gap-3">
              <button type="button" className="ds-btn-secondary" data-delete-cancel onClick={() => setConfirming(null)} disabled={deleting}>
                Keep paper
              </button>
              <button type="button" className="ds-btn-primary" data-delete-confirm onClick={() => void confirmDelete()} disabled={deleting}>
                {deleting ? "Deleting…" : "Delete paper"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}
