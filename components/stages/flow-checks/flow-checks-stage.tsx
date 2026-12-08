"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { textMatchesCoachingExample } from "@/lib/flow-checks/example-paste-guard";
import { FLOW_EXHAUSTED_MESSAGE } from "@/lib/flow-checks/progress";
import { COACHING_PASTE_SAVE_ERROR } from "@/lib/papers/coaching-draft-save-block";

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
  phase: "flag" | "exhausted" | "review" | "final_pass";
  flag?: FlagView;
  message?: string;
  review?: ReviewRow[];
  readOnly?: boolean;
};

export function FlowChecksStage({ paperId }: { paperId: string }) {
  const router = useRouter();
  const [session, setSession] = useState<SessionView | null>(null);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [coachingBlocklist, setCoachingBlocklist] = useState<string[]>([]);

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
      if (data.flag) setDraft(data.flag.context.current);
    } finally {
      setLoading(false);
    }
  }, [paperId]);

  useEffect(() => {
    void load("work");
  }, [load]);

  function coachingCopyBlocked(text: string): boolean {
    return textMatchesCoachingExample(text, coachingBlocklist);
  }

  async function advance(action: "fix" | "skip" | "final_pass_done" | "grade") {
    setError(null);
    const body: Record<string, string> = { action };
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
    if (action !== "grade" && session?.flag?.id && action !== "final_pass_done") {
      body.flagId = session.flag.id;
    }
    const res = await fetch(`/api/papers/${paperId}/flow-checks/advance`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = (await res.json()) as SessionView & { href?: string; error?: string };
    if (action === "grade" && data.href) {
      router.push(data.href);
      return;
    }
    if (!res.ok) {
      if (data.error === COACHING_PASTE_SAVE_ERROR) {
        setError(COACHING_PASTE_SAVE_ERROR);
        return;
      }
      setError("Couldn't save. Your words are still in the box.");
      return;
    }
    setSession(data);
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

  if (session?.phase === "final_pass") {
    return (
      <section className="space-y-4" data-flow-final-pass>
        <p className="text-[16px] leading-[1.6] text-ds-ink">{session.message}</p>
        <Button type="button" data-flow-final-pass-done onClick={() => void advance("final_pass_done")}>
          Continue
        </Button>
      </section>
    );
  }

  if (session?.phase === "exhausted") {
    return (
      <section className="space-y-4" data-flow-exhausted>
        <p className="font-display text-2xl text-ds-ink">{session.message ?? FLOW_EXHAUSTED_MESSAGE}</p>
        <div className="flex flex-wrap gap-3">
          <Button type="button" variant="outline" data-flow-review-flags onClick={() => void load("review")}>
            Review a flag
          </Button>
          <Button type="button" data-flow-pau-grade onClick={() => void advance("grade")}>
            See Pau&apos;s grade
          </Button>
        </div>
        <Link href={`/app/papers/${paperId}`} className="ds-focus inline-block text-ds-ink">
          Back to the skeleton
        </Link>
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
    <section className="space-y-4" data-flow-flag>
      <p className="text-[13px] font-semibold uppercase tracking-[0.08em] text-ds-muted">{flag.sectionTitle}</p>
      <p className="text-ds-ink">{flag.reason}</p>
      {flag.structureNote ? (
        <p className="text-sm text-ds-muted" data-flow-structure>
          {flag.structureNote}
        </p>
      ) : null}
      {flag.leadIn ? <p className="text-sm text-ds-muted">{flag.leadIn}</p> : null}
      {flag.exampleSentence ? (
        <p
          className={`text-sm text-ds-muted ${flag.exampleProtected ? "select-none" : ""}`}
          data-flow-example
          data-flow-example-protected={flag.exampleProtected ? "true" : undefined}
          onCopy={flag.exampleProtected ? (event) => event.preventDefault() : undefined}
          onCut={flag.exampleProtected ? (event) => event.preventDefault() : undefined}
          onContextMenu={flag.exampleProtected ? (event) => event.preventDefault() : undefined}
        >
          {flag.exampleSentence}
        </p>
      ) : null}
      <div className="space-y-2 rounded-lg border border-ds-border bg-ds-surface px-4 py-3 text-[15px] leading-[1.6]" data-flow-context>
        {flag.context.prev ? <p className="text-ds-muted">{flag.context.prev}</p> : null}
        <p className="font-medium text-ds-ink" data-flow-flagged-sentence>
          {flag.context.current}
        </p>
        {flag.context.next ? <p className="text-ds-muted">{flag.context.next}</p> : null}
      </div>
      <label className="block text-sm font-medium text-ds-ink">
        Your revision
        <Textarea
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          className="mt-2"
          rows={3}
          data-flow-edit
        />
      </label>
      {error ? <p className="text-sm text-red-700">{error}</p> : null}
      <div className="flex flex-wrap gap-3">
        <Button type="button" data-flow-fix onClick={() => void advance("fix")}>
          Fix
        </Button>
        <Button type="button" variant="outline" data-flow-skip onClick={() => void advance("skip")}>
          Skip / Continue anyway
        </Button>
      </div>
    </section>
  );
}