/**
 * One turn of the continuous chat: Pau answers in her own words (plain text, streamed when asked), then a
 * separate bookkeeping call reads the same context plus her final reply and says what to save to the
 * Skeleton, so the two agree and a line lands in the section she means (#460, #472). The saved result goes to
 * `onCapture` the moment it is ready, so the Skeleton updates without waiting for anything else (#467). No code
 * replaces her reply with fixed
 * text. A reply that contradicts the page is regenerated once with the reason; a real model failure
 * is retried once, then the student sees a short honest error (North Star NS-13, NS-14).
 * // SOP: coaching only, never generate submission text
 */
import { pauParasFromText } from "@/lib/coach/pau-text";
import { pageCheckFor, skeletonConflictNote, withoutConflicts } from "@/lib/coach/continuous-progress";
import { CONTINUOUS_CAPTURE_SCHEMA, parseContinuousTurnOutput, type ContinuousTurnPayload } from "@/lib/coach/continuous-turn";
import type { SharedPaperDocument } from "@/lib/papers/shared-document";

export type ModelCall = (args: {
  system: string;
  user: string;
  /** Only the bookkeeping call has a schema. Pau's reply is plain text. */
  schema?: { name: string; schema: Record<string, unknown> };
  effort: "none" | "low" | "high";
  timeoutMs: number;
  /** Pau's reply only: each piece of her words as it is written. */
  onDelta?: (text: string) => void;
}) => Promise<{ ok: true; text: string } | { ok: false; reason: string }>;

/** Shown only when the model really failed twice. It is an error, not coaching. */
export const CONTINUOUS_REPLY_FAILURE = ["Sorry, I couldn't answer that just now. Please send it again in a moment."];

type Stats = { usedFallback: boolean; retried: boolean; modelMs: number; calls: number; promptChars: number; failure: string | null; /** Why words already shown were cleared (#474): a redo and its reason, a failed attempt, or final words that differ. */ resets?: string[] };

/** A reason to redo the reply, plus how to trim it if the redo is still not right. */
type Review = { note: string; salvage: (paras: string[]) => string[] } | null;

