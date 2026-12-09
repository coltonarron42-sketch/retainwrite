// SOP: coaching only, never generate submission text

import type { SavedReading } from "@/lib/flow-checks/formatting";

const MAX_BYTES = 120_000;
const TIMEOUT_MS = 8_000;

export type SourceTextCache = Record<string, string>;

export function sourceTextCacheKey(paperId: string): string {
  return `flow_checks:source_text:${paperId}`;
}

function publicUrl(reading: SavedReading): string | null {
  const u = (reading.url ?? "").trim();
  if (!u || !/^https?:\/\//i.test(u)) return null;
  return u;
}

export async function fetchSourceText(url: string): Promise<string | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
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
}): Promise<SourceTextCache> {
  const merged: SourceTextCache = { ...(input.cache ?? {}) };
  await Promise.all(
    input.readings.map(async (reading) => {
      const title = reading.title.replace(/\s+/g, " ").trim();
      if (merged[title]) return;
      const url = publicUrl(reading);
      if (!url) return;
      const body = await fetchSourceText(url);
      if (body) merged[title] = body;
    }),
  );
  return merged;
}

export function sourceTextMap(cache: SourceTextCache | null | undefined): Map<string, string> {
  return new Map(Object.entries(cache ?? {}).filter(([, v]) => v.trim().length > 0));
}