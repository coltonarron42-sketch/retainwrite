/**
 * Colton, Dec 14, 2026: when a student reopens a paper that has chat history, Pau greets them with a short
 * welcome back in her own words, written by the model with the paper's context (where they left off).
 * No template and no canned pool: if the model gives nothing usable, there is no greeting.
 * The greeting is shown after the restored history and is never saved to the conversation or the Skeleton.
 */
import { grokChatText, hasGrokKey, MODEL_FAST } from "@/lib/ai/grok";
import { assertCoachingOnly } from "@/lib/ai/guard";
import { pauCore } from "@/lib/coach/pau-prompt";
import { PAU_PERSONALITY } from "@/lib/coach/personality";
import type { SharedPaperDocument } from "@/lib/papers/shared-document";
import { sectionStudentSentences } from "@/lib/papers/section-student-sentences";

export type GreetingTurn = { who: "student" | "pau"; text: string };

export const WELCOME_BACK_SYSTEM = `${pauCore()}

The student just reopened this paper and the chat history is back on screen. Write the short welcome back you would say to them now, in your own words, as plain text.
Use the context below: what the paper is about and where they left off (what is saved in their Skeleton, and the last part of the conversation). Do not repeat your last message word for word, and never write or suggest a sentence for their paper.
Be honest about what is actually on the page: the Skeleton above shows how much each section holds, so don't call the draft finished or ready when sections are still thin or hold only notes.

${PAU_PERSONALITY}`;

function clip(text: string, max: number): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

export function welcomeBackContext(input: {
  document: SharedPaperDocument | null;
  turns: GreetingTurn[];
  assignmentPrompt?: string | null;
  /** #498: what happened outside the chat (Flow Check, grade), so the greeting doesn't stop at the last chat line. */
  since?: {
    flowCheck?: { at: number; flags: number; fixed?: number; skipped?: number } | null;
    grade?: { at: number; totalPercent: number } | null;
  };
}): string {
  const lines: string[] = [];
  const doc = input.document;
  if (doc?.title) lines.push(`Paper title: ${clip(doc.title, 120)}`);
  if (input.assignmentPrompt?.trim()) lines.push(`Assignment: ${clip(input.assignmentPrompt, 600)}`);
  if (doc?.sections.length) {
    lines.push("Skeleton, in the paper's order:");
    for (const s of [...doc.sections].sort((a, b) => a.order - b.order)) {
      const sentences = sectionStudentSentences(s).length;
      const notes = s.notes ?? [];
      // #498 (walk 273): counts are stated as facts, sentences and open idea notes counted separately.
      const openNotes = notes.filter((n) => !n.addressed).length;
      const parts = [
        sentences ? `${sentences} saved sentence${sentences === 1 ? "" : "s"}` : s.prose?.trim() ? "saved text" : "nothing written yet",
        openNotes ? `${openNotes} open idea note${openNotes === 1 ? "" : "s"}` : null,
      ].filter(Boolean);
      const activeNotes = notes.filter((n) => !n.addressed);
      // #498 (walk 273): each saved sentence and note on its own numbered line, so counts are read, not guessed.
      lines.push(`- ${s.title}: ${parts.join(", ")}`);
      sectionStudentSentences(s).forEach((t, idx) => lines.push(`    sentence ${idx + 1}: "${clip(t, 400)}"`));
      activeNotes.forEach((n, idx) => lines.push(`    idea note ${idx + 1}: "${clip(n.text ?? "", 300)}"`));
    }
  }
  const recent = input.turns.filter((t) => t.text.trim()).slice(-8);
  if (recent.length) {
    lines.push("The last part of the conversation:");
    for (const t of recent) lines.push(`${t.who === "student" ? "Student" : "Pau"}: ${clip(t.text, 300)}`);
  }
  // #498: the chat ends with "opening Flow Check", but Flow Check and the grade may already have run since.
  const since: string[] = [];
  const fc = input.since?.flowCheck;
  if (fc?.at) {
    const outcome = [fc.fixed ? `${fc.fixed} fixed` : "", fc.skipped ? `${fc.skipped} skipped` : ""].filter(Boolean).join(", ");
    since.push(
      `- Flow Check ran${fc.at ? ` at ${new Date(fc.at).toISOString()}` : ""}: ${fc.flags === 0 ? "no flags" : `${fc.flags} flag${fc.flags === 1 ? "" : "s"}`}${outcome ? ` (${outcome})` : ""}.`,
    );
  }
  const g = input.since?.grade;
  if (g?.at) since.push(`- Pau's Grade was run: estimated ${Math.round(g.totalPercent)}%.`);
  if (since.length) {
    lines.push("What has already happened on this paper (later than, or alongside, the chat above):");
    lines.push(...since);
  }
  return lines.join("\n");
}

export async function generateWelcomeBackGreeting(input: {
  document: SharedPaperDocument | null;
  turns: GreetingTurn[];
  assignmentPrompt?: string | null;
  paperId: string;
  since?: {
    flowCheck?: { at: number; flags: number; fixed?: number; skipped?: number } | null;
    grade?: { at: number; totalPercent: number } | null;
  };
}): Promise<string | null> {
  if (!hasGrokKey()) return null;
  const context = welcomeBackContext(input);
  const res = await grokChatText({
    model: MODEL_FAST,
    system: WELCOME_BACK_SYSTEM,
    user: context || "No saved context is available.",
    conversationId: input.paperId,
    timeoutMs: 15000,
  });
  if (!res.ok) return null;
  const text = res.text.trim().replace(/^["“]|["”]$/g, "").trim();
  if (!text || text.length > 700) return null;
  if (!assertCoachingOnly(text).ok) return null;
  return text;
}
