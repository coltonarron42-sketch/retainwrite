// Neutral conversation history line types and merge helpers (no stage gates).

export type PastLine = {
  who: "pau" | "you" | "pick";
  text: string;
  heading?: string | null;
};

export type LoopLine = {
  k: string;
  who: "pau" | "you" | "pick";
  text: string;
  id?: string;
};

export const INTAKE_PAST_KEY = "past_chat:stage1";

export function normalizePauLabel(raw: string): string {
  return raw.replace(/\bPau Pau\b/g, "Pau").replace(/\bPAU PAU\b/g, "PAU");
}

export function readPastLines(raw: string | null | undefined): PastLine[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const result: PastLine[] = [];
    for (const entry of parsed) {
      if (!entry || typeof entry !== "object") continue;
      const obj = entry as Record<string, unknown>;
      const who = obj.who;
      const text = obj.text;
      if (
        typeof text === "string" &&
        (who === "pau" || who === "you" || who === "pick")
      ) {
        result.push({
          who,
          text,
          heading: typeof obj.heading === "string" ? obj.heading : null,
        });
      }
    }
    return result;
  } catch {
    return [];
  }
}

export function combinePastLines(saved: PastLine[], live: PastLine[]): PastLine[] {
  const sig = (item: PastLine) => `${item.who}|${item.text.trim()}`;
  const merged = saved.map((item) => ({ ...item }));
  let cursor = -1;
  for (const item of live) {
    const target = sig(item);
    let nextPos = -1;
    for (let pos = cursor + 1; pos < merged.length; pos++) {
      if (sig(merged[pos]!) === target) {
        nextPos = pos;
        break;
      }
    }
    if (nextPos >= 0) {
      cursor = nextPos;
      continue;
    }
    if (merged.some((existing) => sig(existing) === target)) continue;
    merged.splice(cursor + 1, 0, { ...item });
    cursor += 1;
  }
  return merged;
}

export type IntakeAnswerRecord = {
  questionId?: string | null;
  question_id?: string | null;
  questionText?: string | null;
  answerText?: string | null;
  question_text?: string | null;
  answer_text?: string | null;
};

export function intakeAnswersToPastLines(rows: IntakeAnswerRecord[]): PastLine[] {
  const lines: PastLine[] = [];
  for (const row of rows) {
    const qid = row.questionId ?? row.question_id ?? "";
    const prompt = qid === "stance_early" ? "" : (row.questionText ?? row.question_text ?? "").trim();
    const reply = (row.answerText ?? row.answer_text ?? "").trim();
    if (!reply) continue;
    if (prompt) {
      lines.push({
        who: "pau",
        text: prompt,
        heading: lines.length === 0 ? "Stage 1 · Getting started" : null,
      });
    }
    lines.push({
      who: "you",
      text: reply,
      heading: lines.length === 0 ? "Stage 1 · Getting started" : null,
    });
  }
  return lines;
}

export function prependEarlierLines(
  earlier: PastLine[],
  current: PastLine[],
  currentHeading: string,
): PastLine[] {
  if (earlier.length === 0) return current;
  return [
    ...earlier,
    ...current.map((entry, pos) =>
      pos === 0
        ? {
            ...entry,
            heading: entry.heading ? `${currentHeading} · ${entry.heading}` : currentHeading,
          }
        : entry,
    ),
  ];
}
