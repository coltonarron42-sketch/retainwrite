import { NextResponse } from "next/server";
import { z } from "zod";
import { checkLink } from "@/lib/assignment/link-check";
import { providedReadingSchema } from "@/lib/assignment/schema";
import { getDemoSession } from "@/lib/demo/session-server";
import { hasSupabaseConfig } from "@/lib/env";
import { extractPdfTextServer } from "@/lib/papers/pdf-extract-server";
import { intakeSourceCheckParas } from "@/lib/intake/source-check-copy";
import { INTAKE_SOURCE_PDF_BASE64_MAX_CHARS } from "@/lib/intake/source-check-upload";
import { runIntakeSourceCheckForUrl, runIntakeSourceChecksInParallel } from "@/lib/intake/source-check";
import {
  applySourceCheckTitlesToReadings,
  entriesFromResults,
  intakeSourceChecksByUrl,
  mergeIntakeSourceCheckByUrl,
  shouldSkipIntakeSourceRecheck,
} from "@/lib/intake/reading-source-check-sync";
import { loadIntakeSourcePersistState, persistIntakeSourceCheckResults } from "@/lib/server/intake/persist-source-check";
import { dedupeProvidedReadings } from "@/lib/stage1/reading-merge";
import { normalizeIntakeSourceUrl } from "@/lib/intake/source-text-storage";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const maxDuration = 60;

const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("check"), url: z.string().max(2000) }),
  z.object({
    action: z.literal("source_check"),
    url: z.string().max(2000),
  }),
  z.object({
    action: z.literal("list_checks"),
  }),
  z.object({
    action: z.literal("upload_pdf"),
    url: z.string().max(2000),
    /** Base64 PDF bytes from the client upload control. */
    pdfBase64: z.string().min(40).max(INTAKE_SOURCE_PDF_BASE64_MAX_CHARS),
  }),
  z.object({ action: z.literal("save"), readings: z.array(providedReadingSchema).max(30) }),
]);

type Ctx = { params: Promise<{ paperId: string }> };

async function owner(paperId: string) {
  const demo = await getDemoSession();
  if (demo) return { kind: "demo" as const };
  if (!hasSupabaseConfig()) return null;
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = typeof claims?.claims?.sub === "string" ? claims.claims.sub : null;
  if (!userId) return null;
  const { data: paper } = await supabase.from("papers").select("id").eq("id", paperId).eq("user_id", userId).maybeSingle();
  if (!paper) return null;
  return { kind: "user" as const, supabase, userId };
}

function publicUrlFromReading(row: { url?: string | null }): string | null {
  const u = (row.url ?? "").trim();
  return u && /^https?:\/\//i.test(u) ? u : null;
}

/**
 * Sources the student gives Pau after the read: check that a link opens,
 * and keep the list on the saved assignment so a reload doesn't ask again.
 */
