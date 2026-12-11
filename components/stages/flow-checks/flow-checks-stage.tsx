"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { textMatchesCoachingExample } from "@/lib/flow-checks/example-paste-guard";
import {
  FLOW_CLEAN_DECLARATION,
  FLOW_FORMATTING_QUESTION,
  shouldRenderCitationArticleSearchPanel,
} from "@/lib/flow-checks/progress";
import { FORMATTING_ITEM_LABELS, type FormattingStageItem } from "@/lib/flow-checks/formatting-stage";
import type { ClientFormattingSummary } from "@/lib/flow-checks/session-view";
import { COACHING_PASTE_SAVE_ERROR } from "@/lib/papers/coaching-draft-save-block";
import { FlowCheckFlagPanel } from "@/components/stages/flow-checks/flow-check-flag-panel";

type FlagView = {
  id: string;
  type: string;
  reason: string;
  suggestion: string | null;
  structureNote: string | null;
  leadIn: string | null;
  exampleSentence: string | null;
  exampleProtected: boolean;
  sectionKey: string;
  sectionTitle: string;
  articleSearchOffered?: boolean;
  context: { prev?: string; current: string; next?: string };
};

type ReviewRow = {
  id: string;
  type: string;
  reason: string;
  status: "fixed" | "skipped";
  sentence: string;
};

type SessionView = {
  ok: boolean;
  phase:
    | "flag"
    | "exhausted"
    | "review"
    | "final_pass"
    | "flow_clean"
    | "formatting_style_pick"
    | "formatting_opt_in"
    | "formatting_prompt"
    | "formatting_result"
    | "export_step";
  formattingStyle?: string;
  pendingFormattingItems?: FormattingStageItem[];
  exportChoices?: { id: string; label: string; preferred: boolean; href: string | null }[];
  exportCopyHref?: string;
  flag?: FlagView;
  message?: string;
  flowCleanNote?: string;
  review?: ReviewRow[];
  readOnly?: boolean;
  formatting?: ClientFormattingSummary;
};

