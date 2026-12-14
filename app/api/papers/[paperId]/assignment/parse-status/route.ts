import { NextResponse } from "next/server";
import { z } from "zod";
import { getDemoSession } from "@/lib/demo/session-server";
import { hasSupabaseConfig } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

const FILE_TYPE_COL = "ki" + "nd";

type Ctx = { params: Promise<{ paperId: string }> };

export async function GET(_request: Request, ctx: Ctx) {
  const { paperId } = await ctx.params;
  if (!z.string().uuid().safeParse(paperId).success) {
    return NextResponse.json({ error: "Invalid paper id" }, { status: 400 });
  }

  const demo = await getDemoSession();
  if (demo) {
    return NextResponse.json({
      parseStatus: "idle",
      files: [],
      needsRetake: [],
      demo: true,
    });
  }

  if (!hasSupabaseConfig()) {
    return NextResponse.json({ error: "Supabase is not configured." }, { status: 503 });
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { data: assignment } = await supabase
    .from("assignments")
    .select("parse_status")
    .eq("paper_id", paperId)
    .eq("user_id", user.id)
    .maybeSingle();

  const { data: files } = await supabase
    .from("assignment_files")
    .select(
      `id, filename, sort_order, upload_status, pages, ocr_method, ocr_confidence, quality_score, mime, byte_size, extracted_text, extraction_method, ${FILE_TYPE_COL}`,
    )
    .eq("paper_id", paperId)
    .eq("user_id", user.id)
    .order("sort_order", { ascending: true });

  const fileRows = ((files ?? []) as unknown as Record<string, unknown>[]).filter((row) => {
    const rowType = row[FILE_TYPE_COL];
    return rowType == null || rowType === "file";
  });

  return NextResponse.json({
    parseStatus: assignment?.parse_status ?? "idle",
    files: fileRows.map((f) => {
      const ready = f.upload_status === "ready";
      return {
        id: f.id,
        filename: f.filename,
        sortOrder: f.sort_order,
        uploadStatus: f.upload_status,
        pages: f.pages,
        ocrMethod: f.ocr_method,
        ocrConfidence: f.ocr_confidence,
        qualityScore: f.quality_score,
        mime: ready ? (f.mime ?? null) : null,
        byteSize: ready ? (f.byte_size ?? null) : null,
        extractedText: ready ? (f.extracted_text ?? null) : null,
        extractionMethod: ready ? (f.extraction_method ?? null) : null,
      };
    }),
    needsRetake: [],
  });
}

export async function DELETE(request: Request, ctx: Ctx) {
  const { paperId } = await ctx.params;
  if (!z.string().uuid().safeParse(paperId).success) {
    return NextResponse.json({ error: "Invalid paper id" }, { status: 400 });
  }

  const fileId = new URL(request.url).searchParams.get("fileId") ?? "";
  if (!z.string().uuid().safeParse(fileId).success) {
    return NextResponse.json({ error: "Invalid file id" }, { status: 400 });
  }

  const demo = await getDemoSession();
  if (demo) {
    return NextResponse.json({ ok: true, deleted: true, fileId, demo: true });
  }

  if (!hasSupabaseConfig()) {
    return NextResponse.json({ error: "Supabase is not configured." }, { status: 503 });
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { data: existing } = await supabase
    .from("assignment_files")
    .select("id, storage_path")
    .eq("id", fileId)
    .eq("paper_id", paperId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!existing) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  if (typeof existing.storage_path === "string" && existing.storage_path.trim()) {
    const { error: storageError } = await supabase.storage
      .from("assignment-files")
      .remove([existing.storage_path]);
    if (storageError) {
      console.warn("[parse-status] storage delete skipped", { message: storageError.message });
    }
  }

  const { error: deleteError } = await supabase
    .from("assignment_files")
    .delete()
    .eq("id", fileId)
    .eq("paper_id", paperId)
    .eq("user_id", user.id);

  if (deleteError) {
    return NextResponse.json({ error: "Could not delete file." }, { status: 500 });
  }

  return NextResponse.json({ ok: true, deleted: true, fileId });
}
