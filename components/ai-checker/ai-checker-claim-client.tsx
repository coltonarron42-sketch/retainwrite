"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { CheckoutOptions } from "@/components/billing/checkout-options";
import { AI_CHECKER_CLAIM_PATH } from "@/lib/ai-checker/copy";
import {
  AI_CHECKER_CLAIM_402_MAX_ATTEMPTS,
  AI_CHECKER_CLAIM_402_RETRY_MS,
  delay,
} from "@/lib/ai-checker/claim-retry";
import { clearAiCheckerLastResult } from "@/lib/ai-checker/last-result-session";
import { readAiCheckerLastClaimToken } from "@/lib/ai-checker/last-claim-token";
import { clearAiCheckerPendingClaim, readAiCheckerPendingClaim } from "@/lib/ai-checker/pending-claim";

type Phase = "loading" | "paywall" | "error" | "redirecting" | "already_claimed" | "start_new_check";

async function readRedirectFromResponse(res: Response): Promise<string | null> {
  if (!res.ok) return null;
  const data = (await res.json()) as { redirectUrl?: string };
  return typeof data.redirectUrl === "string" ? data.redirectUrl : null;
}

async function resumeClaimedPaper(claimToken: string): Promise<string | null> {
  const res = await fetch(`/api/ai-checker/claim/resume?token=${encodeURIComponent(claimToken)}`);
  return readRedirectFromResponse(res);
}

async function recentClaimedPaper(): Promise<string | null> {
  const res = await fetch("/api/ai-checker/claim/recent");
  return readRedirectFromResponse(res);
}

export function AiCheckerClaimClient({
  stripeConfigured,
}: {
  stripeConfigured: boolean;
}) {
  const router = useRouter();
  const attemptRef = useRef(0);
  const [phase, setPhase] = useState<Phase>("loading");
  const [error, setError] = useState<string | null>(null);
  const [resumeHref, setResumeHref] = useState<string | null>(null);

  const runClaim = useCallback(async () => {
    const pending = readAiCheckerPendingClaim();
    if (!pending) {
      setPhase("loading");
      const lastToken = readAiCheckerLastClaimToken();
      if (lastToken) {
        const fromToken = await resumeClaimedPaper(lastToken);
        if (fromToken) {
          setResumeHref(fromToken);
          setPhase("already_claimed");
          return;
        }
      }
      const fromAccount = await recentClaimedPaper();
      if (fromAccount) {
        setResumeHref(fromAccount);
        setPhase("already_claimed");
        return;
      }
      setPhase("start_new_check");
      return;
    }

    setPhase("loading");
    setError(null);
    try {
      for (let attempt = 0; attempt < AI_CHECKER_CLAIM_402_MAX_ATTEMPTS; attempt++) {
        const res = await fetch("/api/ai-checker/claim", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            claimToken: pending.claimToken,
            draftText: pending.draftText,
            rubricText: pending.rubricText,
            snapshot: pending.snapshot,
            rubricGradeNotice: pending.rubricGradeNotice,
          }),
        });
        const data = (await res.json()) as { ok?: boolean; redirectUrl?: string; error?: string };
        if (res.status === 402) {
          if (attempt < AI_CHECKER_CLAIM_402_MAX_ATTEMPTS - 1) {
            await delay(AI_CHECKER_CLAIM_402_RETRY_MS);
            continue;
          }
          setPhase("paywall");
          return;
        }
        if (!res.ok || !data.redirectUrl) {
          setError(data.error ?? "We couldn't start your paper. Try again.");
          setPhase("error");
          return;
        }
        clearAiCheckerPendingClaim();
        clearAiCheckerLastResult();
        setPhase("redirecting");
        router.replace(data.redirectUrl);
        return;
      }
    } catch {
      setError("We couldn't reach the server. Try again.");
      setPhase("error");
    }
  }, [router]);

  useEffect(() => {
    attemptRef.current += 1;
    void runClaim();
  }, [runClaim]);

  if (phase === "paywall") {
    return (
      <div data-ai-checker-claim-paywall>
        <p className="mb-6 text-sm leading-relaxed text-[#b8c0d0]">
          Add a paper credit to load this checker draft into sentence-by-sentence coaching. Your draft stays saved in
          this browser until you finish checkout.
        </p>
        <CheckoutOptions
          demoMode={!stripeConfigured}
          stripeConfigured={stripeConfigured}
          cancelPath={AI_CHECKER_CLAIM_PATH}
          afterCheckoutPath={AI_CHECKER_CLAIM_PATH}
        />
      </div>
    );
  }

  if (phase === "already_claimed" && resumeHref) {
    return (
      <div className="space-y-4" data-ai-checker-claim-resume>
        <p className="text-[#f0ebe3]">
          You already brought this checker draft into RetainWrite. Open your paper to keep coaching where you left off.
        </p>
        <div className="flex flex-wrap items-center gap-4">
          <Link
            href={resumeHref}
            className="rounded-2xl bg-[#c9a227] px-5 py-2.5 text-sm font-semibold text-[#1a1408]"
          >
            Open your paper
          </Link>
          <Link href="/ai-checker" className="font-semibold text-[#c9a227] underline">
            Back to the checker
          </Link>
        </div>
      </div>
    );
  }

  if (phase === "start_new_check") {
    return (
      <div className="space-y-4" data-ai-checker-claim-new-check>
        <p className="text-[#f0ebe3]">
          We couldn&apos;t find a checker draft in this browser. Run a new check and choose help making it better.
        </p>
        <Link
          href="/ai-checker"
          className="inline-block rounded-2xl bg-[#c9a227] px-5 py-2.5 text-sm font-semibold text-[#1a1408]"
        >
          Go to the checker
        </Link>
      </div>
    );
  }

  if (phase === "error" && error) {
    return (
      <div className="space-y-4" data-ai-checker-claim-error>
        <p className="text-[#f0ebe3]" role="alert">
          {error}
        </p>
        <div className="flex flex-wrap items-center gap-4">
          <button
            type="button"
            className="rounded-2xl bg-[#c9a227] px-5 py-2.5 text-sm font-semibold text-[#1a1408]"
            onClick={() => {
              attemptRef.current += 1;
              void runClaim();
            }}
          >
            Try again
          </button>
          <Link href="/ai-checker" className="font-semibold text-[#c9a227] underline">
            Back to the checker
          </Link>
        </div>
      </div>
    );
  }

  if (phase === "loading") {
    return (
      <p className="text-[#c5cdd9]" role="status" data-ai-checker-claim-busy>
        Setting up your paper for sentence-by-sentence coaching…
      </p>
    );
  }

  return (
    <p className="text-[#c5cdd9]" role="status">
      Redirecting to your paper…
    </p>
  );
}