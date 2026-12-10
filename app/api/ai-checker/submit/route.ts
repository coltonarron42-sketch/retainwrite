import { NextResponse } from "next/server";
import { validateAiCheckerSubmitBody } from "@/lib/ai-checker/submit-schema";

export const runtime = "nodejs";

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }
  const { draftText, rubricText } = body as { draftText?: unknown; rubricText?: unknown };
  if (typeof draftText !== "string" || typeof rubricText !== "string") {
    return NextResponse.json({ error: "Draft and rubric text are required." }, { status: 400 });
  }
  const validated = validateAiCheckerSubmitBody({ draftText, rubricText });
  if (!validated.ok) {
    return NextResponse.json({ error: validated.error }, { status: 400 });
  }
  return NextResponse.json(
    { error: "Checker grading is not available on this preview yet. Your draft passed the length checks." },
    { status: 501 },
  );
}