export async function runContinuousTurn(input: {
  call: ModelCall;
  replySystem: string;
  captureSystem: string;
  replyUser: Record<string, unknown>;
  captureUser: Record<string, unknown>;
  doc: SharedPaperDocument | null | undefined;
  message: string;
  priorStudentTexts: string[];
  effort: "none" | "low" | "high";
  replyMs: number;
  retryMs: number;
  /** Optional formatting-only pass over Pau's paragraphs. It must not remove her sentences. */
  clean?: (paras: string[]) => string[];
  /** Route-side checks (ghost copy, pasteable prose). A note means: answer again with this reason. */
  review?: (paras: string[]) => Review;
  /** Streaming hooks (reply words only). `onReset` clears words already sent before a new attempt. */
  onDelta?: (text: string) => void;
  onReset?: () => void;
  /** Pau's final paragraphs, announced before the bookkeeping call so the student reads her words while it runs. */
  onReply?: (paras: string[]) => void;
  /** The save, the moment the bookkeeping call has answered, so the Skeleton can update without waiting for anything else. */
  onCapture?: (payload: ContinuousTurnPayload) => void;
  stats: Stats;
}): Promise<{ paras: string[]; payload: ContinuousTurnPayload; failed: boolean }> {
  const pageCheck = pageCheckFor({ message: input.message, doc: input.doc, priorStudentTexts: input.priorStudentTexts });
  const replyUser = JSON.stringify(pageCheck ? { ...input.replyUser, page_check: pageCheck } : input.replyUser);
  input.stats.promptChars = input.replySystem.length + replyUser.length + input.captureSystem.length + JSON.stringify(input.captureUser).length;

  const timed = async (args: Parameters<ModelCall>[0]) => {
    const started = Date.now();
    input.stats.calls += 1;
    const res = await input.call(args);
    input.stats.modelMs += Date.now() - started;
    return res;
  };

  // What has been sent to the chat since the last reset, so the final words can be matched to it.
  let streamed = "";
  const sendDelta = input.onDelta
    ? (text: string) => {
        streamed += text;
        input.onDelta?.(text);
      }
    : undefined;
  let cleared = false;
  const sendReset = (why: string) => {
    if (streamed) {
      cleared = true;
      input.stats.resets = [...(input.stats.resets ?? []), why];
      input.onReset?.();
    }
    streamed = "";
  };
  let attempts = 0;
  const ask = async (timeoutMs: number, extra = ""): Promise<string[]> => {
    if (attempts > 0) sendReset(extra ? `redo: ${extra.slice(0, 48)}` : "retry_after_failed_attempt");
    attempts += 1;
    const res = await timed({
      system: extra ? `${input.replySystem}\n\n${extra}` : input.replySystem,
      user: replyUser,
      effort: input.effort,
      timeoutMs,
      ...(sendDelta ? { onDelta: sendDelta } : {}),
    });
    if (!res.ok) {
      input.stats.failure = res.reason;
      return [];
    }
    const parts = pauParasFromText(res.text);
    return input.clean ? input.clean(parts) : parts;
  };

  const reviewOf = (paras: string[]): Review => {
    const routeReview = input.review?.(paras) ?? null;
    if (routeReview) return routeReview;
    const note = skeletonConflictNote({ paras, doc: input.doc, message: input.message, priorStudentTexts: input.priorStudentTexts });
    return note ? { note, salvage: (p) => withoutConflicts({ paras: p, doc: input.doc, message: input.message, priorStudentTexts: input.priorStudentTexts }) } : null;
  };

  let paras = await ask(input.replyMs);
  if (!paras.length) {
    input.stats.retried = true;
    paras = await ask(input.retryMs);
  }
  if (paras.length) {
    const first = reviewOf(paras);
    if (first) {
      input.stats.retried = true;
      const again = await ask(input.retryMs, first.note);
      if (again.length) {
        const second = reviewOf(again);
        paras = second ? second.salvage(again) : again;
      } else {
        paras = first.salvage(paras);
      }
    }
  }

  const failed = paras.length === 0;
  if (failed) {
    input.stats.usedFallback = true;
    input.stats.failure ??= "empty_reply";
    paras = [...CONTINUOUS_REPLY_FAILURE];
  }
  // What streamed is what stays: if the final words differ (a salvage, the honest error), the chat is reset
  // and shown the final words, so the streamed text, the reply, the saved turn and the answer are one text.
  if (streamed) {
    const shown = pauParasFromText(streamed);
    if (shown.length !== paras.length || shown.some((x, i) => x !== paras[i])) {
      sendReset("final_words_differ");
      input.onDelta?.(paras.join("\n\n"));
    }
  } else if (cleared && input.onDelta && paras.length) {
    // A redo or failed attempt already cleared the chat, and nothing of the final words streamed after it (the redo
    // failed, or its words were trimmed): show the final words, so the chat is not left empty or short (#474).
    input.onDelta(paras.join("\n\n"));
  }
  // The student reads Pau's words now; the Skeleton updates when the bookkeeping call is done.
  input.onReply?.(paras);

  // Bookkeeping reads what Pau read and what she said (#460), with the student's message last.
  const { student_message: studentMessage, ...restOfCapture } = input.captureUser as { student_message?: unknown } & Record<string, unknown>;
  const captureUser = JSON.stringify({ ...restOfCapture, pau_reply: failed ? [] : paras, student_message: studentMessage ?? input.message });
  const captureRes = await timed({ system: input.captureSystem, user: captureUser, schema: { name: "continuous_capture", schema: CONTINUOUS_CAPTURE_SCHEMA as unknown as Record<string, unknown> }, effort: "none", timeoutMs: input.retryMs });
  let capture: Record<string, unknown> | null = null;
  if (captureRes.ok) {
    try {
      capture = JSON.parse(captureRes.text) as Record<string, unknown>;
    } catch {
      capture = null;
    }
  }
  const payload = parseContinuousTurnOutput({ ...(capture ?? {}), paras: failed ? [] : paras });
  input.onCapture?.(payload);
  return { paras, payload, failed };
}
