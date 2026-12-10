import { NextResponse } from "next/server";
import {
  aiCheckerGradeRateLimited,
  hashAiCheckerClientIp,
  recordAiCheckerGradeAttempt,
} from "@/lib/ai-checker/rate-limit";
import { validateAiCheckerSubmitBody } from "@/lib/ai-checker/submit-schema";
import { gradeAiCheckerDraft } from "@/lib/server/ai-checker/grade-draft";

/** Grading uses {@link import("@/lib/server/pau-grade/run-grade").runPauGrade} inside gradeAiCheckerDraft (no paper spend). */

export const runtime = "nodejs";
export const maxDuration = 120;

function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]!.trim();
  return request.headers.get("x-real-ip") ?? "anonymous";
}

export async function POST(request: Request) {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }
  if (typeof raw !== "object" || raw === null) {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }
  const parsed = validateAiCheckerSubmitBody(raw as { draftText: string; rubricText: string });
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }

  const ipHash = hashAiCheckerClientIp(clientIp(request));
  if (aiCheckerGradeRateLimited(ipHash)) {
    return NextResponse.json(
      { error: "Too many grade requests from this connection. Wait a few minutes and try again." },
      { status: 429 },
    );
  }
  recordAiCheckerGradeAttempt(ipHash);

  try {
    const result = await gradeAiCheckerDraft({
      draftText: parsed.draftText,
      rubricText: parsed.rubricText,
    });
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "grade_failed";
    if (message === "draft_empty") {
      return NextResponse.json({ error: "Paste a draft to grade." }, { status: 400 });
    }
    return NextResponse.json({ error: "Grading failed. Try again in a moment." }, { status: 500 });
  }
}