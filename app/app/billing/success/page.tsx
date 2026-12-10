import { BillingSuccessContinue } from "@/components/billing/billing-success-continue";
import { parseCheckoutReturnPath } from "@/lib/billing/checkout-return-path";

export const metadata = { title: "Payment success" };

type Props = {
  searchParams: Promise<{ session_id?: string; return?: string }>;
};

export default async function BillingSuccessPage({ searchParams }: Props) {
  const { session_id, return: returnParam } = await searchParams;
  const returnPath = parseCheckoutReturnPath(returnParam ?? null);

  return (
    <div className="mx-auto max-w-lg px-5 py-16 md:px-8">
      <p className="text-xs font-semibold uppercase tracking-wider text-rw-teal">
        Checkout
      </p>
      <h1 className="mt-2 font-display text-4xl text-rw-ink">You&apos;re set</h1>
      <p className="mt-3 text-rw-ink/65">
        {session_id
          ? "Stripe confirmed your payment. Credits or your new paper will appear once the webhook finishes."
          : "Payment recorded. Head to your dashboard to start writing."}
      </p>
      <BillingSuccessContinue returnPath={returnPath ?? returnParam ?? null} />
    </div>
  );
}