export async function POST(request: Request, ctx: Ctx) {
  const { paperId } = await ctx.params;
  if (!z.string().uuid().safeParse(paperId).success) {
    return NextResponse.json({ error: "Invalid paper id" }, { status: 400 });
  }
  let body: z.infer<typeof bodySchema>;
  try {
    body = bodySchema.parse(await request.json());
  } catch {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }
  const who = await owner(paperId);
  if (!who) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  if (body.action === "check") {
    const result = await checkLink(body.url);
    console.info("[readings] link check", { ok: result.ok, reason: result.ok ? null : result.reason });
    return NextResponse.json(result);
  }

  if (body.action === "list_checks") {
    if (who.kind === "demo") return NextResponse.json({ checks: [] });
    const state = await loadIntakeSourcePersistState(who.supabase, paperId, who.userId);
    return NextResponse.json({ checks: Object.values(state.checks?.byUrl ?? {}) });
  }

  if (body.action === "source_check") {
    const link = await checkLink(body.url);
    if (!link.ok) {
      const result = await runIntakeSourceCheckForUrl(body.url);
      if (who.kind === "user") {
        await persistIntakeSourceCheckResults(who.supabase, { paperId, userId: who.userId, results: [result] });
      }
      const paras = intakeSourceCheckParas([result.entry]);
      return NextResponse.json({
        ok: false,
        linkReason: link.reason,
        check: result.entry,
        needsPdf: true,
        paras,
      });
    }
    const result = await runIntakeSourceCheckForUrl(link.finalUrl);
    if (who.kind === "user") {
      await persistIntakeSourceCheckResults(who.supabase, { paperId, userId: who.userId, results: [result] });
    }
    return NextResponse.json({
      ok: true,
      check: result.entry,
      needsPdf: result.needsPdf,
      paras: intakeSourceCheckParas([result.entry]),
    });
  }

  if (body.action === "upload_pdf") {
    let bytes: Uint8Array;
    try {
      bytes = Uint8Array.from(Buffer.from(body.pdfBase64, "base64"));
    } catch {
      return NextResponse.json({ error: "Invalid PDF data" }, { status: 400 });
    }
    const extracted = await extractPdfTextServer(bytes);
    if (!extracted?.trim()) {
      return NextResponse.json({ error: "Couldn't read text from that PDF." }, { status: 422 });
    }
    const linkUrl = normalizeIntakeSourceUrl(body.url);
    const result = await runIntakeSourceCheckForUrl(linkUrl, {
      uploadedText: extracted,
      uploadedVia: "upload",
    });
    if (who.kind === "user") {
      await persistIntakeSourceCheckResults(who.supabase, { paperId, userId: who.userId, results: [result] });
    }
    return NextResponse.json({
      ok: true,
      check: result.entry,
      needsPdf: result.needsPdf,
      paras: intakeSourceCheckParas([result.entry]),
    });
  }

  if (who.kind === "demo") {
    if (body.action === "save") return NextResponse.json({ ok: true, saved: false });
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const { data: row, error: readError } = await who.supabase
    .from("assignments")
    .select("requirements")
    .eq("paper_id", paperId)
    .eq("user_id", who.userId)
    .maybeSingle();
  if (readError || !row?.requirements) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const requirements = row.requirements as Record<string, unknown>;
  const urlRows = body.readings
    .map((r) => {
      const url = publicUrlFromReading(r);
      return url ? { url } : null;
    })
    .filter((row): row is { url: string } => Boolean(row));
  const priorChecks = await loadIntakeSourcePersistState(who.supabase, paperId, who.userId);
  const priorByUrl = intakeSourceChecksByUrl(priorChecks.checks);
  const urlRowsToRecheck = urlRows.filter((row) => !shouldSkipIntakeSourceRecheck(priorByUrl[normalizeIntakeSourceUrl(row.url)]));
  let sourceChecks: Awaited<ReturnType<typeof runIntakeSourceChecksInParallel>> = [];
  if (urlRowsToRecheck.length) {
    sourceChecks = await runIntakeSourceChecksInParallel(urlRowsToRecheck);
  }
  const checksByUrl = mergeIntakeSourceCheckByUrl(priorByUrl, entriesFromResults(sourceChecks));
  const readingsToSave = dedupeProvidedReadings(
    applySourceCheckTitlesToReadings(body.readings, checksByUrl),
  );
  const field = {
    ...((requirements.providedReadings as Record<string, unknown> | undefined) ?? {}),
    value: readingsToSave,
    confidence: 1,
    source: "student_entered",
    confirmed: true,
  };
  const { error } = await who.supabase
    .from("assignments")
    .update({ requirements: { ...requirements, providedReadings: field, providedSources: field }, updated_at: new Date().toISOString() })
    .eq("paper_id", paperId)
    .eq("user_id", who.userId);
  if (error) {
    console.error("[readings] save failed", { code: error.code });
    return NextResponse.json({ error: "Couldn't save that source." }, { status: 500 });
  }
  if (sourceChecks.length) {
    await persistIntakeSourceCheckResults(who.supabase, { paperId, userId: who.userId, results: sourceChecks });
  }
  return NextResponse.json({
    ok: true,
    saved: true,
    readings: readingsToSave,
    sourceChecks: sourceChecks.map((r) => r.entry),
    paras: intakeSourceCheckParas(sourceChecks.map((r) => r.entry)),
  });
}