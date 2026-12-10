import { NextResponse } from "next/server";
import { z } from "zod";
import { claimRedirectFromAutosaves } from "@/lib/ai-checker/claim-redirect";
import { paperEligibleForAiCheckerClaim } from "@/lib/server/ai-checker/claim-paper-guard";
import { hasSupabaseConfig } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

export async function GET(request: Request) {
  if (!hasSupabaseConfig()) {
    return NextResponse.json({ error: "Unavailable" }, { status: 503 });
  }

  const token = new URL(request.url).searchParams.get("token")?.trim() ?? "";
  if (!z.string().uuid().safeParse(token).success) {
    return NextResponse.json({ error: "Invalid token." }, { status: 400 });
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const eligible = await paperEligibleForAiCheckerClaim(supabase, user.id, token);
  if (!eligible.ok || eligible.kind === "new") {
    return NextResponse.json({ error: "No claimed checker paper for this token." }, { status: 404 });
  }

  const { data: saves, error } = await supabase
    .from("paper_autosaves")
    .select("field_key, draft_text")
    .eq("paper_id", token)
    .eq("user_id", user.id);
  if (error) {
    return NextResponse.json({ error: "Could not load your paper." }, { status: 500 });
  }

  const redirectUrl = claimRedirectFromAutosaves(token, saves ?? []);
  return NextResponse.json({ ok: true, paperId: token, redirectUrl });
}