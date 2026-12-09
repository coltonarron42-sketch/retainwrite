// SOP: coaching only, never generate submission text

import type { SavedReading } from "@/lib/flow-checks/formatting";
import { sameWork } from "@/lib/stage1/readings";

const MAX_BYTES = 120_000;
const TIMEOUT_MS = 8_000;
const MAX_UPLOAD_CHARS = 120_000;

export type SourceTextCache = Record<string, string>;

export function sourceTextCacheKey(paperId: string): string {
  return `flow_checks:source_text:${paperId}`;
}

export function readSourceTextCacheFromSaves(
  saves: { field_key?: string | null; draft_text?: string | null }[] | null | undefined,
  paperId: string,
): SourceTextCache | null {
  const key = sourceTextCacheKey(paperId);
  const row = (saves ?? []).find((r) => r.field_key === key);
  if (!row?.draft_text) return null;
  try {
    return JSON.parse(row.draft_text) as SourceTextCache;
  } catch {
    return null;
  }
}

/** Merge flow-check cache with uploaded reading bodies (paper_context), keyed by saved reading title. */
export function mergeUploadedReadingBodies(input: {
  readings: SavedReading[];
  cache: SourceTextCache | null | undefined;
  uploaded: { title: string; text: string }[];
}): SourceTextCache {
  const merged: SourceTextCache = { ...(input.cache ?? {}) };
  for (const reading of input.readings) {
    const title = reading.title.replace(/\s+/g, " ").trim();
    if (!title || merged[title]?.trim()) continue;
    const hit = input.uploaded.find((row) => row.text.trim() && sameWork(row.title, title));
    if (hit) merged[title] = hit.text.replace(/\s+/g, " ").trim().slice(0, MAX_UPLOAD_CHARS);
  }
  return merged;
}

function publicUrl(reading: SavedReading): string | null {
  const u = (reading.url ?? "").trim();
  if (!u || !/^https?:\/\//i.test(u)) return null;
  return u;
}

export async function fetchSourceText(url: string, timeoutMs = TIMEOUT_MS): Promise<string | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { "User-Agent": "RetainWrite/1.0 (flow-checks source match)" },
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    const slice = buf.byteLength > MAX_BYTES ? buf.slice(0, MAX_BYTES) : buf;
    const text = new TextDecoder("utf-8", { fatal: false }).decode(slice);
    return text.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, MAX_BYTES) || null;
  } catch {
    return null;
  }
}

export async function loadSourceTextsForReadings(input: {
  readings: SavedReading[];
  cache: SourceTextCache | null | undefined;
  fetchTimeoutMs?: number;
}): Promise<SourceTextCache> {
  const merged: SourceTextCache = { ...(input.cache ?? {}) };
  const timeoutMs = input.fetchTimeoutMs ?? TIMEOUT_MS;
  await Promise.all(
    input.readings.map(async (reading) => {
      const title = reading.title.replace(/\s+/g, " ").trim();
      if (merged[title]) return;
      const url = publicUrl(reading);
      if (!url) return;
      const body = await fetchSourceText(url, timeoutMs);
      if (body) merged[title] = body;
    }),
  );
  return merged;
}

export function sourceTextCacheGrew(before: SourceTextCache | null | undefined, after: SourceTextCache): boolean {
  const prior = before ?? {};
  for (const [key, body] of Object.entries(after)) {
    if (!body.trim()) continue;
    if ((prior[key] ?? "").trim().length < body.trim().length) return true;
  }
  return false;
}

export function sourceTextMap(cache: SourceTextCache | null | undefined): Map<string, string> {
  return new Map(Object.entries(cache ?? {}).filter(([, v]) => v.trim().length > 0));
}