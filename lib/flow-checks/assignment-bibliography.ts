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
  return title.replace(/[?.]+$/g, "");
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
  const titleKey = bibliographyWorkTitle(reading).toLowerCase().slice(0, 24);
  for (const line of assignmentText.split(/\n/).map((l) => l.trim()).filter((l) => l.length > 24)) {
    const lower = line.toLowerCase();
    if (!lower.includes(last) || !line.includes(meta.year)) continue;
    if (titleKey.length >= 8 && !lower.includes(titleKey.slice(0, 12))) continue;
    const m = line.match(/,\s*([A-Za-z][^,]{2,}),\s*(\d+)\s*,\s*([\d–-]+)/);
    if (m) {
      const journal = m[1]!.trim();
      const vol = m[2]!;
      const pages = m[3]!.replace(/–/g, "-");
      return `${journal}, ${vol}, ${pages}.`;
    }
  }
  return null;
}

export function bibliographyExportParts(
  reading: SavedReading,
  assignmentText: string | null | undefined,
): { workTitle: string; publication: string | null; url: string | null } {
  return {
    workTitle: bibliographyWorkTitle(reading),
    publication: apaPublicationFromAssignment(assignmentText, reading),
    url: exportHttpUrl(reading),
  };
}

/** Organization authors: drop a leading “the” and use conventional capitalization. */
export function bibliographyAuthorDisplay(author: string): string {
  const trimmed = author.trim();
  if (/^the\s+library of congress$/i.test(trimmed)) return "Library of Congress";
  if (/^library of congress$/i.test(trimmed)) return "Library of Congress";
  return trimmed;
}