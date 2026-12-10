import { z } from "zod";
import { AI_CHECKER_MAX_CHARS } from "@/lib/ai-checker/limits";
import type { PauGradeSnapshot } from "@/lib/pau-grade/types";
import { sanitizeAiCheckerClaimSnapshot } from "@/lib/ai-checker/sanitize-claim-snapshot";

const snapshotSchema = z.custom<PauGradeSnapshot>((value) => typeof value === "object" && value !== null);

export function validateAiCheckerEmailReportBody(
  raw: unknown,
):
  | {
      ok: true;
      email: string;
      marketingTipsOptIn: boolean;
      draftText: string;
      snapshot: PauGradeSnapshot;
      pdfBase64: string;
      rubricGradeNotice?: string;
    }
  | { ok: false; error: string } {
  const schema = z.object({
    email: z.string().trim().email("Enter a valid email address."),
    marketingTipsOptIn: z.boolean().optional(),
    draftText: z.string().min(1).max(AI_CHECKER_MAX_CHARS),
    snapshot: snapshotSchema,
    pdfBase64: z.string().min(100).max(12_000_000),
    rubricGradeNotice: z.string().max(2000).optional(),
  });
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid request." };
  }
  const snapshot = sanitizeAiCheckerClaimSnapshot(parsed.data.snapshot);
  return {
    ok: true,
    email: parsed.data.email.toLowerCase(),
    marketingTipsOptIn: parsed.data.marketingTipsOptIn === true,
    draftText: parsed.data.draftText,
    snapshot,
    pdfBase64: parsed.data.pdfBase64,
    rubricGradeNotice: parsed.data.rubricGradeNotice,
  };
}