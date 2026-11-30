import { BillingPage } from "@/components/billing/billing-page";
import { requireUser } from "@/lib/auth/require-user";
import { creditProfileColumns, visiblePaperCredits } from "@/lib/papers/credit-balance";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Billing" };

export default async function BillingRoute() {
  const access = await requireUser("/app/billing");
  if (access.kind !== "user") return <BillingPage />;

  const supabase = await createClient();
  const [{ data: profile }, { data: purchases }] = await Promise.all([
    supabase.from("profiles").select(creditProfileColumns).eq("user_id", access.session.id).maybeSingle(),
    supabase
      .from("purchases")
      .select("id, kind, amount_cents, status, created_at")
      .eq("user_id", access.session.id)
      .order("created_at", { ascending: false }),
  ]);

  return (
    <BillingPage
      credits={visiblePaperCredits(profile)}
      purchases={(purchases ?? []).map((row) => ({
        id: String(row.id),
        kind: String(row.kind),
        amount_cents: Number(row.amount_cents ?? 0),
        status: String(row.status),
        created_at: String(row.created_at ?? ""),
      }))}
    />
  );
}
