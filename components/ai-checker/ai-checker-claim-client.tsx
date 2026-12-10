"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { clearAiCheckerPendingClaim, readAiCheckerPendingClaim } from "@/lib/ai-checker/pending-claim";
export function AiCheckerClaimClient() {
  const router = useRouter();
  const started = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const pending = readAiCheckerPendingClaim();
    if (!pending) {
      setError("We couldn't find your checker draft. Run a new check and choose help making it better.");
      setBusy(false);
      return;
    }

    void (async () => {
      try {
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
        if (!res.ok || !data.redirectUrl) {
          setError(data.error ?? "We couldn't start your paper. Try again.");
          setBusy(false);
          return;
        }
        clearAiCheckerPendingClaim();
        router.replace(data.redirectUrl);
      } catch {
        setError("We couldn't reach the server. Try again.");
        setBusy(false);
      }
    })();
  }, [router]);

  if (busy && !error) {
    return (
      <p className="text-[#c5cdd9]" role="status" data-ai-checker-claim-busy>
        Setting up your paper for sentence-by-sentence coaching…
      </p>
    );
  }

  if (error) {
    return (
      <div className="space-y-4" data-ai-checker-claim-error>
        <p className="text-[#f0ebe3]" role="alert">
          {error}
        </p>
        <Link href="/ai-checker" className="font-semibold text-[#c9a227] underline">
          Back to the checker
        </Link>
      </div>
    );
  }

  return (
    <p className="text-[#c5cdd9]" role="status">
      Redirecting to your paper…
    </p>
  );
}