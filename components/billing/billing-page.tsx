"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { getDemoProfile, listDemoPurchases, type DemoProfile } from "@/lib/demo/store";
import { formatUsd } from "@/lib/utils";

type ListedPurchase = {
  id: string;
  kind: string;
  amount_cents: number;
  status: string;
  created_at: string;
};

export function BillingPage({
  credits,
  purchases: accountPurchases,
}: {
  /** Same balance as My Papers. Null omits the line. */
  credits?: number | null;
  purchases?: ListedPurchase[];
} = {}) {
  const live = credits !== undefined || accountPurchases !== undefined;
  const [profile, setProfile] = useState<DemoProfile | null>(null);
  const [purchases, setPurchases] = useState<ListedPurchase[]>(accountPurchases ?? []);

  useEffect(() => {
    if (live) return;
    setProfile(getDemoProfile());
    setPurchases(listDemoPurchases());
  }, [live]);

  const shownCredits = live ? credits : (profile?.paper_credits ?? 0);
  const shownPurchases = live ? (accountPurchases ?? []) : purchases;

  return (
    <div className="mx-auto max-w-2xl px-5 py-12 md:px-8">
      <h1 className="font-display text-4xl text-rw-ink">Billing</h1>
      {shownCredits == null ? null : (
        <p className="mt-2 text-rw-ink/65">
          Paper credits remaining:{" "}
          <span className="font-semibold text-rw-ink">{shownCredits}</span>
        </p>
      )}
      <Button asChild className="mt-6" variant="secondary">
        <Link href="/app/papers/new">Buy a paper or pack</Link>
      </Button>

      <h2 className="mt-12 text-lg font-semibold text-rw-ink">Purchase history</h2>
      <ul className="mt-4 divide-y divide-rw-ink/10 border-y border-rw-ink/10">
        {shownPurchases.length === 0 && (
          <li className="py-6 text-sm text-rw-ink/55">No purchases yet.</li>
        )}
        {shownPurchases.map((p) => (
          <li key={p.id} className="flex justify-between py-3 text-sm">
            <span>
              {p.kind} · {p.status}
            </span>
            <span>{formatUsd(p.amount_cents)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
