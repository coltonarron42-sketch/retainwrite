/** Log and timing fields for one continuous-chat turn, so a scripted fallback reply is never mistaken for a model reply. */

export function continuousLogFields(input: {
  usedFallback: boolean;
  retried: boolean;
  modelMs: number;
  calls: number;
  promptChars: number;
  failure: string | null;
  /** Why words already shown were cleared, if any (#474). */
  resets?: string[];
  /** Which path answered (continuous, chat, responses+web_search, ...), logged for every request. */
  path?: string;
  totalMs?: number;
}) {
  return {
    fallback: input.usedFallback,
    retry: input.retried,
    modelMs: Math.max(0, Math.round(input.modelMs)),
    modelCalls: input.calls,
    promptChars: input.promptChars,
    modelFailure: input.failure,
    ...(input.resets?.length ? { resets: input.resets } : {}),
    ...(input.path !== undefined ? { path: input.path } : {}),
    ...(input.totalMs !== undefined ? { totalMs: Math.max(0, Math.round(input.totalMs)) } : {}),
  };
}

export function formatContinuousServerTiming(parts: { authMs: number; loadMs: number; modelMs: number; totalMs: number }): string {
  const safe = (v: number) => Math.max(0, Math.round(Number.isFinite(v) ? v : 0));
  return `auth;dur=${safe(parts.authMs)}, load;dur=${safe(parts.loadMs)}, model;dur=${safe(parts.modelMs)}, total;dur=${safe(parts.totalMs)}`;
}
