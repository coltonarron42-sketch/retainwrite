// SOP: coaching only, never generate submission text

import type { ProvidedReading } from "@/lib/assignment/schema";
import type { SourceTextCache } from "@/lib/flow-checks/source-text";
import {
  hostPathLabelForUrl,
  intakeSourceCheckDisplayLabel,
  isRejectedIntakeSourceLabel,
} from "@/lib/intake/source-check-label";
import type { IntakeSourceCheckCache, IntakeSourceCheckEntry } from "@/lib/intake/source-check-types";
import type { IntakeSourceCheckResult } from "@/lib/intake/source-check";

function publicUrl(row: { url?: string | null }): string | null {
  const u = (row.url ?? "").trim();
  return u && /^https?:\/\//i.test(u) ? u : null;
}

export function intakeSourceChecksByUrl(
  cache: IntakeSourceCheckCache | null | undefined,
): Record<string, IntakeSourceCheckEntry> {
  const out: Record<string, IntakeSourceCheckEntry> = {};
  for (const entry of Object.values(cache?.byUrl ?? {})) out[entry.url] = entry;
  return out;
}

export function entriesFromResults(results: IntakeSourceCheckResult[]): Record<string, IntakeSourceCheckEntry> {
  const out: Record<string, IntakeSourceCheckEntry> = {};
  for (const row of results) out[row.entry.url] = row.entry;
  return out;
}

export function applySourceCheckTitlesToReadings(
  readings: ProvidedReading[],
  byUrl: Record<string, IntakeSourceCheckEntry>,
): ProvidedReading[] {
  return readings.map((row) => {
    const url = publicUrl(row);
    const check = url ? byUrl[url] : undefined;
    const title = row.title?.replace(/\s+/g, " ").trim() ?? "";
    if (check && (!title || isRejectedIntakeSourceLabel(title))) {
      return { ...row, title: check.cacheTitle };
    }
    if (!title || isRejectedIntakeSourceLabel(title)) {
      if (url) {
        const label = check
          ? intakeSourceCheckDisplayLabel(check)
          : hostPathLabelForUrl(url);
        return { ...row, title: label };
      }
      const { title: _drop, ...rest } = row;
      return rest;
    }
    return row;
  });
}

function isStaleSourceTextKeyForUrl(key: string, entry: IntakeSourceCheckEntry): boolean {
  if (key === entry.cacheTitle) return false;
  if (isRejectedIntakeSourceLabel(key)) return true;
  if (key === entry.url || key === hostPathLabelForUrl(entry.url)) return true;
  return false;
}

export function mergeSourceTextCacheWithResults(
  prior: SourceTextCache | null,
  results: IntakeSourceCheckResult[],
  checkCache: IntakeSourceCheckCache,
  priorCheckCache?: IntakeSourceCheckCache | null,
): SourceTextCache {
  const next: SourceTextCache = {};
  for (const [key, body] of Object.entries(prior ?? {})) {
    if (!isRejectedIntakeSourceLabel(key)) next[key] = body;
  }
  for (const result of results) {
    if (result.entry.status !== "readable_full" || !result.text?.trim()) continue;
    const entry = checkCache.byUrl[result.entry.url] ?? result.entry;
    const previous = priorCheckCache?.byUrl[result.entry.url];
    if (previous?.cacheTitle && previous.cacheTitle !== entry.cacheTitle) {
      delete next[previous.cacheTitle];
    }
    for (const key of Object.keys(next)) {
      if (isStaleSourceTextKeyForUrl(key, entry)) delete next[key];
    }
    next[entry.cacheTitle] = result.text.replace(/\s+/g, " ").trim().slice(0, 120_000);
  }
  return next;
}