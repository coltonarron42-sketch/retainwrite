import { NextResponse } from "next/server";
import { z } from "zod";
import { hasSupabaseConfig } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import { CONVERSATION_MEMORY_KEY, parseConversationMemory } from "@/lib/memory/paper-memory";
import { loadSharedDocument } from "@/lib/server/papers/shared-document-store";
import { FLOW_CHECKS_ANALYSIS_KEY, FLOW_CHECKS_PROGRESS_KEY } from "@/lib/flow-checks/types";
import { PAU_GRADE_HISTORY_KEY } from "@/lib/pau-grade/types";
import { generateWelcomeBackGreeting, type GreetingTurn } from "@/lib/server/coach/welcome-back-greeting";

export const runtime = "nodejs";
export const maxDuration = 30;

type Ctx = { params: Promise<{ paperId: string }> };

/**
 * Colton, Dec 14, 2026: Pau's welcome back when a student reopens a paper with chat history.
 * Generated in her own words from the paper's context. Read-only: nothing is saved.
 */
export async function POST(_request: Request, ctx: Ctx) {
  const { paperId } = await ctx.params;
  if (!z.string().uuid().safeParse(paperId).success) return NextResponse.json({ greeting: null }, { status: 400 });
  if (!hasSupabaseConfig()) return NextResponse.json({ greeting: null });
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ greeting: null });
  const { data: paper } = await supabase
    .from("papers")
    .select("id, title, assignment_prompt")
    .eq("id", paperId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!paper) return NextResponse.json({ greeting: null }, { status: 404 });

  const { data: rows, error: savesError } = await supabase
    .from("paper_autosaves")
    .select("field_key, draft_text")
    .eq("paper_id", paperId)
    .eq("user_id", user.id)
    .in("field_key", [
      CONVERSATION_MEMORY_KEY,
      FLOW_CHECKS_ANALYSIS_KEY,
      FLOW_CHECKS_PROGRESS_KEY,
      PAU_GRADE_HISTORY_KEY,
      "pau_grade:history",
    ]);
  if (savesError) {
    console.error("[coach-welcome] autosaves read failed", {
      paperId,
      code: savesError.code ?? null,
      message: savesError.message ?? "read error",
    });
    return NextResponse.json({ greeting: null }, { status: 500 });
  }
  const rowText = (key: string) =>
    ((rows ?? []).find((r) => r.field_key === key)?.draft_text as string | null | undefined) ?? null;
  const row = { draft_text: rowText(CONVERSATION_MEMORY_KEY) };
  // #498: Flow Check and the grade happen outside the chat, so the greeting needs to know they ran.
  const since: { flowCheck?: { at: number; flags: number; fixed?: number; skipped?: number } | null; grade?: { at: number; totalPercent: number } | null } = {};
  try {
    const a = JSON.parse(rowText(FLOW_CHECKS_ANALYSIS_KEY) ?? "null") as { at?: number; flags?: unknown[] } | null;
    if (a && ((typeof a.at === "number" && a.at > 0) || Array.isArray(a.flags))) {
      since.flowCheck = { at: typeof a.at === "number" ? a.at : 0, flags: Array.isArray(a.flags) ? a.flags.length : 0 };
      // #498 (walk 273): how the student dealt with the flags, so the greeting can say what Flow Check found.
      try {
        const pr = JSON.parse(rowText(FLOW_CHECKS_PROGRESS_KEY) ?? "null") as { resolved?: Record<string, string> } | null;
        const res = Object.values(pr?.resolved ?? {});
        since.flowCheck.fixed = res.filter((r) => r === "fixed").length;
        since.flowCheck.skipped = res.filter((r) => r === "skipped").length;
      } catch {}
    }
  } catch {}
  try {
    const h = JSON.parse(rowText(PAU_GRADE_HISTORY_KEY) ?? rowText("pau_grade:history") ?? "null") as {
      snapshots?: { at?: number; totalPercent?: number }[];
    } | null;
    const last = h?.snapshots?.at(-1);
    if (last && typeof last.at === "number" && typeof last.totalPercent === "number") since.grade = { at: last.at, totalPercent: last.totalPercent };
  } catch {}
  const turns: GreetingTurn[] = parseConversationMemory((row?.draft_text as string | null) ?? null)
    .turns.filter((t) => !t.flagId && t.text.trim())
    .map((t) => ({ who: t.who, text: t.text }));
  if (!turns.some((t) => t.who === "student")) return NextResponse.json({ greeting: null });

  let document = null;
  try {
    document = (await loadSharedDocument(supabase, { paperId, userId: user.id, paperTitle: paper.title ?? null })).document;
  } catch {
    document = null;
  }
  const greeting = await generateWelcomeBackGreeting({
    document,
    turns,
    assignmentPrompt: (paper.assignment_prompt as string | null) ?? null,
    paperId,
    since,
  });
  return NextResponse.json({ greeting });
}
