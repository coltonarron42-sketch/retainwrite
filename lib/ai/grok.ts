/**
 * xAI Grok client via the official OpenAI SDK.
 * // SOP: coaching only, never generate submission text
 */

import OpenAI from "openai";
import { MODEL_FAST, MODEL_STRONG } from "@/lib/config";
import { assertCoachingOnly } from "@/lib/ai/guard";

let client: OpenAI | null = null;

export function hasGrokKey(): boolean {
  return Boolean(process.env.GROK_API_KEY?.trim());
}

export function getGrokClient(): OpenAI | null {
  if (!hasGrokKey()) return null;
  if (!client) {
    client = new OpenAI({
      apiKey: process.env.GROK_API_KEY,
      baseURL: "https://api.x.ai/v1",
    });
  }
  return client;
}

export type GrokChatOpts = {
  model: typeof MODEL_FAST | typeof MODEL_STRONG;
  system: string;
  user: string;
  /** When set, passed to the API (e.g. 0 for deterministic grading). */
  temperature?: number;
  reasoningEffort?: "none" | "low" | "high";
  jsonSchema?: {
    name: string;
    schema: Record<string, unknown>;
  };
  timeoutMs?: number;
  /**
   * A stable id for the paper (or chat). It is sent as x-grok-conv-id so every turn goes to the same model
   * server, where the long start of her prompt is already computed. That shortens the wait for the first word.
   */
  conversationId?: string;
};

/** Request options shared by every chat call: the abort signal, the timeout and the routing id. */
function requestOptions(opts: { conversationId?: string }, signal: AbortSignal, timeout: number) {
  const id = opts.conversationId?.trim();
  return { signal, timeout, ...(id ? { headers: { "x-grok-conv-id": id } } : {}) };
}

type GrokChatResult =
  | {
      ok: true;
      text: string;
      model: string;
    }
  | {
      ok: false;
      reason: string;
    };

/** One plain-text chat turn: no response format, so the model just writes (streamable later). */
export async function grokChatText(opts: Omit<GrokChatOpts, "jsonSchema">): Promise<GrokChatResult> {
  return grokChatCore(opts, "text");
}

/**
 * Plain-text chat turn that hands each piece of the reply to `onDelta` as it is written. A failure partway
 * returns `stream_failed`; the caller decides whether to try again (it never uses a half reply).
 */
export async function grokChatTextStream(
  opts: Omit<GrokChatOpts, "jsonSchema"> & { onDelta: (text: string) => void },
): Promise<GrokChatResult> {
  const grok = getGrokClient();
  if (!grok) return { ok: false, reason: "missing_key" };
  const effort = opts.reasoningEffort ?? (opts.model === MODEL_STRONG ? "low" : "none");
  const timeoutMs = opts.timeoutMs ?? (opts.model === MODEL_STRONG ? 30_000 : 8_000);
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let firstMs: number | null = null;
  try {
    // // SOP: coaching only, never generate submission text
    const stream = (await grok.chat.completions.create(
      {
        model: opts.model,
        messages: [
          { role: "system", content: opts.system },
          { role: "user", content: opts.user },
        ],
        stream: true,
        // The last chunk carries usage, so the log shows how much of her prompt was already cached.
        stream_options: { include_usage: true },
        ...(opts.temperature !== undefined ? { temperature: opts.temperature } : {}),
        reasoning_effort: effort,
      } as OpenAI.Chat.Completions.ChatCompletionCreateParamsStreaming,
      requestOptions(opts, controller.signal, timeoutMs),
    )) as AsyncIterable<OpenAI.Chat.Completions.ChatCompletionChunk>;
    let text = "";
    let cachedTokens: number | null = null;
    for await (const chunk of stream) {
      const cached = (chunk.usage as { prompt_tokens_details?: { cached_tokens?: number } } | null | undefined)?.prompt_tokens_details?.cached_tokens;
      if (typeof cached === "number") cachedTokens = cached;
      const piece = chunk.choices[0]?.delta?.content ?? "";
      if (!piece) continue;
      if (firstMs === null) firstMs = Date.now() - started;
      text += piece;
      opts.onDelta(piece);
    }
    clearTimeout(timer);
    const full = text.trim();
    const guard = assertCoachingOnly(full);
    if (!guard.ok) return { ok: false, reason: guard.reason };
    console.info("[grok] stream finished", { ms: Date.now() - started, firstMs, cachedTokens, model: opts.model });
    return { ok: true, text: full, model: opts.model };
  } catch (err) {
    clearTimeout(timer);
    const message = err instanceof Error ? err.message : "grok_error";
    const timedOut = /abort|timeout/i.test(message);
    console.warn("[grok] stream failed", { ms: Date.now() - started, firstMs, model: opts.model, timeout: timedOut, message: message.slice(0, 200) });
    return { ok: false, reason: timedOut ? "timeout" : "stream_failed" };
  }
}

export async function grokChatJson(opts: GrokChatOpts): Promise<GrokChatResult> {
  return grokChatCore(opts, "json");
}

async function grokChatCore(opts: GrokChatOpts, mode: "json" | "text"): Promise<GrokChatResult> {
  const grok = getGrokClient();
  if (!grok) return { ok: false, reason: "missing_key" };

  const effort =
    opts.reasoningEffort ??
    (opts.model === MODEL_STRONG ? "low" : "none");

  const started = Date.now();
  try {
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      opts.timeoutMs ?? (opts.model === MODEL_STRONG ? 30_000 : 8_000),
    );

    // // SOP: coaching only, never generate submission text
    const response = await Promise.race([
      grok.chat.completions.create(
        {
          model: opts.model,
          messages: [
            { role: "system", content: opts.system },
            { role: "user", content: opts.user },
          ],
          ...(mode === "text"
            ? {}
            : {
                response_format: opts.jsonSchema
                  ? {
                      type: "json_schema",
                      json_schema: {
                        name: opts.jsonSchema.name,
                        strict: true,
                        schema: opts.jsonSchema.schema,
                      },
                    }
                  : { type: "json_object" },
              }),
          ...(opts.temperature !== undefined ? { temperature: opts.temperature } : {}),
          // xAI reads reasoning effort from the request body. It was only sent as
          // a header before, which the API ignores, so grok-4.7 ran at its
          // default "high" effort and every assignment read hit the timeout.
          reasoning_effort: effort,
        } as OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming,
        requestOptions(opts, controller.signal, opts.timeoutMs ?? (opts.model === MODEL_STRONG ? 30_000 : 8_000)),
      ),
      new Promise<never>((_, reject) => {
        controller.signal.addEventListener("abort", () => reject(new Error("timeout")), { once: true });
      }),
    ]);
    clearTimeout(timer);

    const text = response.choices[0]?.message?.content?.trim() ?? "";
    const guard = assertCoachingOnly(text);
    if (!guard.ok) return { ok: false, reason: guard.reason };

    console.info("[grok] read finished", { ms: Date.now() - started, model: opts.model, timeout: false });
    return { ok: true, text, model: opts.model };
  } catch (err) {
    const message = err instanceof Error ? err.message : "grok_error";
    const timedOut = /abort|timeout/i.test(message);
    const status = (err as { status?: number } | null)?.status ?? null;
    console.warn("[grok] read failed", {
      ms: Date.now() - started,
      model: opts.model,
      timeout: timedOut,
      status,
      message: message.slice(0, 200),
    });
    return { ok: false, reason: timedOut ? "timeout" : "request_failed" };
  }
}

export { MODEL_FAST, MODEL_STRONG };
