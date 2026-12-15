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
Speak from the current paper state first (what is saved in each Skeleton section right now, plus any Flow Check or Pau's Grade results). The earlier conversation below is older background: the student may have written in the Skeleton or run Flow Check and Pau's Grade since those messages, so always trust the current paper state over older chat. Do not repeat your last message word for word, and never write or suggest a sentence for their paper.
Be honest about what is actually on the page, using the exact state shown in the current paper state.

${PAU_PERSONALITY}`;

function clip(text: string, max: number): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

function normLine(text: string): string {
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}

const FLOW_HANDOFF_PAU = /^(?:sounds good,\s*)?opening flow check\b/i;
const FLOW_ASK_STUDENT = /\bflow\s*checks?\b/i;

/** Drop stale chat turns that contradict later Skeleton edits or Flow Check results (#498). */
function nonContradictingTurns(
  turns: GreetingTurn[],
  doc: SharedPaperDocument | null,
  flowCheckRan: boolean,
): GreetingTurn[] {
  const draftedNoteTexts = new Set<string>();
  for (const s of doc?.sections ?? []) {
    if (sectionStudentSentences(s).length === 0) continue;
    for (const n of s.notes ?? []) {
      const key = normLine(n.text ?? "");
      if (key) draftedNoteTexts.add(key);
    }
  }
  const clean = turns.filter((t) => t.text.trim());
  const kept: GreetingTurn[] = [];
  for (let i = 0; i < clean.length; i += 1) {
    const cur = clean[i]!;
    const next = clean[i + 1];
    if (cur.who === "student" && draftedNoteTexts.has(normLine(cur.text))) {
      if (next?.who === "pau") i += 1;
      continue;
    }
    if (flowCheckRan) {
      if (cur.who === "student" && FLOW_ASK_STUDENT.test(cur.text) && next?.who === "pau" && FLOW_HANDOFF_PAU.test(next.text.trim())) {
        i += 1;
        continue;
      }
      if (cur.who === "pau" && FLOW_HANDOFF_PAU.test(cur.text.trim())) {
        continue;
      }
    }
    kept.push(cur);
  }
  return kept;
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

  const stateLines: string[] = [];
  if (doc?.sections.length) {
    stateLines.push("Skeleton, in the paper's order:");
    for (const s of [...doc.sections].sort((a, b) => a.order - b.order)) {
      const savedSentences = sectionStudentSentences(s);
      const sentences = savedSentences.length;
      const notes = s.notes ?? [];
      // #498 (walk 273): counts are stated as facts, sentences and open idea notes counted separately.
      const activeNotes = notes.filter((n) => !n.addressed);
      const openNotes = activeNotes.length;
      const parts = [
        sentences ? `${sentences} saved sentence${sentences === 1 ? "" : "s"}` : s.prose?.trim() ? "saved text" : "nothing written yet",
        openNotes ? `${openNotes} open idea note${openNotes === 1 ? "" : "s"}` : null,
      ].filter(Boolean);
      // #498 (walk 273): each saved sentence and note on its own numbered line, so counts are read, not guessed.
      stateLines.push(`- ${s.title}: ${parts.join(", ")}`);
      savedSentences.forEach((t, idx) => stateLines.push(`    sentence ${idx + 1}: "${clip(t, 400)}"`));
      activeNotes.forEach((n, idx) => stateLines.push(`    idea note ${idx + 1}: "${clip(n.text ?? "", 300)}"`));
    }
  }
  // #498: Flow Check and Pau's Grade belong in the current paper state, before older chat turns.
  const fc = input.since?.flowCheck;
  if (fc?.at) {
    const outcome = [fc.fixed ? `${fc.fixed} fixed` : "", fc.skipped ? `${fc.skipped} skipped` : ""].filter(Boolean).join(", ");
    stateLines.push(
      `- Flow Check ran at ${new Date(fc.at).toISOString()}: ${fc.flags === 0 ? "no flags" : `${fc.flags} flag${fc.flags === 1 ? "" : "s"}`}${outcome ? ` (${outcome})` : ""}.`,
    );
  }
  const g = input.since?.grade;
  if (g?.at) stateLines.push(`- Pau's Grade was run: estimated ${Math.round(g.totalPercent)}%.`);

  if (stateLines.length) {
    lines.push("Current paper state (live on the page right now — speak from these facts):");
    lines.push(...stateLines);
  }

  const recent = nonContradictingTurns(input.turns, doc, Boolean(fc?.at)).slice(-8);
  if (recent.length) {
    lines.push(
      "Earlier conversation (older background — the student may have edited the Skeleton or run Flow Check/Grade since; trust the current paper state above):",
    );
    for (const t of recent) lines.push(`${t.who === "student" ? "Student" : "Pau"}: ${clip(t.text, 300)}`);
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
