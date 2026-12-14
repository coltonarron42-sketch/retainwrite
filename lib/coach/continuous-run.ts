/**
 * One turn of the continuous chat: Pau answers in her own words, and a separate bookkeeping call
 * (run at the same time) says what to save to the Skeleton. No code replaces her reply with fixed
 * text. A reply that contradicts the page is regenerated once with the reason; a real model failure
 * is retried once, then the student sees a short honest error (North Star NS-13, NS-14).
 * // SOP: coaching only, never generate submission text
 */
import { pageCheckFor, skeletonConflictNote, withoutConflicts } from "@/lib/coach/continuous-progress";
import { CONTINUOUS_CAPTURE_SCHEMA, CONTINUOUS_REPLY_SCHEMA, parseContinuousTurnOutput, type ContinuousTurnPayload } from "@/lib/coach/continuous-turn";
import type { SharedPaperDocument } from "@/lib/papers/shared-document";

export type ModelCall = (args: {
  system: string;
  user: string;
  schema: { name: string; schema: Record<string, unknown> };
  effort: "none" | "low" | "high";
  timeoutMs: number;
}) => Promise<{ ok: true; text: string } | { ok: false; reason: string }>;

/** Shown only when the model really failed twice. It is an error, not coaching. */
export const CONTINUOUS_REPLY_FAILURE = ["Sorry, I couldn't answer that just now. Please send it again in a moment."];

type Stats = { usedFallback: boolean; retried: boolean; modelMs: number; calls: number; promptChars: number; failure: string | null };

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
  /** Route-side cleanup of Pau's paragraphs. */
  clean: (paras: string[]) => string[];
  /** Route-side checks (ghost copy, pasteable prose). A note means: answer again with this reason. */
  review?: (paras: string[]) => Review;
  stats: Stats;
}): Promise<{ paras: string[]; payload: ContinuousTurnPayload; failed: boolean }> {
  const pageCheck = pageCheckFor({ message: input.message, doc: input.doc, priorStudentTexts: input.priorStudentTexts });
  const replyUser = JSON.stringify(pageCheck ? { ...input.replyUser, page_check: pageCheck } : input.replyUser);
  const captureUser = JSON.stringify(input.captureUser);
  input.stats.promptChars = input.replySystem.length + replyUser.length + input.captureSystem.length + captureUser.length;

  const timed = async (args: Parameters<ModelCall>[0]) => {
    const started = Date.now();
    input.stats.calls += 1;
    const res = await input.call(args);
    input.stats.modelMs += Date.now() - started;
    return res;
  };

  // Bookkeeping runs alongside Pau's reply, so it adds no wait.
  const captured = timed({ system: input.captureSystem, user: captureUser, schema: { name: "continuous_capture", schema: CONTINUOUS_CAPTURE_SCHEMA as unknown as Record<string, unknown> }, effort: "none", timeoutMs: input.replyMs }).then((res) => {
    if (!res.ok) return null;
    try {
      return JSON.parse(res.text) as Record<string, unknown>;
    } catch {
      return null;
    }
  });

  const ask = async (timeoutMs: number, extra = ""): Promise<string[]> => {
    const res = await timed({
      system: extra ? `${input.replySystem}\n\n${extra}` : input.replySystem,
      user: replyUser,
      schema: { name: "pau_reply", schema: CONTINUOUS_REPLY_SCHEMA as unknown as Record<string, unknown> },
      effort: input.effort,
      timeoutMs,
    });
    if (!res.ok) {
      input.stats.failure = res.reason;
      return [];
    }
    try {
      const j = JSON.parse(res.text) as { paras?: unknown };
      return input.clean(Array.isArray(j.paras) ? j.paras.filter((x): x is string => typeof x === "string") : []);
    } catch {
      input.stats.failure = "bad_output";
      return [];
    }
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

  const capture = await captured;
  const failed = paras.length === 0;
  if (failed) {
    input.stats.usedFallback = true;
    input.stats.failure ??= "empty_reply";
    paras = [...CONTINUOUS_REPLY_FAILURE];
  }
  const payload = parseContinuousTurnOutput({ ...(capture ?? {}), paras: failed ? [] : paras });
  return { paras, payload, failed };
}
