import { NextResponse } from "next/server";
import { z } from "zod";
import { shouldOfferExportFlowCheck } from "@/lib/export/export-flow-offer";
import { hasSupabaseConfig } from "@/lib/env";
import { paperDraftsFromRows } from "@/lib/papers/draft-box";
import { loadPaperPortal } from "@/lib/papers/load";
import { sectionTextHashes } from "@/lib/papers/section-text-hash";
import { readFlowAnalysis } from "@/lib/server/flow-checks/store";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ paperId: string }> };

export async function GET(_request: Request, ctx: Ctx) {
  const { paperId } = await ctx.params;
  if (!z.string().uuid().safeParse(paperId).success) {
    return NextResponse.json({ error: "Invalid paper id" }, { status: 400 });
  }
  if (!hasSupabaseConfig()) {
    return NextResponse.json({ offer: false });
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const portal = await loadPaperPortal(user.id, paperId);
  if (!portal) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const sections = portal.sections
    .filter((s) => s.status === "confirmed")
    .map((s) => ({ key: s.key, status: s.status }));
  const drafts = portal.drafts;
  const currentHashes = sectionTextHashes(sections, drafts);
  const analysis = await readFlowAnalysis(paperId, user.id);
  const offer = shouldOfferExportFlowCheck({ analysis, currentHashes, sections, drafts });
  return NextResponse.json({ offer });
}