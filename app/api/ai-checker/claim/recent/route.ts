import { NextResponse } from "next/server";
import { latestAiCheckerClaimRedirectForUser } from "@/lib/server/ai-checker/latest-claim-paper";
import { hasSupabaseConfig } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

export async function GET() {
  if (!hasSupabaseConfig()) {
    return NextResponse.json({ error: "Unavailable" }, { status: 503 });
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const redirectUrl = await latestAiCheckerClaimRedirectForUser(supabase, user.id);
  if (!redirectUrl) {
    return NextResponse.json({ error: "No checker paper found." }, { status: 404 });
  }

  return NextResponse.json({ ok: true, redirectUrl });
}