import { AiCheckerClaimClient } from "@/components/ai-checker/ai-checker-claim-client";
import { requireUser } from "@/lib/auth/require-user";
import { hasStripeConfig } from "@/lib/env";

export const metadata = { title: "Start coaching on your draft" };

export default async function AiCheckerClaimPage() {
  await requireUser("/ai-checker/claim");

  return (
    <div className="min-h-screen bg-[#0c1018] px-5 py-16 font-ds-sans text-[#e9e4da]" data-ai-checker-claim-page>
      <div className="mx-auto max-w-lg">
        <h1 className="font-display text-2xl text-[#f4f0e8]">Want help making it better?</h1>
        <p className="mt-3 text-sm leading-relaxed text-[#b8c0d0]">
          We&apos;re loading your draft into Retain and Write so you can revise it sentence by sentence with Pau.
        </p>
        <div className="mt-8">
          <AiCheckerClaimClient stripeConfigured={hasStripeConfig()} />
        </div>
      </div>
    </div>
  );
}