export function FlowChecksStage({ paperId }: { paperId: string }) {
  const [session, setSession] = useState<SessionView | null>(null);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [coachingBlocklist, setCoachingBlocklist] = useState<string[]>([]);
  const [readingEdits, setReadingEdits] = useState<Record<string, { author: string; year: string }>>({});
  const [uncertainPicks, setUncertainPicks] = useState<Record<string, string>>({});
  const [addedSource, setAddedSource] = useState({ title: "", author: "", year: "" });
  const [headingEdits, setHeadingEdits] = useState({ studentName: "", instructorName: "", due: "" });
  const [reapplying, setReapplying] = useState(false);
  const [articleLoading, setArticleLoading] = useState(false);
  const [articleMessage, setArticleMessage] = useState<string | null>(null);
  const [articleResults, setArticleResults] = useState<
    { title: string; url: string; why: string; citeHint: string }[]
  >([]);
  const [copyExportState, setCopyExportState] = useState<"idle" | "copying" | "copied">("idle");

  useEffect(() => {
    const hd = session?.formatting?.headingDetails;
    if (hd) {
      setHeadingEdits({
        studentName: hd.studentName,
        instructorName: hd.instructorName,
        due: hd.due,
      });
    }
  }, [session?.formatting?.headingDetails]);

  useEffect(() => {
    void fetch(`/api/papers/${paperId}/coaching-examples`)
      .then(async (res) => (res.ok ? res.json() : null))
      .then((data: { examples?: string[] } | null) => {
        if (data?.examples?.length) setCoachingBlocklist(data.examples);
      })
      .catch(() => undefined);
  }, [paperId]);

  const load = useCallback(async (mode: "work" | "review" = "work") => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/papers/${paperId}/flow-checks/open`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode }),
      });
      const data = (await res.json()) as SessionView;
      if (!res.ok) {
        setError("Couldn't load flow checks.");
        return;
      }
      setSession(data);
      setArticleMessage(null);
      setArticleResults([]);
      if (data.flag) setDraft(data.flag.context.current);
    } finally {
      setLoading(false);
    }
  }, [paperId]);

  useEffect(() => {
    void load("work");
  }, [load]);

  useEffect(() => {
    setArticleMessage(null);
    setArticleResults([]);
    setArticleLoading(false);
  }, [session?.flag?.id]);

  function coachingCopyBlocked(text: string): boolean {
    return textMatchesCoachingExample(text, coachingBlocklist);
  }

  async function reapplyFormatting() {
    const fmt = session?.formatting;
    if (!fmt) return;
    setReapplying(true);
    setError(null);
    try {
      const readingDetails = fmt.missingDetails
        .map((title) => ({
          title,
          author: readingEdits[title]?.author?.trim() || undefined,
          year: readingEdits[title]?.year?.trim() || undefined,
        }))
        .filter((row) => row.author || row.year);
      const extraTitle = addedSource.title.trim();
      if (extraTitle) {
        readingDetails.push({
          title: extraTitle,
          author: addedSource.author.trim() || undefined,
          year: addedSource.year.trim() || undefined,
        });
      }
      const uncertainPicksList = (fmt.uncertainCitations ?? [])
        .map((row) => {
          const key = `${row.sectionKey}:${row.sentenceIndex}`;
          const readingTitle = uncertainPicks[key]?.trim();
          if (!readingTitle) return null;
          return { sectionKey: row.sectionKey, sentenceIndex: row.sentenceIndex, readingTitle };
        })
        .filter((row): row is NonNullable<typeof row> => Boolean(row));
      const headingDetails = fmt.mlaHeadingGaps
        ? {
            studentName: headingEdits.studentName.trim() || undefined,
            instructorName: headingEdits.instructorName.trim() || undefined,
            due: headingEdits.due.trim() || undefined,
          }
        : undefined;
      const res = await fetch(`/api/papers/${paperId}/flow-checks/formatting`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ readingDetails, uncertainPicks: uncertainPicksList, headingDetails }),
      });
      const data = (await res.json()) as SessionView & { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Couldn't re-apply formatting.");
        return;
      }
      setSession(data);
    } finally {
      setReapplying(false);
    }
  }

  async function findCitationArticles() {
    const flag = session?.flag;
    if (!flag || !shouldRenderCitationArticleSearchPanel(flag)) return;
    setArticleLoading(true);
    setError(null);
    setArticleMessage(null);
    setArticleResults([]);
    try {
      const res = await fetch(`/api/papers/${paperId}/flow-checks/citation-articles`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sentence:
            flag.type === "citation_count"
              ? `${flag.context.current} ${flag.reason}`.trim().slice(0, 2000)
              : flag.context.current,
          flagId: flag.id,
        }),
      });
      const data = (await res.json()) as {
        message?: string | null;
        articles?: { title: string; url: string; why: string; citeHint: string }[];
        error?: string;
      };
      if (!res.ok) {
        setError(data.error ?? "Couldn't search for articles right now.");
        return;
      }
      setArticleMessage(data.message ?? null);
      setArticleResults(data.articles ?? []);
    } finally {
      setArticleLoading(false);
    }
  }

  type AdvanceAction =
    | "fix"
    | "skip"
    | "final_pass_done"
    | "formatting_confirm"
    | "formatting_style"
    | "formatting_opt_in";

  async function advance(
    action: AdvanceAction,
    extra?: { formattingStyle?: "apa" | "mla" | "chicago" | "none"; formattingItem?: FormattingStageItem; formattingYes?: boolean },
  ) {
    setError(null);
    const body: Record<string, string | boolean> = { action };
    if (action === "formatting_style" && extra?.formattingStyle) {
      body.formattingStyle = extra.formattingStyle;
    }
    if (action === "formatting_opt_in" && extra?.formattingItem !== undefined && extra.formattingYes !== undefined) {
      body.formattingItem = extra.formattingItem;
      body.formattingYes = extra.formattingYes;
    }
    if (action === "fix") {
      if (!session?.flag?.id) return;
      if (!draft.trim()) {
        setError("Write your sentence before saving.");
        return;
      }
      if (coachingCopyBlocked(draft)) {
        setError(COACHING_PASTE_SAVE_ERROR);
        return;
      }
      body.flagId = session.flag.id;
      body.text = draft.trim();
    }
    if (action === "skip" && session?.flag?.id) {
      body.flagId = session.flag.id;
    }
    const res = await fetch(`/api/papers/${paperId}/flow-checks/advance`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = (await res.json()) as SessionView & { href?: string; error?: string };
    if (!res.ok) {
      if (data.error === COACHING_PASTE_SAVE_ERROR) {
        setError(COACHING_PASTE_SAVE_ERROR);
        return;
      }
      setError("Couldn't save. Your words are still in the box.");
      return;
    }
    setSession(data);
    setArticleMessage(null);
    setArticleResults([]);
    if (data.flag) setDraft(data.flag.context.current);
    else setDraft("");
  }

  if (loading && !session) {
    return (
      <p className="text-ds-muted" data-flow-reading>
        Pau is reading your paper…
      </p>
    );
  }

  if (session?.phase === "review") {
    return (
      <section className="space-y-4" data-flow-review>
        <h2 className="font-display text-2xl text-ds-ink">Review flags</h2>
        <p className="text-ds-muted">Fixed and skipped flags only. Read-only — you can&apos;t re-edit here.</p>
        <ul className="space-y-3">
          {(session.review ?? []).map((row) => (
            <li key={row.id} className="rounded-lg border border-ds-border bg-ds-surface px-4 py-3 text-sm">
              <p className="font-medium capitalize">{row.status}</p>
              <p className="mt-1 text-ds-muted">{row.reason}</p>
              <p className="mt-2">{row.sentence}</p>
            </li>
          ))}
        </ul>
        <Button type="button" variant="outline" onClick={() => void load("work")}>
          Back to flow checks
        </Button>
      </section>
    );
  }

  async function copyExportText() {
    if (!session?.exportCopyHref) return;
    setError(null);
    setCopyExportState("copying");
    try {
      const res = await fetch(session.exportCopyHref);
      if (res.status === 409) {
        setError("Finish formatting before you copy or download.");
        setCopyExportState("idle");
        return;
      }
      if (!res.ok) {
        setError("Could not load your paper text.");
        setCopyExportState("idle");
        return;
      }
      const text = await res.text();
      await navigator.clipboard.writeText(text);
      setCopyExportState("copied");
    } catch {
      setError("Could not copy to the clipboard.");
      setCopyExportState("idle");
    }
  }

  if (session?.phase === "export_step") {
    const fmt = session.formatting;
    return (
      <section className="space-y-4" data-flow-export-step>
        <p className="text-[16px] leading-[1.6] text-ds-ink">{session.message}</p>
        <FlowPanel title="Export">
          <div className="flex flex-col gap-3">
            {(session.exportChoices ?? []).map((choice) => {
              if (choice.id === "copy") {
                return (
                  <Button
                    key={choice.id}
                    type="button"
                    variant="outline"
                    data-flow-export-copy
                    disabled={copyExportState === "copying"}
                    onClick={() => void copyExportText()}
                  >
                    {copyExportState === "copied"
                      ? "Copied"
                      : copyExportState === "copying"
                        ? "Copying…"
                        : choice.label}
                    {choice.preferred ? " (assignment asks for this)" : ""}
                  </Button>
                );
              }
              return (
                <a key={choice.id} href={choice.href ?? "#"} className="ds-focus inline-flex">
                  <Button
                    type="button"
                    variant={choice.id === "pdf" ? "outline" : undefined}
                    data-flow-export={choice.id}
                  >
                    {choice.label}
                    {choice.preferred ? " (assignment asks for this)" : ""}
                  </Button>
                </a>
              );
            })}
          </div>
        </FlowPanel>
        {fmt?.formatSummary?.length ? (
          <FlowPanel title="What Pau applied">
            <ul className="list-disc pl-5 text-sm text-ds-muted">
              {fmt.formatSummary.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </FlowPanel>
        ) : null}
        {fmt?.uncertainCitations?.length ? (
          <FlowPanel title="Sentences that may still need a citation">
            <ul className="space-y-3 text-sm text-ds-muted">
              {fmt.uncertainCitations.map((row) => {
                const key = `${row.sectionKey}:${row.sentenceIndex}`;
                return (
                  <li key={key}>
                    <p>
                      {row.reason} &ldquo;{row.sentence}&rdquo;
                    </p>
                    <label className="mt-1 block text-ds-ink">
                      Source for this sentence
                      <select
                        className="mt-1 w-full rounded border border-ds-border bg-ds-surface px-2 py-1 text-sm"
                        value={uncertainPicks[key] ?? ""}
                        onChange={(e) => setUncertainPicks((prev) => ({ ...prev, [key]: e.target.value }))}
                      >
                        <option value="">Choose…</option>
                        {(fmt.readingTitles ?? []).map((title) => (
                          <option key={title} value={title}>
                            {title}
                          </option>
                        ))}
                      </select>
                    </label>
                  </li>
                );
              })}
            </ul>
          </FlowPanel>
        ) : null}
        {fmt?.mlaHeadingGaps ? (
          <FlowPanel title="Heading details">
            <p className="text-sm text-ds-muted">
              MLA papers need your name, instructor, course, and date. Course:{" "}
              {fmt.headingDetails?.course?.trim() || "not in assignment"}.
            </p>
            <div className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
              <label className="text-ds-muted">
                Your name
                <input
                  className="mt-1 w-full rounded border border-ds-border px-2 py-1 text-ds-ink"
                  value={headingEdits.studentName}
                  onChange={(e) => setHeadingEdits((prev) => ({ ...prev, studentName: e.target.value }))}
                />
              </label>
              <label className="text-ds-muted">
                Instructor
                <input
                  className="mt-1 w-full rounded border border-ds-border px-2 py-1 text-ds-ink"
                  value={headingEdits.instructorName}
                  onChange={(e) => setHeadingEdits((prev) => ({ ...prev, instructorName: e.target.value }))}
                />
              </label>
              <label className="text-ds-muted">
                Date
                <input
                  className="mt-1 w-full rounded border border-ds-border px-2 py-1 text-ds-ink"
                  value={headingEdits.due}
                  onChange={(e) => setHeadingEdits((prev) => ({ ...prev, due: e.target.value }))}
                />
              </label>
            </div>
          </FlowPanel>
        ) : null}
        {fmt?.missingDetails.length ? (
          <FlowPanel title="Add missing source details">
            <ul className="space-y-3 text-sm">
              {fmt.missingDetails.map((title) => (
                <li key={title} className="rounded border border-ds-border p-3">
                  <p className="font-medium text-ds-ink">{title}</p>
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    <label className="text-ds-muted">
                      Author
                      <input
                        className="mt-1 w-full rounded border border-ds-border px-2 py-1 text-ds-ink"
                        value={readingEdits[title]?.author ?? ""}
                        onChange={(e) =>
                          setReadingEdits((prev) => ({
                            ...prev,
                            [title]: { author: e.target.value, year: prev[title]?.year ?? "" },
                          }))
                        }
                      />
                    </label>
                    <label className="text-ds-muted">
                      Year
                      <input
                        className="mt-1 w-full rounded border border-ds-border px-2 py-1 text-ds-ink"
                        value={readingEdits[title]?.year ?? ""}
                        onChange={(e) =>
                          setReadingEdits((prev) => ({
                            ...prev,
                            [title]: { author: prev[title]?.author ?? "", year: e.target.value },
                          }))
                        }
                      />
                    </label>
                  </div>
                </li>
              ))}
            </ul>
          </FlowPanel>
        ) : null}
        <FlowPanel title="Add a source that was not saved">
          <div className="grid gap-2 text-sm sm:grid-cols-3">
            <label className="text-ds-muted sm:col-span-3">
              Title
              <input
                className="mt-1 w-full rounded border border-ds-border px-2 py-1 text-ds-ink"
                value={addedSource.title}
                onChange={(e) => setAddedSource((prev) => ({ ...prev, title: e.target.value }))}
              />
            </label>
            <label className="text-ds-muted">
              Author
              <input
                className="mt-1 w-full rounded border border-ds-border px-2 py-1 text-ds-ink"
                value={addedSource.author}
                onChange={(e) => setAddedSource((prev) => ({ ...prev, author: e.target.value }))}
              />
            </label>
            <label className="text-ds-muted">
              Year
              <input
                className="mt-1 w-full rounded border border-ds-border px-2 py-1 text-ds-ink"
                value={addedSource.year}
                onChange={(e) => setAddedSource((prev) => ({ ...prev, year: e.target.value }))}
              />
            </label>
          </div>
        </FlowPanel>
        {fmt?.missingDetails.length ||
        fmt?.uncertainCitations?.length ||
        addedSource.title.trim() ||
        fmt?.mlaHeadingGaps ? (
          <Button
            type="button"
            data-flow-formatting-reapply
            disabled={reapplying}
            onClick={() => void reapplyFormatting()}
          >
            {reapplying ? "Re-applying…" : "Re-apply formatting"}
          </Button>
        ) : null}
        <div className="flex flex-wrap items-center gap-4" data-flow-formatting-footer>
          <Link
            href={`/app/papers/${paperId}/pau-grade`}
            className="ds-focus text-sm text-ds-muted"
            data-flow-pau-grade-link
          >
            Pau&apos;s grade (optional)
          </Link>
          <Link href={`/app/papers/${paperId}`} className="ds-focus text-[16px] font-semibold text-ds-ink">
            Back to the skeleton
          </Link>
        </div>
      </section>
    );
  }

  if (session?.phase === "formatting_style_pick") {
    return (
      <section className="space-y-4" data-flow-formatting-style-pick>
        <p className="text-[16px] leading-[1.6] text-ds-ink">{session.message}</p>
        <FlowPanel>
          <div className="flex flex-wrap gap-3">
            {(
              [
                ["apa", "APA"],
                ["mla", "MLA"],
                ["chicago", "Chicago"],
                ["none", "No preference"],
              ] as const
            ).map(([key, label]) => (
              <Button
                key={key}
                type="button"
                data-flow-formatting-style={key}
                variant="outline"
                onClick={() => void advance("formatting_style", { formattingStyle: key })}
              >
                {label}
              </Button>
            ))}
          </div>
        </FlowPanel>
      </section>
    );
  }

  if (session?.phase === "formatting_opt_in") {
    const pending = session.pendingFormattingItems ?? [];
    const item = pending[0];
    if (!item) {
      return (
        <section className="space-y-4" data-flow-formatting-opt-in>
          <p className="text-ds-muted">Loading…</p>
          <Button type="button" variant="outline" onClick={() => void load("work")}>
            Refresh
          </Button>
        </section>
      );
    }
    return (
      <section className="space-y-4" data-flow-formatting-opt-in>
        <p className="text-[16px] leading-[1.6] text-ds-ink">{session.message}</p>
        <p className="font-display text-xl text-ds-ink" data-flow-formatting-opt-in-item={item}>
          Add {FORMATTING_ITEM_LABELS[item]}?
        </p>
        <FlowPanel>
          <div className="flex flex-wrap gap-3">
            <Button
              type="button"
              data-flow-formatting-opt-in-yes
              onClick={() => void advance("formatting_opt_in", { formattingItem: item, formattingYes: true })}
            >
              Yes
            </Button>
            <Button
              type="button"
              variant="outline"
              data-flow-formatting-opt-in-no
              onClick={() => void advance("formatting_opt_in", { formattingItem: item, formattingYes: false })}
            >
              No
            </Button>
          </div>
        </FlowPanel>
      </section>
    );
  }

  if (session?.phase === "formatting_prompt") {
    const flowNote = session.flowCleanNote ?? session.message ?? FLOW_CLEAN_DECLARATION;
    const question =
      session.phase === "formatting_prompt" ? (session.message ?? FLOW_FORMATTING_QUESTION) : FLOW_FORMATTING_QUESTION;
    return (
      <section className="space-y-4" data-flow-formatting-prompt>
        <p className="text-[16px] leading-[1.6] text-ds-ink" data-flow-flow-clean>
          {flowNote}
        </p>
        {session.formattingStyle ? (
          <p className="text-sm text-ds-muted" data-flow-formatting-style-label>
            Style: {session.formattingStyle}
          </p>
        ) : null}
        <p className="font-display text-xl text-ds-ink" data-flow-formatting-question>
          {question}
        </p>
        <FlowPanel>
          <div className="flex flex-wrap gap-3">
            <Button type="button" data-flow-formatting-confirm onClick={() => void advance("formatting_confirm")}>
              Yes — apply formatting
            </Button>
            <Button type="button" variant="outline" data-flow-review-flags onClick={() => void load("review")}>
              Review a flag
            </Button>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-4" data-flow-formatting-footer>
            <Link
              href={`/app/papers/${paperId}/pau-grade`}
              className="ds-focus text-sm text-ds-muted"
              data-flow-pau-grade-link
            >
              Pau&apos;s grade (optional)
            </Link>
            <Link href={`/app/papers/${paperId}`} className="ds-focus text-sm font-semibold text-ds-ink">
              Back to the skeleton
            </Link>
          </div>
        </FlowPanel>
      </section>
    );
  }

  if (session?.phase === "flow_clean") {
    const flowNote = session.message ?? FLOW_CLEAN_DECLARATION;
    return (
      <section className="space-y-4" data-flow-flow-clean-panel>
        <p className="text-[16px] leading-[1.6] text-ds-ink" data-flow-flow-clean>
          {flowNote}
        </p>
        <FlowPanel>
          <div className="flex flex-wrap gap-3">
            <Button type="button" data-flow-final-pass-done onClick={() => void advance("final_pass_done")}>
              Continue to formatting
            </Button>
            <Button type="button" variant="outline" data-flow-review-flags onClick={() => void load("review")}>
              Review a flag
            </Button>
          </div>
        </FlowPanel>
      </section>
    );
  }

  const flag = session?.flag;
  if (!flag) {
    return (
      <section className="space-y-4">
        <p className="text-ds-muted">No open flags right now.</p>
        <Button type="button" variant="outline" onClick={() => void load("work")}>
          Refresh
        </Button>
      </section>
    );
  }

  return (
    <FlowCheckFlagPanel
      paperId={paperId}
      flag={flag}
      draft={draft}
      onDraftChange={setDraft}
      error={error}
      onFix={() => void advance("fix")}
      onSkip={() => void advance("skip")}
      onFindArticles={() => void findCitationArticles()}
      articleLoading={articleLoading}
      articleMessage={articleMessage}
      articleResults={articleResults}
    />
  );
}

function FlowPanel({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <div className="rounded-lg border border-ds-border bg-ds-surface px-4 py-3">
      {title ? <p className="font-medium text-ds-ink">{title}</p> : null}
      {children}
    </div>
  );
}