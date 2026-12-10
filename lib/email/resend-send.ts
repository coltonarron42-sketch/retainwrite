import { Resend } from "resend";
import { getResendFrom, getResendApiKey } from "@/lib/env";

export async function sendResendEmail(input: {
  to: string;
  subject: string;
  html: string;
  pdfBase64: string;
  pdfFilename?: string;
  marketingTipsOptIn?: boolean;
}): Promise<{ ok: true } | { ok: false; message: string }> {
  const apiKey = getResendApiKey();
  const from = getResendFrom();
  if (!apiKey || !from) {
    return { ok: false, message: "Email is not configured." };
  }
  const resend = new Resend(apiKey);
  const { error } = await resend.emails.send({
    from,
    to: input.to,
    subject: input.subject,
    html: input.html,
    attachments: [
      {
        filename: input.pdfFilename ?? "pau-estimated-grade.pdf",
        content: Buffer.from(input.pdfBase64, "base64"),
      },
    ],
    tags: input.marketingTipsOptIn
      ? [{ name: "checker_writing_tips_opt_in", value: "true" }]
      : undefined,
  });
  if (error) {
    return { ok: false, message: error.message };
  }
  return { ok: true };
}