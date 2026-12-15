/**
 * Colton, Dec 14, 2026: a brand-new paper opens straight into the one continuous chat, and Pau opens the
 * conversation herself. Her opener is her own reply, written with the same lean role she uses on every turn,
 * from the paper's context. No fixed or canned opener: if the model gives nothing usable, there is no opener.
 */
import { grokChatText, hasGrokKey, MODEL_FAST } from "@/lib/ai/grok";
import { assertCoachingOnly } from "@/lib/ai/guard";
import { buildContinuousCoachSystem } from "@/lib/coach/continuous-turn";
import type { SharedPaperDocument } from "@/lib/papers/shared-document";

export const NEW_PAPER_OPENER_SYSTEM = `${buildContinuousCoachSystem()}

This is a brand-new paper. The conversation has not started yet and the student has not said anything. Write the first message you would say to them now, in your own words, as plain text, using the context below.`;

function clip(text: string, max: number): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

export function newPaperOpenerContext(input: {
  document: SharedPaperDocument | null;
  title?: string | null;
  assignmentPrompt?: string | null;
}): string {
  const lines: string[] = [];
  const title = input.document?.title?.trim() || input.title?.trim() || "";
  if (title && !/^(?:untitled paper|new paper)$/i.test(title)) lines.push(`Paper title: ${clip(title, 120)}`);
  if (input.assignmentPrompt?.trim()) lines.push(`Assignment: ${clip(input.assignmentPrompt, 1500)}`);
  const sections = input.document?.sections ?? [];
  if (sections.length) {
    lines.push(`Skeleton sections, in order: ${[...sections].sort((a, b) => a.order - b.order).map((s) => s.title).join("; ")}`);
  }
  if (!lines.length) lines.push("Nothing is known about this paper yet: no assignment, title or Skeleton sections have been given.");
  return lines.join("\n");
}

export async function generateNewPaperOpener(input: {
  document: SharedPaperDocument | null;
  title?: string | null;
  assignmentPrompt?: string | null;
  paperId: string;
}): Promise<string | null> {
  if (!hasGrokKey()) return null;
  const res = await grokChatText({
    model: MODEL_FAST,
    system: NEW_PAPER_OPENER_SYSTEM,
    user: newPaperOpenerContext(input),
    conversationId: input.paperId,
    timeoutMs: 15000,
  });
  if (!res.ok) return null;
  const text = res.text.trim().replace(/^["“]|["”]$/g, "").trim();
  if (!text || text.length > 1200) return null;
  if (!assertCoachingOnly(text).ok) return null;
  return text;
}
