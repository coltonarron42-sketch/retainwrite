// SOP: coaching only, never generate submission text

import type { SavedReading } from "@/lib/flow-checks/formatting";
import { isLowQualitySourceText } from "@/lib/flow-checks/source-text-quality";
import { loadSourceTextForUrl } from "@/lib/flow-checks/source-text-loader";
import type { IntakeSourceCheckEntry } from "@/lib/intake/source-check-types";
import {
  normalizeIntakeSourceUrl,
  sourceTextBodyForReading,
  sourceTextStorageKeyForUrl,
} from "@/lib/intake/source-text-storage";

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

function normTitleKey(title: string): string {
  return title.replace(/\s+/g, " ").trim().toLowerCase().replace(/[^\w\s]/g, "");
}

/** Merge paper_context uploads; never attach upload text to a different saved source by fuzzy title. */
export function mergeUploadedReadingBodies(input: {
  readings: SavedReading[];
  cache: SourceTextCache | null | undefined;
  uploaded: { title: string; text: string }[];
}): SourceTextCache {
  const merged: SourceTextCache = { ...(input.cache ?? {}) };
  for (const reading of input.readings) {
    const title = reading.title.replace(/\s+/g, " ").trim();
    if (!title || merged[title]?.trim()) continue;
    const nt = normTitleKey(title);
    const hit = input.uploaded.find((row) => row.text.trim() && normTitleKey(row.title) === nt);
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
  return loadSourceTextForUrl(url, { timeoutMs });
}

function readingUrlHasUploadedBody(input: {
  url: string;
  cache: SourceTextCache;
  intakeChecksByUrl?: Record<string, IntakeSourceCheckEntry>;
}): boolean {
  const norm = normalizeIntakeSourceUrl(input.url);
  const check = input.intakeChecksByUrl?.[norm];
  if (check?.via === "upload" && check.status === "readable_full") return true;
  const urlKey = sourceTextStorageKeyForUrl(input.url);
  return Boolean(input.cache[urlKey]?.trim());
}

export async function loadSourceTextsForReadings(input: {
  readings: SavedReading[];
  cache: SourceTextCache | null | undefined;
  fetchTimeoutMs?: number;
  intakeChecksByUrl?: Record<string, IntakeSourceCheckEntry>;
}): Promise<SourceTextCache> {
  const merged: SourceTextCache = { ...(input.cache ?? {}) };
  const timeoutMs = input.fetchTimeoutMs ?? TIMEOUT_MS;
  await Promise.all(
    input.readings.map(async (reading) => {
      const url = publicUrl(reading);
      if (!url) return;
      if (readingUrlHasUploadedBody({ url, cache: merged, intakeChecksByUrl: input.intakeChecksByUrl })) return;
      const cached = sourceTextBodyForReading(reading, merged).trim();
      if (cached && !isLowQualitySourceText(cached)) return;
      const body = await fetchSourceText(url, timeoutMs);
      if (body) merged[reading.title.replace(/\s+/g, " ").trim()] = body;
      else if (cached && isLowQualitySourceText(cached)) {
        const title = reading.title.replace(/\s+/g, " ").trim();
        if (merged[title] === cached) delete merged[title];
      }
    }),
  );
  return merged;
}

export function sourceTextCacheGrew(before: SourceTextCache | null | undefined, after: SourceTextCache): boolean {
  const prior = before ?? {};
  for (const [key, body] of Object.entries(after)) {
    if (!body.trim()) continue;
    const was = (prior[key] ?? "").trim();
    const now = body.trim();
    if (was.length < now.length) return true;
    if (was && isLowQualitySourceText(was) && !isLowQualitySourceText(now)) return true;
  }
  for (const [key, body] of Object.entries(prior)) {
    if (!body.trim()) continue;
    if (isLowQualitySourceText(body) && !(after[key] ?? "").trim()) return true;
  }
  return false;
}

export function sourceTextMap(
  cache: SourceTextCache | null | undefined,
  readings?: SavedReading[],
): Map<string, string> {
  const map = new Map(Object.entries(cache ?? {}).filter(([, v]) => v.trim().length > 0));
  if (readings?.length) {
    for (const reading of readings) {
      const title = reading.title.replace(/\s+/g, " ").trim();
      if (!title || map.get(title)?.trim()) continue;
      const body = sourceTextBodyForReading(reading, map);
      if (body.trim()) map.set(title, body);
    }
  }
  return map;
}