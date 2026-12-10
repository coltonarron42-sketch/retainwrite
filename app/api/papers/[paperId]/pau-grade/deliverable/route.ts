import { NextResponse } from "next/server";
import { z } from "zod";
import { latestSnapshot } from "@/lib/pau-grade/client-view";
import { deliverableMatchesSnapshot } from "@/lib/pau-grade/deliverable-types";
import { hasSupabaseConfig } from "@/lib/env";
import { ensureUserPaper } from "@/lib/papers/account";
import { loadPaperPortal } from "@/lib/papers/load";
import { readPauGradeHistory } from "@/lib/server/pau-grade/store";
import { readPauGradeDeliverable } from "@/lib/server/pau-grade/deliverable-store";
import { generatePauGradeDeliverable } from "@/lib/server/pau-grade/generate-deliverable";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const maxDuration = 120;

type Ctx = { params: Promise<{ paperId: string }> };

const postSchema = z.object({
  retry: z.boolean().optional(),
});

export async function GET(_request: Request, ctx: Ctx) {
  const { paperId } = await ctx.params;
  if (!z.string().uuid().safeParse(paperId).success) {
    return NextResponse.json({ error: "Invalid paper id" }, { status: 400 });
  }
  if (!hasSupabaseConfig()) return NextResponse.json({ error: "Unavailable" }, { status: 503 });
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const ensured = await ensureUserPaper(supabase, user.id, paperId);
  if (!ensured.ok) return NextResponse.json({ error: ensured.error }, { status: ensured.status });

  const [history, deliverable] = await Promise.all([
    readPauGradeHistory(paperId, user.id),
    readPauGradeDeliverable(paperId, user.id),
  ]);
  const snapshot = latestSnapshot(history);
  if (!snapshot) return NextResponse.json({ ok: false, phase: "empty" });
  const matched = deliverable && deliverable.snapshotAt === snapshot.at ? deliverable : null;
  const ready = deliverableMatchesSnapshot(matched, snapshot.at);
  let status: "pending" | "ready" | "failed" = "pending";
  if (matched?.status === "failed") status = "failed";
  else if (matched?.status === "ready" && ready) status = "ready";
  else if (matched?.status === "pending" || (matched && !ready)) status = "pending";
  return NextResponse.json({
    ok: true,
    snapshotAt: snapshot.at,
    status,
    ready,
    ink: matched?.ink ?? null,
    error: matched?.status === "failed" ? matched.error ?? null : null,
  });
}

export async function POST(request: Request, ctx: Ctx) {
  const { paperId } = await ctx.params;
  let retry = false;
  try {
    const raw = await request.json();
    const parsed = postSchema.safeParse(raw);
    if (parsed.success) retry = parsed.data.retry === true;
  } catch {
    retry = false;
  }
  if (!retry) {
    return NextResponse.json({ error: "Use retry: true to regenerate the hand-graded PDF without regrading." }, { status: 400 });
  }
  if (!z.string().uuid().safeParse(paperId).success) {
    return NextResponse.json({ error: "Invalid paper id" }, { status: 400 });
  }
  if (!hasSupabaseConfig()) return NextResponse.json({ error: "Unavailable" }, { status: 503 });

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const ensured = await ensureUserPaper(supabase, user.id, paperId);
  if (!ensured.ok) return NextResponse.json({ error: ensured.error }, { status: ensured.status });

  const [portal, history] = await Promise.all([
    loadPaperPortal(user.id, paperId),
    readPauGradeHistory(paperId, user.id),
  ]);
  if (!portal) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const snapshot = latestSnapshot(history);
  if (!snapshot) return NextResponse.json({ error: "No grade to render" }, { status: 404 });

  const { data: profile } = await supabase
    .from("profiles")
    .select("display_name")
    .eq("user_id", user.id)
    .maybeSingle();
  const studentName = typeof profile?.display_name === "string" ? profile.display_name : null;

  const record = await generatePauGradeDeliverable({
    paperId,
    userId: user.id,
    snapshot,
    portal,
    studentName,
  });
  return NextResponse.json({
    ok: true,
    status: record.status,
    ready: record.status === "ready",
    snapshotAt: record.snapshotAt,
    ink: record.ink,
    error: record.error ?? null,
  });
}