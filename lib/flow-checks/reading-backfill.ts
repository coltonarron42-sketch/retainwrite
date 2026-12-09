// SOP: coaching only, never generate submission text

import type { SavedReading } from "@/lib/flow-checks/formatting";
import { normalizeSavedReading } from "@/lib/flow-checks/reading-details";
import { readingsFromSourcesMessage } from "@/lib/stage1/source-capture";
import { mergeProvidedReadings } from "@/lib/stage1/reading-merge";
import type { ProvidedReading } from "@/lib/assignment/schema";
import type { ConfirmTurn } from "@/lib/stage1/confirm-reply";

function titleKey(title: string): string {
  return title.replace(/\s+/g, " ").trim().toLowerCase();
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
  const out = input.readings.map((r) => normalizeSavedReading(r));
  for (const row of out) {
    const key = titleKey(row.title);
    const match = harvested.find((h) => {
      const ht = titleKey(h.title ?? "");
      return ht && (ht === key || ht.includes(key) || key.includes(ht));
    });
    if (!match) continue;
    if (!row.author && match.author) row.author = match.author;
    if (!row.year && match.year) row.year = match.year;
    if (!row.url && match.url) row.url = match.url;
    if (match.extraUrls?.length) {
      row.extraUrls = [...new Set([...(row.extraUrls ?? []), ...match.extraUrls])];
    }
    if (!row.notes && match.notes) row.notes = match.notes;
  }
  return out.map((r) => normalizeSavedReading(r));
}