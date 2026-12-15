import { NextResponse } from "next/server";
import { z } from "zod";
import { hasSupabaseConfig } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import { CONVERSATION_MEMORY_KEY, parseConversationMemory } from "@/lib/memory/paper-memory";
import { loadSharedDocument } from "@/lib/server/papers/shared-document-store";
import { appendConversationTurns } from "@/lib/server/memory/paper-memory-store";
import { generateNewPaperOpener } from "@/lib/server/coach/new-paper-opener";

export const runtime = "nodejs";
export const maxDuration = 30;

type Ctx = { params: Promise<{ paperId: string }> };

export const OPENER_TURN_ID = "opening_turn";

/**
 * Colton, Dec 14, 2026: Pau's opener for a brand-new paper, in her own words from the paper's context.
 * Fires once per paper: it is saved as the first conversation turn, and a paper that already has any turn
 * (a saved opener, or anything the student said) gets that history back instead of a new opener.
 */
export async function POST(_request: Request, ctx: Ctx) {
  const { paperId } = await ctx.params;
  if (!z.string().uuid().safeParse(paperId).success) return NextResponse.json({ opener: null }, { status: 400 });
  if (!hasSupabaseConfig()) return NextResponse.json({ opener: null });
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ opener: null }, { status: 401 });
  const { data: paper } = await supabase
    .from("papers")
    .select("id, title, assignment_prompt")
    .eq("id", paperId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!paper) return NextResponse.json({ opener: null }, { status: 404 });

  const readTurns = async () => {
    const { data: row } = await supabase
      .from("paper_autosaves")
      .select("draft_text")
      .eq("paper_id", paperId)
      .eq("field_key", CONVERSATION_MEMORY_KEY)
      .maybeSingle();
    return parseConversationMemory((row?.draft_text as string | null) ?? null).turns.filter((t) => !t.flagId && t.text.trim());
  };
  const existing = await readTurns();
  if (existing.length) {
    const first = existing[0]!;
    return NextResponse.json({ opener: existing.length === 1 && first.who === "pau" ? first.text : null, turns: existing.length });
  }

  let document = null;
  try {
    document = (await loadSharedDocument(supabase, { paperId, userId: user.id, paperTitle: paper.title ?? null })).document;
  } catch {
    document = null;
  }
  const opener = await generateNewPaperOpener({
    document,
    title: (paper.title as string | null) ?? null,
    assignmentPrompt: (paper.assignment_prompt as string | null) ?? null,
    paperId,
  });
  if (!opener) return NextResponse.json({ opener: null });

  // Another tab or a quick reload may have saved an opener while this one was being written.
  const again = await readTurns();
  if (again.length) {
    const first = again[0]!;
    return NextResponse.json({ opener: again.length === 1 && first.who === "pau" ? first.text : null, turns: again.length });
  }
  await appendConversationTurns(supabase, {
    paperId,
    userId: user.id,
    turns: [{ id: OPENER_TURN_ID, who: "pau", text: opener, channel: "typed" }],
  });
  const saved = await readTurns();
  const firstPau = saved.find((t) => t.who === "pau");
  return NextResponse.json({ opener: firstPau?.text ?? opener, turns: saved.length });
}
