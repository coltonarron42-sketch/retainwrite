/**
 * What Pau reads on a continuous turn (P2 #452). The transcript ends with the student's newest
 * message, and that message is the last thing in the input, so she answers it and not the exchange before.
 * The recent turns are shown once, as the transcript, not a second time inside paper_context.
 * // SOP: coaching only, never generate submission text
 */
import { recentConversationForPrompt } from "@/lib/coach/continuous-progress";
import type { SharedPaperDocument } from "@/lib/papers/shared-document";

type Turn = { id?: string; who: "student" | "pau"; text: string };

const RECENT_HEADER = "Recent conversation (oldest first):";

/** paper_context without its copy of the recent turns (the transcript carries them). */
export function withoutRecentConversation(block: string): string {
  const lines = block.split("\n");
  let start = -1;
  lines.forEach((line, i) => {
    if (start < 0 && line === RECENT_HEADER) start = i;
  });
  if (start < 0) return block;
  let end = start + 1;
  while (end < lines.length && /^- (?:Student|Pau)\b[^:]*:|^- (?:Student said|You said):/.test(lines[end]!)) end += 1;
  return [...lines.slice(0, start), ...lines.slice(end)].join("\n");
}

function repeatsLastPauTurn(ask: string, conversation: { who: "student" | "pau"; text: string }[]): boolean {
  const asked = ask.replace(/\s+/g, " ").trim().toLowerCase();
  if (!asked) return false;
  const lastPau = [...conversation].reverse().find((t) => t.who === "pau");
  if (!lastPau) return false;
  const text = lastPau.text.replace(/\s+/g, " ").trim().toLowerCase();
  return text === asked || text.startsWith(asked) || asked.startsWith(text);
}

const same = (a: string, b: string) => a.replace(/\s+/g, " ").trim().toLowerCase() === b.replace(/\s+/g, " ").trim().toLowerCase();

export function replyInputFor(input: {
  section: string;
  ask: string;
  message: string;
  block: string;
  skeleton: unknown;
  progress: unknown;
  turns: Turn[];
  clientTurnId?: string | null;
}): Record<string, unknown> {
  const turnId = input.clientTurnId?.trim() || null;
  const excludedIds = turnId ? new Set([turnId, `pau_${turnId}`]) : null;
  const sourceTurns = excludedIds
    ? input.turns.filter((t) => !t.id || !excludedIds.has(t.id))
    : input.turns;
  const history = recentConversationForPrompt(sourceTurns);
  const last = history.at(-1);
  // With a clientTurnId, retries are excluded by turn id above so intentional repeats with a fresh id are kept.
  const conversation =
    !turnId && last && last.who === "student" && same(last.text, input.message)
      ? history
      : [...history, { who: "student" as const, text: input.message }];
  // What changes least comes first and the student's message stays last, so the model can reuse the long start of
  // the input from the turn before (a faster first word) and still answers the newest message.
  return {
    paper_context: withoutRecentConversation(input.block),
    skeleton: input.skeleton,
    progress: input.progress,
    section: input.section,
    // #478: the client sends Pau's previous reply as `ask`. When the conversation already ends with that reply, it
    // reached her twice, labelled as what she asked, which invited her to repeat it. It is left out then.
    coach_asked: repeatsLastPauTurn(input.ask, conversation) ? "" : input.ask,
    conversation,
    student_message: input.message,
  };
}

/**
 * What the bookkeeping call reads (#460): the same section, question, Skeleton, progress and
 * conversation Pau read, minus the long paper context, so it judges the turn the way she did.
 */
export function captureInputFor(input: Parameters<typeof replyInputFor>[0]): Record<string, unknown> {
  const full = replyInputFor(input);
  return {
    skeleton: full.skeleton,
    progress: full.progress,
    section: full.section,
    coach_asked: full.coach_asked,
    conversation: full.conversation,
    student_message: full.student_message,
  };
}

const norm = (t: string) => t.replace(/\s+/g, " ").trim().toLowerCase();

/**
 * What the app has already saved from the student's last few messages, and where it went. Pau reads this beside the
 * Skeleton, so she can tell that words they gave her a moment ago are already on the page and work with them instead
 * of asking for them again (#475). Facts only; nothing here tells her what to say.
 */
export function savedFromRecentMessages(
  doc: SharedPaperDocument | null | undefined,
  turns: Turn[],
  count = 3,
): { section: string; as: "sentence" | "idea note"; text: string }[] {
  if (!doc) return [];
  const recent = turns.filter((t) => t.who === "student").slice(-count).map((t) => norm(t.text)).filter(Boolean);
  if (!recent.length) return [];
  const fromMessages = (text: string) => {
    const n = norm(text);
    return n.split(" ").length >= 3 && recent.some((m) => m === n || m.includes(n));
  };
  const out: { section: string; as: "sentence" | "idea note"; text: string }[] = [];
  for (const sec of doc.sections.slice().sort((a, b) => a.order - b.order)) {
    for (const x of sec.sentences) if (fromMessages(x.text)) out.push({ section: sec.title, as: "sentence", text: x.text });
    for (const n of sec.notes) if (!n.addressed && fromMessages(n.text)) out.push({ section: sec.title, as: "idea note", text: n.text });
  }
  return out;
}
