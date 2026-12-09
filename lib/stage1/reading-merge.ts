import type { ProvidedReading } from "@/lib/assignment/schema";
import { lastNameToken } from "@/lib/flow-checks/reading-details";

function normTitle(title: string): string {
  return title.replace(/\s+/g, " ").trim().toLowerCase().replace(/[^\w\s]/g, "");
}

function authorLastKeys(value: string): string[] {
  const chunks = value.split(/\s+&\s+|\s+and\s+/i).map((p) => p.trim()).filter(Boolean);
  const keys: string[] = [];
  for (const chunk of chunks) {
    const fromApa = chunk.match(/^([A-Za-z][A-Za-z' -]+),\s*[A-Z]/);
    const label = fromApa ? fromApa[1]!.trim() : chunk;
    const last = lastNameToken(label).toLowerCase().replace(/[^a-z]/g, "");
    if (last.length >= 3) keys.push(last);
  }
  return keys;
}

function authorsMatch(a: string, b: string): boolean {
  const la = authorLastKeys(a);
  const lb = authorLastKeys(b);
  if (!la.length || !lb.length) return false;
  return la.some((x) => lb.includes(x));
}

function authorLabelInReading(label: string, reading: ProvidedReading): boolean {
  const keys = authorLastKeys(label);
  if (!keys.length) return false;
  const blob = `${reading.title ?? ""} ${reading.author ?? ""}`.toLowerCase();
  return keys.some((k) => k.length >= 4 && blob.includes(k));
}

export function isAuthorOnlyCaptureTitle(title: string): boolean {
  const t = title.trim();
  if (t.length < 4 || t.length > 80) return false;
  if (!/^[A-Z][A-Za-z' -]+,\s*(?:[A-Z]\.?\s*)+/.test(t)) return false;
  return !/\b(studies|research|disobedience|letter|address|placebo|ethical)\b/i.test(t);
}

/** Two readings match only when normalized titles are the same (not when one title is a prefix of another work). */
export function titlesOverlap(a: string, b: string): boolean {
  const na = normTitle(a);
  const nb = normTitle(b);
  if (!na || !nb) return false;
  return na === nb;
}

function mergeOne(existing: ProvidedReading, incoming: ProvidedReading): ProvidedReading {
  let title = (incoming.title?.trim() || existing.title?.trim() || "").replace(/\s+/g, " ").trim();
  if (isAuthorOnlyCaptureTitle(incoming.title ?? "") && !isAuthorOnlyCaptureTitle(existing.title ?? "")) {
    title = (existing.title?.trim() || incoming.title?.trim() || "").replace(/\s+/g, " ").trim();
  }
  const urls = [
    existing.url,
    incoming.url,
    ...(existing.extraUrls ?? []),
    ...(incoming.extraUrls ?? []),
  ].filter((u): u is string => Boolean(u?.trim()));
  const uniqueUrls = [...new Set(urls.map((u) => u.trim()))];
  return {
    ...existing,
    ...incoming,
    title: title || existing.title || incoming.title || "Untitled source",
    author: incoming.author?.trim() || existing.author?.trim() || undefined,
    year: incoming.year?.trim() || existing.year?.trim() || undefined,
    url: uniqueUrls[0],
    extraUrls: uniqueUrls.slice(1),
    notes: incoming.notes?.trim() || existing.notes?.trim() || undefined,
    origin: incoming.origin ?? existing.origin ?? "manual",
  };
}

function openTitleSlots(list: ProvidedReading[]): ProvidedReading[] {
  return list.filter(
    (ex) =>
      !isAuthorOnlyCaptureTitle(ex.title ?? "") &&
      !/^https?:\/\//i.test(ex.title ?? "") &&
      !ex.url?.trim(),
  );
}

function mergeOneIncoming(out: ProvidedReading[], row: ProvidedReading, authorOnlyIndex?: number): void {
  let idx = out.findIndex(
    (ex) =>
      titlesOverlap(ex.title ?? "", row.title ?? "") ||
      (row.url && ex.url === row.url) ||
      (row.author && ex.author && authorsMatch(row.author, ex.author)) ||
      (isAuthorOnlyCaptureTitle(row.title ?? "") && ex.author && authorsMatch(row.title ?? "", ex.author)) ||
      (isAuthorOnlyCaptureTitle(ex.title ?? "") && row.author && authorsMatch(ex.title ?? "", row.author)) ||
      (isAuthorOnlyCaptureTitle(row.title ?? "") && authorLabelInReading(row.title ?? "", ex)),
  );
  if (idx < 0 && isAuthorOnlyCaptureTitle(row.title ?? "") && (row.url || row.author)) {
    const open = openTitleSlots(out);
    if (open.length === 1) idx = out.indexOf(open[0]!);
    else if (open.length > 1 && authorOnlyIndex !== undefined && open[authorOnlyIndex]) {
      idx = out.indexOf(open[authorOnlyIndex]!);
    }
  }
  if (idx >= 0) out[idx] = mergeOne(out[idx]!, row);
  else out.push(row);
}

/** Merge structured sources into the card list without duplicate titles. */
export function mergeProvidedReadings(list: ProvidedReading[], incoming: ProvidedReading[]): ProvidedReading[] {
  const out = [...list];
  const authorOnlyIncoming = incoming.filter((r) => r.title?.trim() && isAuthorOnlyCaptureTitle(r.title));
  const otherIncoming = incoming.filter((r) => r.title?.trim() && !isAuthorOnlyCaptureTitle(r.title));

  for (const row of otherIncoming) {
    if (!row.url) mergeOneIncoming(out, row);
    else mergeOneIncoming(out, row);
  }
  for (const row of incoming.filter((r) => r.url && !r.title?.trim())) {
    mergeOneIncoming(out, row);
  }

  authorOnlyIncoming.forEach((row, i) => mergeOneIncoming(out, row, i));
  return dedupeProvidedReadings(out);
}

function normalizeReadingUrl(url?: string | null): string | null {
  const trimmed = (url ?? "").trim();
  if (!trimmed || !/^https?:\/\//i.test(trimmed)) return null;
  try {
    return new URL(trimmed).href;
  } catch {
    return trimmed;
  }
}

/** Collapse duplicate saved sources (URL first, then normalized title). */
export function dedupeProvidedReadings(list: ProvidedReading[]): ProvidedReading[] {
  const byUrl = new Map<string, ProvidedReading>();
  const noUrl: ProvidedReading[] = [];
  for (const row of list) {
    const url = normalizeReadingUrl(row.url);
    if (url) {
      const prev = byUrl.get(url);
      byUrl.set(url, prev ? mergeOne(prev, row) : row);
    } else {
      noUrl.push(row);
    }
  }
  const out = [...byUrl.values()];
  for (const row of noUrl) {
    const title = normTitle(row.title ?? "");
    if (!title) {
      out.push(row);
      continue;
    }
    const idx = out.findIndex((ex) => normTitle(ex.title ?? "") === title);
    if (idx >= 0) out[idx] = mergeOne(out[idx]!, row);
    else out.push(row);
  }
  return out;
}