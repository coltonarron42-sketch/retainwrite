import { NextResponse } from "next/server";
import { z } from "zod";
import { clientSafeDraftPayload, ghostDraftFromLocked, suggestionCoreForIntent } from "@/lib/drafting/ghost-structure";
import { orientationForKind, orientationToneFromMessage } from "@/lib/drafting/section-orientation";
import { hasSupabaseConfig } from "@/lib/env";
import { ensureUserPaper } from "@/lib/papers/account";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

const bodySchema = z.object({
  sectionKey: z.string().max(80),
  sectionTitle: z.string().max(120),
  kind: z.string().max(40),
  sectionIndex: z.number().int().min(0).max(40),
  totalSections: z.number().int().min(1).max(40),
  lockedIdea: z.string().max(1200),
  priorSectionTitle: z.string().max(120).optional(),
  priorSnippet: z.string().max(800).optional(),
  intentIndex: z.number().int().min(0).max(20).default(0),
  studentMessage: z.string().max(500).optional(),
  sections: z
    .array(
      z.object({
        key: z.string().max(80),
        title: z.string().max(120),
        kind: z.string().max(40),
        status: z.string().optional(),
        ideas: z.array(z.string().max(600)).max(20).optional(),
      }),
    )
    .max(24),
});

type Ctx = { params: Promise<{ paperId: string }> };

// SOP: coaching only, never generate submission text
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

  if (hasSupabaseConfig()) {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const ensured = await ensureUserPaper(supabase, user.id, paperId);
    if (!ensured.ok) return NextResponse.json({ error: ensured.error }, { status: ensured.status });
  }

  const structure = ghostDraftFromLocked(
    body.sections.map((row) => ({
      key: row.key,
      title: row.title,
      kind: row.kind,
      status: row.status ?? "confirmed",
      ideas: row.ideas,
    })),
  );
  const suggestionCore = suggestionCoreForIntent(structure, body.sectionKey, body.intentIndex);
  const tone = orientationToneFromMessage(body.studentMessage);
  const lines = orientationForKind(body.kind, {
    sectionTitle: body.sectionTitle,
    sectionIndex: body.sectionIndex,
    totalSections: body.totalSections,
    lockedIdea: body.lockedIdea,
    priorSectionTitle: body.priorSectionTitle,
    priorSnippet: body.priorSnippet,
    tone,
    suggestionCore,
  });

  return NextResponse.json(
    clientSafeDraftPayload({
      ok: true,
      lines,
      teachThenAsk: true,
    }),
  );
}