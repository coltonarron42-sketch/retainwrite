import { NextResponse } from "next/server";
import { validateAiCheckerEmailReportBody } from "@/lib/ai-checker/email-report-schema";
import { computeWritingSignals } from "@/lib/ai-checker/writing-signals";
import { buildAiCheckerReportEmailHtml } from "@/lib/ai-checker/report-email-html";
import {
  aiCheckerEmailRateLimited,
  hashAiCheckerClientIp,
  recordAiCheckerEmailAttempt,
} from "@/lib/ai-checker/rate-limit";
import { sendResendEmail } from "@/lib/email/resend-send";
import { hasResendConfig } from "@/lib/env";

export const runtime = "nodejs";

function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]!.trim();
  return request.headers.get("x-real-ip") ?? "anonymous";
}

export async function POST(request: Request) {
  if (!hasResendConfig()) {
    return NextResponse.json({ error: "Email delivery is not available." }, { status: 503 });
  }

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const parsed = validateAiCheckerEmailReportBody(raw);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }

  const ipHash = hashAiCheckerClientIp(clientIp(request));
  if (aiCheckerEmailRateLimited(ipHash)) {
    return NextResponse.json(
      { error: "Too many email requests from this connection. Wait a few minutes and try again." },
      { status: 429 },
    );
  }
  recordAiCheckerEmailAttempt(ipHash);

  const signals = computeWritingSignals(parsed.draftText);
  const html = buildAiCheckerReportEmailHtml({
    snapshot: parsed.snapshot,
    signals,
    rubricGradeNotice: parsed.rubricGradeNotice,
  });

  const sent = await sendResendEmail({
    to: parsed.email,
    subject: "Your RetainWrite checker report",
    html,
    pdfBase64: parsed.pdfBase64,
    marketingTipsOptIn: parsed.marketingTipsOptIn,
  });

  if (!sent.ok) {
    return NextResponse.json({ error: sent.message }, { status: 502 });
  }

  return NextResponse.json({ ok: true });
}