import { NextResponse } from "next/server";
import { z } from "zod";
import { hasSupabaseConfig } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import { loadSharedDocument, patchSharedDocument } from "@/lib/server/papers/shared-document-store";
import type { SharedDocumentOp } from "@/lib/papers/shared-document";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ paperId: string }> };

const opSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("set_title"), title: z.string().max(300).nullable() }),
  z.object({
    type: z.literal("add_section"),
    id: z.string().min(1).max(80).optional(),
    title: z.string().min(1).max(200),
    role: z.string().max(40).optional(),
    insertAt: z.number().int().min(0).optional(),
    status: z.string().max(40).optional(),
  }),
  z.object({ type: z.literal("delete_section"), sectionId: z.string().min(1).max(80) }),
  z.object({
    type: z.literal("reorder_sections"),
    sectionIds: z.array(z.string().min(1).max(80)).max(100),
  }),
  z.object({
    type: z.literal("rename_section"),
    sectionId: z.string().min(1).max(80),
    title: z.string().min(1).max(200),
  }),
  z.object({
    type: z.literal("set_section_prose"),
    sectionId: z.string().min(1).max(80),
    prose: z.string().max(50_000),
    sentenceCommit: z
      .object({
        text: z.string().max(10_000),
        sourceIdeaIds: z.array(z.string().max(120)).max(20).optional(),
      })
      .optional(),
  }),
  z.object({
    type: z.literal("replace_sentence"),
    sectionId: z.string().min(1).max(80),
    sentencePos: z.number().int().min(0),
    text: z.string().max(10_000),
  }),
  z.object({
    type: z.literal("insert_sentence"),
    sectionId: z.string().min(1).max(80),
    insertAt: z.number().int().min(0),
    text: z.string().max(10_000),
    sourceIdeaIds: z.array(z.string().max(120)).max(20).optional(),
  }),
  z.object({
    type: z.literal("delete_sentence"),
    sectionId: z.string().min(1).max(80),
    sentencePos: z.number().int().min(0),
  }),
  z.object({
    type: z.literal("set_section_notes"),
    sectionId: z.string().min(1).max(80),
    notes: z
      .array(
        z.object({
          id: z.string().max(120).optional(),
          text: z.string().max(5_000),
          addressed: z.boolean().optional(),
          tone: z.enum(["idea", "direction"]).optional(),
        }),
      )
      .max(100),
  }),
  z.object({
    type: z.literal("restore_revision"),
    targetVersion: z.number().int().min(0),
  }),
]);

const patchBodySchema = z.object({
  baseVersion: z.number().int().min(0),
  actor: z.enum(["student", "pau"]),
  ops: z.array(opSchema).min(1).max(50),
  opIds: z.array(z.string().min(1).max(64)).max(50).optional(),
});

async function authorizePaper(paperId: string) {
  if (!z.string().uuid().safeParse(paperId).success) {
    return { status: 400 as const, error: "Invalid paper id" };
  }
  if (!hasSupabaseConfig()) {
    return { status: 401 as const, error: "Unauthorized" };
  }
  const supabase = await createClient();
  const { data: claimsData, error: claimsError } = await supabase.auth.getClaims();
  const userId =
    !claimsError && typeof claimsData?.claims?.sub === "string" ? claimsData.claims.sub : null;
  if (!userId) {
    return { status: 401 as const, error: "Unauthorized" };
  }
  const { data: paper } = await supabase
    .from("papers")
    .select("id, title")
    .eq("id", paperId)
    .eq("user_id", userId)
    .maybeSingle();
  if (!paper) {
    return { status: 404 as const, error: "Paper not found" };
  }
  return {
    status: 200 as const,
    supabase,
    userId,
    paperTitle: typeof paper.title === "string" ? paper.title : null,
  };
}

export async function GET(_request: Request, ctx: Ctx) {
  const { paperId } = await ctx.params;
  const auth = await authorizePaper(paperId);
  if (auth.status !== 200) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const loaded = await loadSharedDocument(auth.supabase, {
    paperId,
    userId: auth.userId,
    paperTitle: auth.paperTitle,
  });
  return NextResponse.json({
    ok: true,
    document: loaded.document,
    version: loaded.document.version,
    revisions: loaded.revisions.map((r) => ({
      version: r.version,
      at: r.at,
      actor: r.actor,
      summary: r.summary,
    })),
  });
}

export async function PATCH(request: Request, ctx: Ctx) {
  const { paperId } = await ctx.params;
  const auth = await authorizePaper(paperId);
  if (auth.status !== 200) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  let body: z.infer<typeof patchBodySchema>;
  try {
    body = patchBodySchema.parse(await request.json());
  } catch {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  try {
    const result = await patchSharedDocument(auth.supabase, {
      paperId,
      userId: auth.userId,
      baseVersion: body.baseVersion,
      actor: body.actor,
      ops: body.ops as SharedDocumentOp[],
      ...(body.opIds ? { opIds: body.opIds } : {}),
    });

    if (!result.ok) {
      if ("error" in result && result.error === "cas_exhausted") {
        return NextResponse.json({ ok: false, error: "Could not commit patch." }, { status: 409 });
      }
      if ("reReadRequired" in result && result.reReadRequired) {
        return NextResponse.json(
          {
            ok: false,
            reReadRequired: true,
            conflict: result.conflict,
            conflictingTargets: result.conflictingTargets,
            document: result.document,
            version: result.version,
          },
          { status: 200 },
        );
      }
      return NextResponse.json(
        {
          ok: false,
          reason: "reason" in result ? result.reason : "rejected",
          document: "document" in result ? result.document : null,
          version: "version" in result ? result.version : 0,
        },
        { status: 400 },
      );
    }

    return NextResponse.json({
      ok: true,
      merged: result.merged,
      studentWon: result.studentWon,
      ...(result.duplicate ? { duplicate: true } : {}),
      document: result.document,
      version: result.version,
    });
  } catch (err) {
    console.error("[document] patch failed", err);
    return NextResponse.json({ error: "Could not save document." }, { status: 500 });
  }
}
