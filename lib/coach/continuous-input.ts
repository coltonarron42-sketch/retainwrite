/**
 * What Pau reads on a continuous turn (P2 #452). The transcript ends with the student's newest
 * message, and that message is the last thing in the input, so she answers it and not the exchange before.
 * The recent turns are shown once, as the transcript, not a second time inside paper_context.
 * // SOP: coaching only, never generate submission text
 */
import { recentConversationForPrompt } from "@/lib/coach/continuous-progress";

type Turn = { who: "student" | "pau"; text: string };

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

const same = (a: string, b: string) => a.replace(/\s+/g, " ").trim().toLowerCase() === b.replace(/\s+/g, " ").trim().toLowerCase();

export function replyInputFor(input: {
  section: string;
  ask: string;
  message: string;
  block: string;
  skeleton: unknown;
  progress: unknown;
  turns: Turn[];
}): Record<string, unknown> {
  const history = recentConversationForPrompt(input.turns);
  const last = history.at(-1);
  const conversation = last && last.who === "student" && same(last.text, input.message) ? history : [...history, { who: "student" as const, text: input.message }];
  // What changes least comes first and the student's message stays last, so the model can reuse the long start of
  // the input from the turn before (a faster first word) and still answers the newest message.
  return {
    paper_context: withoutRecentConversation(input.block),
    skeleton: input.skeleton,
    progress: input.progress,
    section: input.section,
    coach_asked: input.ask,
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
