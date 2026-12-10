// SOP: coaching only, never generate submission text

import type { SavedReading } from "@/lib/flow-checks/formatting";
import { apaReferenceLead, lastNameToken, readingAuthorYear } from "@/lib/flow-checks/reading-details";

function escapeRe(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Strip a duplicated APA author lead that was saved inside the title field. */
export function bibliographyWorkTitle(reading: SavedReading): string {
  let title = reading.title.replace(/\s+/g, " ").trim();
  const meta = readingAuthorYear(reading);
  for (let pass = 0; pass < 5; pass++) {
    const before = title;
    title = title
      .replace(
        /^[A-Z][A-Za-z' .,&-]{2,},\s*(?:[A-Z]\.?\s*)+(?:&\s*[A-Z][A-Za-z' .,&-]+,\s*(?:[A-Z]\.?\s*)+)?\s*\(\s*(?:19|20)\d{2}\s*\)\.\s*/u,
        "",
      )
      .trim();
    title = title.replace(/^[A-Z][A-Za-z' .,&-]{2,}\s*\(\s*(?:19|20)\d{2}\s*\)\.\s*/u, "").trim();
    if (meta?.author) {
      const lead = apaReferenceLead(meta.author);
      title = title.replace(new RegExp(`^${escapeRe(lead)}\\s*\\(${meta.year ?? "\\d{4}"}\\)\\.\\s*`, "i"), "").trim();
      title = title.replace(new RegExp(`^${escapeRe(meta.author)}\\s*\\(${meta.year ?? "\\d{4}"}\\)\\.\\s*`, "i"), "").trim();
    }
    if (title === before) break;
  }
  return title.replace(/\.+$/g, "");
}

/** Journal/volume/pages when the student saved a full APA tail in notes (literal only). */
export function apaPublicationFromReadingNotes(reading: SavedReading): string | null {
  const notes = reading.notes?.replace(/\s+/g, " ").trim();
  if (!notes || notes.length < 16) return null;
  const tail =
    notes.match(
      /\?\s+([A-Z][^,]+(?:\s+[A-Z][^,]+)*),\s*(\d+)\s*,\s*([\d–—-]+)\s*\.(?:\s+https?:\/\/\S+)?\s*$/i,
    ) ??
    notes.match(
      /\.\s+([A-Z][^,]+(?:\s+[A-Z][^,]+)*),\s*(\d+)\s*,\s*([\d–—-]+)\s*\.(?:\s+https?:\/\/\S+)?\s*$/i,
    );
  if (!tail) return null;
  const journal = tail[1]!.trim();
  if (journal.length < 6 || journal.length > 80 || /[?()]/.test(journal)) return null;
  return `${journal}, ${tail[2]}, ${tail[3]!.replace(/[–—]/g, "-")}.`;
}

function exportHttpUrl(reading: SavedReading): string | null {
  const candidates = [reading.url, ...(reading.extraUrls ?? [])].filter((u): u is string => Boolean(u?.trim()));
  for (const raw of candidates) {
    const u = raw.trim();
    if (/^https?:\/\//i.test(u)) return u;
  }
  return null;
}

/** Journal, volume, and pages from the assignment reference list when they appear literally. */
export function apaPublicationFromAssignment(assignmentText: string | null | undefined, reading: SavedReading): string | null {
  if (!assignmentText?.trim()) return null;
  const meta = readingAuthorYear(reading);
  if (!meta?.author || !meta.year) return null;
  const last = lastNameToken(meta.author).toLowerCase();
  if (last.length < 3) return null;
  const work = bibliographyWorkTitle(reading).toLowerCase();
  const workWords = work.split(/\s+/).filter((w) => w.length >= 5);
  for (const line of assignmentText.split(/\n/).map((l) => l.trim()).filter((l) => l.length > 24)) {
    const lower = line.toLowerCase();
    if (!lower.includes(last) || !line.includes(meta.year)) continue;
    if (workWords.length >= 2 && workWords.filter((w) => lower.includes(w)).length < 2) continue;
    const tail = line.match(/,\s*(\d+)\s*,\s*([\d–-]+)\s*\.?\s*(?:https?:\/\/\S+)?\s*$/);
    if (!tail) continue;
    const vol = tail[1]!;
    const pages = tail[2]!.replace(/–/g, "-");
    const yearMark = `(${meta.year}).`;
    const yearIdx = line.indexOf(yearMark);
    if (yearIdx < 0) continue;
    const afterYear = line.slice(yearIdx + yearMark.length).trim();
    const volIdx = afterYear.lastIndexOf(`, ${vol},`);
    if (volIdx < 0) continue;
    const beforeVol = afterYear.slice(0, volIdx).trim();
    const splitAt = Math.max(beforeVol.lastIndexOf(". "), beforeVol.lastIndexOf("? "));
    const journal = (splitAt >= 0 ? beforeVol.slice(splitAt + 2) : beforeVol).trim();
    if (
      journal.length < 6 ||
      journal.length > 80 ||
      /[?()]/.test(journal) ||
      /^\d+$/.test(journal) ||
      /^[A-Z]\.\s*\(\s*(?:19|20)\d{2}/.test(journal)
    ) {
      continue;
    }
    return `${journal}, ${vol}, ${pages}.`;
  }
  return null;
}

export function bibliographyExportParts(
  reading: SavedReading,
  assignmentText: string | null | undefined,
): { workTitle: string; publication: string | null; url: string | null } {
  return {
    workTitle: bibliographyWorkTitle(reading),
    publication:
      apaPublicationFromAssignment(assignmentText, reading) ?? apaPublicationFromReadingNotes(reading),
    url: exportHttpUrl(reading),
  };
}

/** Organization authors: drop a leading “the” when the saved author is an organization name. */
export function bibliographyAuthorDisplay(author: string): string {
  const trimmed = author.trim();
  if (
    /^the\s+/i.test(trimmed) &&
    /\b(of|for|and|department|university|congress|institute|center|centre|library)\b/i.test(trimmed)
  ) {
    return trimmed.replace(/^the\s+/i, "");
  }
  return trimmed;
}