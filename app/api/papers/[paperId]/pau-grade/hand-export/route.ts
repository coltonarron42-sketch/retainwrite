import { NextResponse } from "next/server";
import { z } from "zod";
import { latestSnapshot } from "@/lib/pau-grade/client-view";
import { deliverableMatchesSnapshot } from "@/lib/pau-grade/deliverable-types";
import { handGradedExportFilename } from "@/lib/pau-grade/deliverable-filename";
import { hasSupabaseConfig } from "@/lib/env";
import { ensureUserPaper } from "@/lib/papers/account";
import { loadPaperPortal } from "@/lib/papers/load";
import { readPauGradeHistory } from "@/lib/server/pau-grade/store";
import { readPauGradeDeliverable } from "@/lib/server/pau-grade/deliverable-store";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const maxDuration = 60;

type Ctx = { params: Promise<{ paperId: string }> };

export async function GET(request: Request, ctx: Ctx) {
  const { paperId } = await ctx.params;
  if (!z.string().uuid().safeParse(paperId).success) {
    return NextResponse.json({ error: "Invalid paper id" }, { status: 400 });
  }
  const url = new URL(request.url);
  const format = url.searchParams.get("format");
  if (format !== "docx" && format !== "pdf") {
    return NextResponse.json({ error: "Use format=docx or format=pdf" }, { status: 400 });
  }
  if (!hasSupabaseConfig()) return NextResponse.json({ error: "Unavailable" }, { status: 503 });

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const ensured = await ensureUserPaper(supabase, user.id, paperId);
  if (!ensured.ok) return NextResponse.json({ error: ensured.error }, { status: ensured.status });

  const [portal, history, deliverable] = await Promise.all([
    loadPaperPortal(user.id, paperId),
    readPauGradeHistory(paperId, user.id),
    readPauGradeDeliverable(paperId, user.id),
  ]);
  if (!portal) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const snapshot = latestSnapshot(history);
  if (!snapshot || !deliverableMatchesSnapshot(deliverable, snapshot.at)) {
    return NextResponse.json({ error: "Hand-graded export not ready" }, { status: 404 });
  }
  const base64 = format === "pdf" ? deliverable!.pdfBase64 : deliverable!.docxBase64;
  if (!base64) return NextResponse.json({ error: "Hand-graded export not ready" }, { status: 404 });
  const bytes = Buffer.from(base64, "base64");
  const type =
    format === "docx"
      ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
      : "application/pdf";
  return new NextResponse(bytes, {
    headers: {
      "Content-Type": type,
      "Content-Disposition": `attachment; filename="${handGradedExportFilename(portal.paper.title || "paper", format)}"`,
      "Cache-Control": "no-store",
    },
  });
}