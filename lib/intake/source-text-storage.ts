// SOP: coaching only, never generate submission text

import type { SavedReading } from "@/lib/flow-checks/formatting";
export const SOURCE_TEXT_URL_PREFIX = "url:";

export function normalizeIntakeSourceUrl(url: string): string {
  const trimmed = url.trim();
  try {
    return new URL(trimmed).href;
  } catch {
    return trimmed;
  }
}

export function sourceTextStorageKeyForUrl(url: string): string {
  return `${SOURCE_TEXT_URL_PREFIX}${normalizeIntakeSourceUrl(url)}`;
}

export function urlFromSourceTextStorageKey(key: string): string | null {
  if (!key.startsWith(SOURCE_TEXT_URL_PREFIX)) return null;
  return key.slice(SOURCE_TEXT_URL_PREFIX.length);
}

export function sourceTextBodyForReading(
  reading: SavedReading,
  texts: Map<string, string> | Record<string, string>,
): string {
  const map = texts instanceof Map ? texts : new Map(Object.entries(texts));
  const title = reading.title.replace(/\s+/g, " ").trim();
  const url = reading.url?.trim();
  const fromTitle = title ? (map.get(title) ?? map.get(reading.title) ?? "").trim() : "";
  if (url && /^https?:\/\//i.test(url)) {
    const key = sourceTextStorageKeyForUrl(url);
    const fromUrl = map.get(key)?.trim() ?? "";
    if (fromUrl) return fromUrl;
  }
  return fromTitle;
}