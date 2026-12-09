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
import {
  SOURCE_TEXT_URL_PREFIX,
  normalizeIntakeSourceUrl,
  sourceTextStorageKeyForUrl,
  urlFromSourceTextStorageKey,
} from "@/lib/intake/source-text-storage";

export function normalizeSourceTextTitleKey(title: string): string {
  return title.replace(/\s+/g, " ").trim().replace(/\.+$/, "").trim();
}

function publicUrl(row: { url?: string | null }): string | null {
  const u = (row.url ?? "").trim();
  return u && /^https?:\/\//i.test(u) ? u : null;
}

export function intakeSourceChecksByUrl(
  cache: IntakeSourceCheckCache | null | undefined,
): Record<string, IntakeSourceCheckEntry> {
  const out: Record<string, IntakeSourceCheckEntry> = {};
  for (const entry of Object.values(cache?.byUrl ?? {})) {
    const url = normalizeIntakeSourceUrl(entry.url);
    out[url] = { ...entry, url };
  }
  return out;
}

export function intakeSourceCheckRank(entry: IntakeSourceCheckEntry): number {
  let score = 0;
  if (entry.status === "readable_full") score += 20;
  else if (entry.status === "abstract_only") score += 10;
  if (entry.via === "upload") score += 6;
  return score;
}

/** Prefer uploaded full text over a later abstract-only link scrape for the same URL. */
export function pickStrongerIntakeSourceCheckEntry(
  prior: IntakeSourceCheckEntry | undefined,
  incoming: IntakeSourceCheckEntry,
): IntakeSourceCheckEntry {
  const url = normalizeIntakeSourceUrl(incoming.url);
  const next = { ...incoming, url };
  if (!prior) return next;
  const keepPrior = intakeSourceCheckRank(prior) > intakeSourceCheckRank(next);
  return keepPrior ? { ...prior, url: normalizeIntakeSourceUrl(prior.url) } : next;
}

export function mergeIntakeSourceCheckByUrl(
  prior: Record<string, IntakeSourceCheckEntry>,
  incoming: Record<string, IntakeSourceCheckEntry>,
): Record<string, IntakeSourceCheckEntry> {
  const out = { ...prior };
  for (const [rawUrl, entry] of Object.entries(incoming)) {
    const url = normalizeIntakeSourceUrl(rawUrl);
    out[url] = pickStrongerIntakeSourceCheckEntry(out[url], entry);
  }
  return out;
}

export function entriesFromResults(results: IntakeSourceCheckResult[]): Record<string, IntakeSourceCheckEntry> {
  const out: Record<string, IntakeSourceCheckEntry> = {};
  for (const row of results) {
    const url = normalizeIntakeSourceUrl(row.entry.url);
    out[url] = pickStrongerIntakeSourceCheckEntry(out[url], row.entry);
  }
  return out;
}

export function shouldSkipIntakeSourceRecheck(entry: IntakeSourceCheckEntry | undefined): boolean {
  return Boolean(entry && entry.status === "readable_full" && entry.via === "upload");
}

