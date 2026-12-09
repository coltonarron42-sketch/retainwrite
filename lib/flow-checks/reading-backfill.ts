// SOP: coaching only, never generate submission text

import type { SavedReading } from "@/lib/flow-checks/formatting";
import { normalizeReadingTitleKey, normalizeSavedReading } from "@/lib/flow-checks/reading-details";
import { readingsFromSourcesMessage } from "@/lib/stage1/source-capture";
import { isAuthorOnlyCaptureTitle, mergeProvidedReadings } from "@/lib/stage1/reading-merge";
import type { ProvidedReading } from "@/lib/assignment/schema";
import type { ConfirmTurn } from "@/lib/stage1/confirm-reply";

function isUrlTitle(title: string): boolean {
  return /^https?:\/\//i.test(title.trim());
}

function titlesMatch(saved: string, harvested: string): boolean {
  const a = normalizeReadingTitleKey(saved);
  const b = normalizeReadingTitleKey(harvested);
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.length >= 12 && b.includes(a)) return true;
  if (b.length >= 12 && a.includes(b)) return true;
  return false;
}

/** Fill missing author/year/url on saved readings from assignment text and Stage 1 chat (literal only). */
export function backfillReadingsFromContext(input: {
  readings: SavedReading[];
  assignmentText?: string | null;
  confirmTurns?: ConfirmTurn[] | null;
}): SavedReading[] {
  const blobs: string[] = [];
  if (input.assignmentText?.trim()) blobs.push(input.assignmentText);
  for (const turn of input.confirmTurns ?? []) {
    if (turn.role === "student" && turn.text?.trim()) blobs.push(turn.text);
    if (turn.role === "pau") {
      for (const para of turn.paras ?? []) blobs.push(para);
    }
  }
  let harvested: ProvidedReading[] = [];
  for (const blob of blobs) {
    harvested = mergeProvidedReadings(harvested, readingsFromSourcesMessage(blob));
  }
  let out = input.readings.map((r) => normalizeSavedReading(r));

  for (const row of out) {
    if (isUrlTitle(row.title)) continue;
    const match = harvested.find((h) => h.title && titlesMatch(row.title, h.title));
    if (!match) continue;
    if (!row.author && match.author) row.author = match.author;
    if (!row.year && match.year) row.year = match.year;
    if (!row.url && match.url) row.url = match.url;
    if (match.extraUrls?.length) {
      row.extraUrls = [...new Set([...(row.extraUrls ?? []), ...match.extraUrls])];
    }
    if (!row.notes && match.notes) row.notes = match.notes;
  }

  for (const row of out) {
    if (!isUrlTitle(row.title)) continue;
    const url = (row.url ?? row.title).trim();
    const host = harvested.find((h) => h.url === url || h.extraUrls?.includes(url));
    const peer = host
      ? out.find((r) => !isUrlTitle(r.title) && host.title && titlesMatch(r.title, host.title))
      : out.find((r) => !isUrlTitle(r.title) && (r.url === url || r.extraUrls?.includes(url)));
    if (peer && !peer.url) peer.url = url;
  }

  const asProvided: ProvidedReading[] = out
    .filter((row) => !isUrlTitle(row.title))
    .map((r) => ({
      title: r.title,
      url: r.url ?? undefined,
      notes: r.notes ?? undefined,
      author: r.author ?? undefined,
      year: r.year ?? undefined,
      extraUrls: r.extraUrls,
      origin: "manual" as const,
    }));
  out = mergeProvidedReadings(asProvided, harvested).map((r) => normalizeSavedReading(r));
  out = out.filter((row) => !isUrlTitle(row.title) && !isAuthorOnlyCaptureTitle(row.title));
  return out.map((r) => normalizeSavedReading(r));
}

export function readingAppearsInDraftProse(title: string, drafts: Record<string, string | null | undefined>): boolean {
  const blob = Object.values(drafts)
    .map((v) => (v ?? "").toLowerCase())
    .join(" ");
  const key = normalizeReadingTitleKey(title);
  if (!key || key.length < 6) return false;
  if (blob.includes(key)) return true;
  const short = key.slice(0, Math.min(24, key.length));
  return short.length >= 8 && blob.includes(short);
}