"use client";

import { useCallback, useEffect, useState } from "react";
import {
  isUnauthorizedDeliverableResponse,
  shouldSkipPauGradeDeliverableFetch,
} from "@/lib/pau-grade/deliverable-client";
import { onSignedOut } from "@/lib/session/signedOut";

type Phase = "loading" | "empty" | "pending" | "ready" | "failed";

type DeliverableStatus = {
  ok?: boolean;
  phase?: string;
  status?: "pending" | "ready" | "failed";
  ready?: boolean;
};

const ensuring = new Map<string, Promise<DeliverableStatus | null>>();

async function readStatus(paperId: string): Promise<DeliverableStatus | null> {
  if (shouldSkipPauGradeDeliverableFetch()) return null;
  const res = await fetch(`/api/papers/${paperId}/pau-grade/deliverable`);
  if (isUnauthorizedDeliverableResponse(res.status)) return null;
  return (await res.json()) as DeliverableStatus;
}

function ensureDeliverable(paperId: string): Promise<DeliverableStatus | null> {
  if (shouldSkipPauGradeDeliverableFetch()) return Promise.resolve(null);
  const current = ensuring.get(paperId);
  if (current) return current;
  const job = fetch(`/api/papers/${paperId}/pau-grade/deliverable`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ retry: true }),
  })
    .then((res) => {
      if (isUnauthorizedDeliverableResponse(res.status)) return null;
      return res.json() as Promise<DeliverableStatus>;
    })
    .finally(() => {
      ensuring.delete(paperId);
    });
  ensuring.set(paperId, job);
  return job;
}

/** Downloads the stored hand-graded file once it matches the latest grade. */
export function HandGradedExportActions({
  paperId,
  labels = { docx: "Graded Word", pdf: "Graded PDF" },
}: {
  paperId: string;
  labels?: { docx: string; pdf: string };
}) {
  const [phase, setPhase] = useState<Phase>("loading");

  const apply = useCallback((data: DeliverableStatus | null) => {
    if (!data) {
      setPhase("empty");
      return;
    }
    if (!data.ok && data.phase === "empty") {
      setPhase("empty");
      return;
    }
    if (data.status === "ready" && data.ready !== false) {
      setPhase("ready");
      return;
    }
    if (data.status === "failed") {
      setPhase("failed");
      return;
    }
    setPhase("pending");
  }, []);

  const retry = useCallback(async () => {
    if (shouldSkipPauGradeDeliverableFetch()) {
      setPhase("empty");
      return;
    }
    setPhase("pending");
    try {
      apply(await ensureDeliverable(paperId));
    } catch {
      setPhase("failed");
    }
  }, [apply, paperId]);

  useEffect(() => {
    let cancel = false;
    const stop = () => {
      cancel = true;
      setPhase("empty");
    };
    const offSignedOut = onSignedOut(stop);
    (async () => {
      if (shouldSkipPauGradeDeliverableFetch()) {
        if (!cancel) setPhase("empty");
        return;
      }
      try {
        const data = await readStatus(paperId);
        if (cancel) return;
        if (!data) {
          setPhase("empty");
          return;
        }
        if (!data.ok && data.phase === "empty") {
          setPhase("empty");
          return;
        }
        if (data.status === "ready" && data.ready !== false) {
          setPhase("ready");
          return;
        }
        if (data.status === "failed") {
          setPhase("failed");
          return;
        }
        if (shouldSkipPauGradeDeliverableFetch()) {
          setPhase("empty");
          return;
        }
        setPhase("pending");
        const next = await ensureDeliverable(paperId);
        if (!cancel) apply(next);
      } catch {
        if (!cancel) setPhase("failed");
      }
    })();
    return () => {
      cancel = true;
      offSignedOut();
    };
  }, [apply, paperId]);

  if (phase === "empty" || phase === "loading") return null;

  if (phase === "pending") {
    return (
      <p className="text-[13px] font-semibold text-ds-muted" data-pau-grade-pdf-generating>
        Generating
      </p>
    );
  }

  if (phase === "failed") {
    return (
      <div className="text-[13px] text-ds-ink" data-pau-grade-pdf-failed>
        <p className="font-semibold">PDF failed</p>
        <button
          type="button"
          className="mt-1 font-semibold text-ds-accent underline"
          data-pau-grade-pdf-retry
          onClick={() => void retry()}
        >
          Retry PDF
        </button>
      </div>
    );
  }

  const pdfHref = `/api/papers/${paperId}/pau-grade/hand-export?format=pdf`;
  const docxHref = `/api/papers/${paperId}/pau-grade/hand-export?format=docx`;
  return (
    <div data-paper-hand-export>
      <p className="text-[13px] font-semibold text-[#2d5a3d]" data-pau-grade-pdf-ready>
        PDF ready
      </p>
      <div className="mt-2 flex flex-wrap gap-4">
        <a
          href={docxHref}
          className="ds-focus text-[16px] font-semibold text-ds-ink underline decoration-ds-accent decoration-2 underline-offset-4"
          data-hand-export-docx
        >
          {labels.docx}
        </a>
        <a
          href={pdfHref}
          className="ds-focus text-[16px] font-semibold text-ds-ink underline decoration-ds-accent decoration-2 underline-offset-4"
          data-hand-export-pdf
        >
          {labels.pdf}
        </a>
      </div>
    </div>
  );
}