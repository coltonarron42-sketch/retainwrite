import { NextResponse } from "next/server";
import { z } from "zod";
import { hasSupabaseConfig } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import {
  CONVERSATION_MEMORY_KEY,
  parseConversationMemory,
  parseConversationMemoryForWrite,
} from "@/lib/memory/paper-memory";
import { loadSharedDocument } from "@/lib/server/papers/shared-document-store";
import { appendConversationTurns, ConversationMemoryError } from "@/lib/server/memory/paper-memory-store";
import { generateNewPaperOpener } from "@/lib/server/coach/new-paper-opener";

export const runtime = "nodejs";
export const maxDuration = 30;

type Ctx = { params: Promise<{ paperId: string }> };

const OPENER_TURN_ID = "opening_turn";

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
  const { data: paper, error: paperError } = await supabase
    .from("papers")
    .select("id, title, assignment_prompt")
    .eq("id", paperId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (paperError) {
    console.error("[coach-open] paper lookup failed", {
      paperId,
      code: paperError.code ?? null,
      message: paperError.message ?? "paper lookup error",
    });
    return NextResponse.json({ opener: null, saved: false, error: "Could not load paper." }, { status: 500 });
  }
  if (!paper) return NextResponse.json({ opener: null }, { status: 404 });

  const readTurns = async () => {
    const { data: row, error } = await supabase
      .from("paper_autosaves")
      .select("draft_text")
      .eq("paper_id", paperId)
      .eq("user_id", user.id)
      .eq("field_key", CONVERSATION_MEMORY_KEY)
      .maybeSingle();
    if (error) {
      console.error("[coach-open] conversation read failed", {
        paperId,
        code: error.code ?? null,
        message: error.message ?? "read error",
      });
      throw new ConversationMemoryError(
        "read_failed",
        `conversation_memory read failed: ${error.code ?? error.message}`,
        { paperId, causeCode: error.code ?? null, causeMessage: error.message ?? null },
      );
    }
    const rawText = (row?.draft_text as string | null) ?? null;
    const strict = parseConversationMemoryForWrite(rawText);
    if (!strict.ok) {
      console.error("[coach-open] corrupt conversation record", { paperId, reason: strict.reason });
      throw new ConversationMemoryError(
        "corrupt_record",
        `conversation_memory corrupt record (${strict.reason})`,
        { paperId },
      );
    }
    return parseConversationMemory(rawText).turns.filter((t) => !t.flagId && t.text.trim());
  };

  let existing: Awaited<ReturnType<typeof readTurns>>;
  try {
    existing = await readTurns();
  } catch (err) {
    return NextResponse.json(
      {
        opener: null,
        saved: false,
        code: err instanceof ConversationMemoryError ? err.code : "read_failed",
        error: "Could not read conversation history.",
      },
      { status: 500 },
    );
  }
  if (existing.length) {
    const first = existing[0]!;
    return NextResponse.json({ opener: existing.length === 1 && first.who === "pau" ? first.text : null, turns: existing.length, saved: true });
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
  let again: Awaited<ReturnType<typeof readTurns>>;
  try {
    again = await readTurns();
  } catch (err) {
    return NextResponse.json(
      {
        opener: null,
        saved: false,
        code: err instanceof ConversationMemoryError ? err.code : "read_failed",
        error: "Could not verify conversation history before saving.",
      },
      { status: 500 },
    );
  }
  if (again.length) {
    const first = again[0]!;
    return NextResponse.json({ opener: again.length === 1 && first.who === "pau" ? first.text : null, turns: again.length, saved: true });
  }

  let savedStore: Awaited<ReturnType<typeof appendConversationTurns>>;
  try {
    savedStore = await appendConversationTurns(supabase, {
      paperId,
      userId: user.id,
      turns: [{ id: OPENER_TURN_ID, who: "pau", text: opener, channel: "typed" }],
    });
  } catch (err) {
    const code = err instanceof ConversationMemoryError ? err.code : "write_failed";
    console.error("[coach-open] opener save failed", {
      paperId,
      code,
      attempts: err instanceof ConversationMemoryError ? err.attempts : undefined,
      causeCode: err instanceof ConversationMemoryError ? err.causeCode : null,
      message: err instanceof Error ? err.message : "save error",
    });
    return NextResponse.json(
      {
        opener: null,
        saved: false,
        code,
        error: "Could not save opening message.",
      },
      { status: 500 },
    );
  }
  const savedTurns = savedStore.turns.filter((t) => !t.flagId && t.text.trim());
  const firstPau = savedTurns.filter((t) => t.who === "pau")[0] ?? null;
  if (!firstPau) {
    console.error("[coach-open] opener missing after save", { paperId });
    return NextResponse.json(
      { opener: null, saved: false, code: "write_failed", error: "Could not confirm opening message was saved." },
      { status: 500 },
    );
  }
  return NextResponse.json({ opener: firstPau.text, turns: savedTurns.length, saved: true });
}
