import type { Metadata } from "next";
import { AiCheckerLanding } from "@/components/ai-checker/ai-checker-landing";
import { aiCheckerFaqPageJsonLd } from "@/lib/ai-checker/faq-json-ld";
import { hasResendConfig } from "@/lib/env";

const TITLE = "AI Detector for Student Papers: Does It Sound Like You?";
const DESCRIPTION =
  "Paste your draft and get a 0–100 signal-strength score on seven writing signals, with quoted lines and coaching questions. Free to check, no account.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: {
    canonical: "https://www.retainwrite.com/ai-checker",
  },
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    url: "https://www.retainwrite.com/ai-checker",
  },
};

export default function AiCheckerPage() {
  const faqJsonLd = aiCheckerFaqPageJsonLd();
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }}
      />
      <AiCheckerLanding emailReportEnabled={hasResendConfig()} />
    </>
  );
}