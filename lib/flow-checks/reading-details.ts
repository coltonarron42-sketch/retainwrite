// SOP: coaching only, never generate submission text

import type { ProvidedReading } from "@/lib/assignment/schema";
import type { SavedReading } from "@/lib/flow-checks/formatting";
import { literalAuthorFromSaved, type LiteralAuthor } from "@/lib/flow-checks/formatting";

const YEAR = /\b(1[89]\d{2}|20\d{2})\b/;

export function readingAuthorYear(reading: SavedReading): LiteralAuthor | null {
  if (reading.author?.trim()) {
    const year =
      reading.year?.trim() ||
      `${reading.title} ${reading.notes ?? ""}`.match(YEAR)?.[0] ||
      null;
    return { author: reading.author.trim(), year };
  }
  return literalAuthorFromSaved(reading);
}

export function normalizeSavedReading(row: ProvidedReading | SavedReading): SavedReading {
  const title = (row.title ?? "").replace(/\s+/g, " ").trim();
  const url = (row.url ?? "").trim() || null;
  const notes = (row.notes ?? "").replace(/\s+/g, " ").trim() || null;
  const author = "author" in row && typeof row.author === "string" ? row.author.trim() : "";
  const year = "year" in row && typeof row.year === "string" ? row.year.trim() : "";
  const extraUrls =
    "extraUrls" in row && Array.isArray(row.extraUrls)
      ? row.extraUrls.map((u) => u.trim()).filter(Boolean)
      : [];
  const blob = `${title} ${notes ?? ""}`;
  const parsed = literalAuthorFromSaved({ title, url, notes });
  return {
    title: title || (url ? url : "Untitled source"),
    url,
    notes,
    author: author || parsed?.author || null,
    year: year || parsed?.year || null,
    extraUrls,
  };
}

export function authorSortKey(reading: SavedReading): string {
  const meta = readingAuthorYear(reading);
  if (meta?.author) {
    const last = meta.author.trim().split(/\s+/).pop() ?? meta.author;
    return last.toLowerCase().replace(/[^a-z]/g, "");
  }
  return reading.title.toLowerCase().replace(/[^a-z0-9]+/g, " ");
}

const SURNAME_PARTICLES = new Set(["la", "de", "van", "von", "der", "le", "du", "del"]);

export function lastNameToken(author: string): string {
  const cleaned = author.replace(/\s+Jr\.?$/i, "").trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    const last = parts[parts.length - 1]!;
    const prev = parts[parts.length - 2]!.toLowerCase().replace(/\./g, "");
    if (SURNAME_PARTICLES.has(prev)) {
      return `${parts[parts.length - 2]!.replace(/\./g, "")} ${last}`.replace(/[^A-Za-z'\s-]/g, "").trim();
    }
  }
  return (parts[parts.length - 1] ?? cleaned).replace(/[^A-Za-z'-]/g, "");
}

export function apaAuthorLabel(author: string): string {
  const andSplit = author.split(/\s+&\s+|\s+and\s+/i).map((part) => part.trim()).filter(Boolean);
  if (andSplit.length >= 2) {
    return `${lastNameToken(andSplit[0]!)} & ${lastNameToken(andSplit[1]!)}`;
  }
  return lastNameToken(author);
}

export function mlaAuthorLabel(author: string): string {
  const andSplit = author.split(/\s+&\s+|\s+and\s+/i).map((part) => part.trim()).filter(Boolean);
  if (andSplit.length >= 2) {
    return `${lastNameToken(andSplit[0]!)} and ${lastNameToken(andSplit[1]!)}`;
  }
  return lastNameToken(author);
}

/** MLA Works Cited author line: inverted name, single period after Jr. */
export function apaReferenceLead(author: string): string {
  if (/\s+and\s+|\s+&\s+/i.test(author)) return apaAuthorLabel(author);
  const parts = author.replace(/\s+Jr\.?$/i, "").trim().split(/\s+/).filter(Boolean);
  if (parts.length < 2) return author;
  const last = lastNameToken(author);
  const first = parts[0]!.replace(/\./g, "");
  return `${last}, ${first[0]?.toUpperCase() ?? ""}.`;
}

export function mlaWorksCitedAuthor(author: string): string {
  const hasJr = /\s+Jr\.?$/i.test(author);
  const core = author.replace(/\s+Jr\.?$/i, "").trim();
  const parts = core.split(/\s+/).filter(Boolean);
  if (!parts.length) return author.replace(/\.\./g, ".");
  const last = parts[parts.length - 1]!;
  const first = parts.slice(0, -1).join(" ");
  const inverted = first ? `${last}, ${first}` : last;
  return hasJr ? `${inverted}, Jr.` : inverted;
}