export function applySourceCheckTitlesToReadings(
  readings: ProvidedReading[],
  byUrl: Record<string, IntakeSourceCheckEntry>,
): ProvidedReading[] {
  return readings.map((row) => {
    const url = publicUrl(row);
    const check = url ? byUrl[url] : undefined;
    const title = row.title?.replace(/\s+/g, " ").trim() ?? "";
    const preferCheckTitle =
      check &&
      check.cacheTitle &&
      (!title ||
        isRejectedIntakeSourceLabel(title) ||
        (title.toLowerCase() === title && /[a-z]{4,}/.test(title)));
    if (preferCheckTitle && !isRejectedIntakeSourceLabel(check.cacheTitle)) {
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
  const canonical = sourceTextStorageKeyForUrl(entry.url);
  if (key.startsWith(SOURCE_TEXT_URL_PREFIX)) {
    const keyUrl = urlFromSourceTextStorageKey(key);
    if (!keyUrl) return true;
    if (normalizeIntakeSourceUrl(keyUrl) !== normalizeIntakeSourceUrl(entry.url)) return false;
    return key !== canonical;
  }
  if (key === canonical) return false;
  if (isRejectedIntakeSourceLabel(key)) return true;
  const keyUrl = urlFromSourceTextStorageKey(key);
  if (keyUrl && normalizeIntakeSourceUrl(keyUrl) === normalizeIntakeSourceUrl(entry.url)) return key !== canonical;
  if (key === entry.cacheTitle || key === entry.url || key === hostPathLabelForUrl(entry.url)) return true;
  return false;
}

function shouldPersistSourceTextBody(result: IntakeSourceCheckResult): boolean {
  const text = result.text?.replace(/\s+/g, " ").trim() ?? "";
  if (!text) return false;
  if (result.entry.status === "readable_full") return true;
  return result.entry.via === "upload";
}

function titleKeysForIntakeUrl(
  readings: ProvidedReading[] | undefined,
  url: string,
  entry: IntakeSourceCheckEntry,
): string[] {
  const keys = new Set<string>();
  const norm = normalizeIntakeSourceUrl(url);
  if (entry.cacheTitle?.trim()) {
    const cacheTitle = entry.cacheTitle.replace(/\s+/g, " ").trim();
    keys.add(cacheTitle);
    keys.add(normalizeSourceTextTitleKey(cacheTitle));
  }
  for (const row of readings ?? []) {
    const rowUrl = publicUrl(row);
    if (!rowUrl || normalizeIntakeSourceUrl(rowUrl) !== norm) continue;
    const title = row.title?.replace(/\s+/g, " ").trim();
    if (title) {
      keys.add(title);
      keys.add(normalizeSourceTextTitleKey(title));
    }
  }
  return [...keys].filter((key) => !isRejectedIntakeSourceLabel(key));
}

function preserveUrlKeyedSourceBodies(prior: SourceTextCache | null, next: SourceTextCache): void {
  for (const [key, body] of Object.entries(prior ?? {})) {
    if (!key.startsWith(SOURCE_TEXT_URL_PREFIX) || !body.trim()) continue;
    if (!next[key]?.trim()) next[key] = body;
  }
}

export function mergeSourceTextCacheWithResults(
  prior: SourceTextCache | null,
  results: IntakeSourceCheckResult[],
  checkCache: IntakeSourceCheckCache,
  priorCheckCache?: IntakeSourceCheckCache | null,
  readings?: ProvidedReading[],
): SourceTextCache {
  const next: SourceTextCache = {};
  for (const [key, body] of Object.entries(prior ?? {})) {
    if (!isRejectedIntakeSourceLabel(key)) next[key] = body;
  }
  for (const result of results) {
    if (!shouldPersistSourceTextBody(result)) continue;
    const url = normalizeIntakeSourceUrl(result.entry.url);
    const entry = checkCache.byUrl[url] ?? { ...result.entry, url };
    const previous = priorCheckCache?.byUrl[url];
    if (previous?.cacheTitle) delete next[previous.cacheTitle];
    for (const key of Object.keys(next)) {
      if (isStaleSourceTextKeyForUrl(key, entry)) delete next[key];
    }
    const body = result.text!.replace(/\s+/g, " ").trim().slice(0, 120_000);
    const storageKey = sourceTextStorageKeyForUrl(url);
    next[storageKey] = body;
    if (result.entry.via === "upload") {
      for (const titleKey of titleKeysForIntakeUrl(readings, url, entry)) {
        next[titleKey] = body;
        const normalized = normalizeSourceTextTitleKey(titleKey);
        if (normalized !== titleKey) next[normalized] = body;
      }
    }
  }
  preserveUrlKeyedSourceBodies(prior, next);
  return next;
}