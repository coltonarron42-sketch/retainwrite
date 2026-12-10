import { createHash } from "node:crypto";

const WINDOW_MS = 10 * 60 * 1000;
const DEFAULT_MAX_PER_WINDOW = 6;

type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();

function maxPerWindow(): number {
  const raw = process.env.AI_CHECKER_GRADE_MAX_PER_WINDOW;
  if (!raw) return DEFAULT_MAX_PER_WINDOW;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : DEFAULT_MAX_PER_WINDOW;
}

export function hashAiCheckerClientIp(ip: string): string {
  const salt = process.env.CRON_SECRET ?? "ai-checker-grade-v1";
  return createHash("sha256").update(`${salt}:${ip}`).digest("hex").slice(0, 24);
}

/** Returns true when the client is over the cap (no grade should run). */
export function aiCheckerGradeRateLimited(ipHash: string, now = Date.now()): boolean {
  const bucket = buckets.get(ipHash);
  if (!bucket || now >= bucket.resetAt) return false;
  return bucket.count >= maxPerWindow();
}

export function recordAiCheckerGradeAttempt(ipHash: string, now = Date.now()): void {
  const max = maxPerWindow();
  const bucket = buckets.get(ipHash);
  if (!bucket || now >= bucket.resetAt) {
    buckets.set(ipHash, { count: 1, resetAt: now + WINDOW_MS });
    return;
  }
  bucket.count += 1;
  if (bucket.count > max) bucket.count = max;
}

export function resetAiCheckerGradeRateLimitsForTests(): void {
  buckets.clear();
}

export function aiCheckerEmailRateLimited(ipHash: string, now = Date.now()): boolean {
  return aiCheckerGradeRateLimited(`email:${ipHash}`, now);
}

export function recordAiCheckerEmailAttempt(ipHash: string, now = Date.now()): void {
  recordAiCheckerGradeAttempt(`email:${ipHash}`, now);
}