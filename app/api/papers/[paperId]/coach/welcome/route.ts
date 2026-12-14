import { NextResponse } from "next/server";
import { z } from "zod";
import { hasSupabaseConfig } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import { CONVERSATION_MEMORY_KEY, parseConversationMemory } from "@/lib/memory/paper-memory";
import { loadSharedDocument } from "@/lib/server/papers/shared-document-store";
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

  const { data: row } = await supabase
    .from("paper_autosaves")
    .select("draft_text")
    .eq("paper_id", paperId)
    .eq("field_key", CONVERSATION_MEMORY_KEY)
    .maybeSingle();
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
  });
  return NextResponse.json({ greeting });
}
