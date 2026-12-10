"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { parseCheckoutReturnPath } from "@/lib/billing/checkout-return-path";
import { AI_CHECKER_PENDING_CLAIM_STORAGE_KEY } from "@/lib/ai-checker/copy";

export function BillingSuccessContinue({ returnPath }: { returnPath?: string | null }) {
  const [target, setTarget] = useState<string | null>(null);

  useEffect(() => {
    const fromQuery = parseCheckoutReturnPath(returnPath ?? null);
    if (fromQuery) {
      setTarget(fromQuery);
      return;
    }
    try {
      const raw = sessionStorage.getItem(AI_CHECKER_PENDING_CLAIM_STORAGE_KEY);
      if (raw) setTarget("/ai-checker/claim");
    } catch {
      // ignore
    }
  }, [returnPath]);

  useEffect(() => {
    if (!target) return;
    const timer = window.setTimeout(() => {
      window.location.assign(target);
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [target]);

  if (!target) {
    return (
      <div className="mt-8 flex flex-wrap gap-3">
        <Button asChild variant="secondary">
          <Link href="/app">Go to dashboard</Link>
        </Button>
        <Button asChild variant="outline">
          <Link href="/app/papers/new">Start a paper</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="mt-8 space-y-3" data-billing-success-continue>
      <p className="text-sm text-rw-ink/65" role="status">
        Taking you back to finish your checker draft…
      </p>
      <Button asChild variant="secondary">
        <Link href={target}>Continue now</Link>
      </Button>
    </div>
  );
}