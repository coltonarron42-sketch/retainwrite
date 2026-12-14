import { NextResponse } from "next/server";
import { z } from "zod";
import { hasSupabaseConfig } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ paperId: string }> };

/**
 * Student deletes their own paper. Uses the existing papers_own policy, and the
 * child tables already cascade. Stored assignment files are removed first.
 */
export async function DELETE(_request: Request, ctx: Ctx) {
  const { paperId } = await ctx.params;
  if (!z.string().uuid().safeParse(paperId).success) {
    return NextResponse.json({ error: "Invalid paper id" }, { status: 400 });
  }
  if (!hasSupabaseConfig()) {
    return NextResponse.json({ error: "Not configured" }, { status: 503 });
  }
  const supabase = await createClient();
  const { data: claimsData, error: claimsError } = await supabase.auth.getClaims();
  const userId =
    !claimsError && typeof claimsData?.claims?.sub === "string" ? claimsData.claims.sub : null;
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { data: paper } = await supabase
    .from("papers")
    .select("id")
    .eq("id", paperId)
    .eq("user_id", userId)
    .maybeSingle();
  if (!paper) return NextResponse.json({ error: "Paper not found" }, { status: 404 });

  const { data: fileRows } = await supabase.from("assignment_files").select("storage_path").eq("paper_id", paperId);
  const paths = (fileRows ?? [])
    .map((r) => (typeof r.storage_path === "string" ? r.storage_path.trim() : ""))
    .filter(Boolean);
  if (paths.length) {
    const { error } = await supabase.storage.from("assignment-files").remove(paths);
    if (error) console.warn("[paper-delete] stored files not removed", { message: error.message.slice(0, 160) });
  }

  const { error } = await supabase.from("papers").delete().eq("id", paperId).eq("user_id", userId);
  if (error) {
    if (error.code === "23503") {
      return NextResponse.json(
        { error: "This paper has a payment on record, so it can't be deleted here yet. Contact support and we'll take care of it." },
        { status: 409 },
      );
    }
    console.warn("[paper-delete] failed", { code: error.code ?? null });
    return NextResponse.json({ error: "Could not delete the paper. Please try again." }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
