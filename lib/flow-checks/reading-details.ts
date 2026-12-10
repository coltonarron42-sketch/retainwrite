// SOP: coaching only, never generate submission text

import type { ProvidedReading } from "@/lib/assignment/schema";
import type { SavedReading } from "@/lib/flow-checks/formatting";
import { literalAuthorFromSaved, type LiteralAuthor } from "@/lib/flow-checks/formatting";
import { cleanCapturedAuthor } from "@/lib/stage1/author-cleanup";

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

function httpUrlOnly(raw: string | null | undefined): string | null {
  const u = (raw ?? "").trim();
  return /^https?:\/\//i.test(u) ? u : null;
}

export function normalizeSavedReading(row: ProvidedReading | SavedReading): SavedReading {
  const title = (row.title ?? "").replace(/\s+/g, " ").trim();
  const url = httpUrlOnly(row.url);
  const notes = (row.notes ?? "").replace(/\s+/g, " ").trim() || null;
  const author =
    cleanCapturedAuthor("author" in row && typeof row.author === "string" ? row.author.trim() : "") ?? "";
  const year = "year" in row && typeof row.year === "string" ? row.year.trim() : "";
  const extraUrls =
    "extraUrls" in row && Array.isArray(row.extraUrls)
      ? row.extraUrls.map((u) => u.trim()).filter(Boolean)
      : [];
  const blob = `${title} ${notes ?? ""}`;
  const parsed = literalAuthorFromSaved({ title, url, notes });
  const origin = "origin" in row ? row.origin ?? null : null;
  return {
    title: title || (url ? url : "Untitled source"),
    url,
    notes,
    author: author || parsed?.author || null,
    year: year || parsed?.year || null,
    extraUrls,
    origin,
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

function tokenLooksLikeInitial(token: string): boolean {
  const bare = token.replace(/\./g, "").trim();
  return bare.length > 0 && bare.length <= 2 && /^[A-Za-z]+$/.test(bare);
}

/** Family name vs given names for APA/MLA export (handles "Cadesky, E." and "Cadesky E." captures). */
export function parseAuthorNameParts(author: string): { family: string; given: string } {
  const core = author.replace(/\s+Jr\.?$/i, "").trim();
  if (!core) return { family: "", given: "" };
  const commaIdx = core.indexOf(",");
  if (commaIdx > 0) {
    const family = core.slice(0, commaIdx).trim();
    const given = core.slice(commaIdx + 1).trim();
    if (family && !tokenLooksLikeInitial(family)) {
      return { family: family.replace(/[^A-Za-z'\s-]/g, "").trim(), given };
    }
  }
  const parts = core.split(/\s+/).filter(Boolean);
  if (parts.length >= 2 && tokenLooksLikeInitial(parts[parts.length - 1]!)) {
    return {
      family: parts
        .slice(0, -1)
        .join(" ")
        .replace(/[^A-Za-z'\s-]/g, "")
        .trim(),
      given: parts[parts.length - 1]!,
    };
  }
  const family = lastNameTokenFromWords(parts, core);
  const idx = family ? core.lastIndexOf(family) : -1;
  const given = idx > 0 ? core.slice(0, idx).trim().replace(/[,\s]+$/, "") : "";
  return { family, given };
}

function lastNameTokenFromWords(parts: string[], cleaned: string): string {
  if (parts.length >= 2) {
    const last = parts[parts.length - 1]!;
    const prev = parts[parts.length - 2]!.toLowerCase().replace(/\./g, "");
    if (SURNAME_PARTICLES.has(prev)) {
      return `${parts[parts.length - 2]!.replace(/\./g, "")} ${last}`.replace(/[^A-Za-z'\s-]/g, "").trim();
    }
  }
  return (parts[parts.length - 1] ?? cleaned).replace(/[^A-Za-z'-]/g, "");
}

export function lastNameToken(author: string): string {
  const { family } = parseAuthorNameParts(author);
  if (family) return family;
  const cleaned = author.replace(/\s+Jr\.?$/i, "").trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  return lastNameTokenFromWords(parts, cleaned);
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
function givenNamesToInitials(given: string): string {
  return given
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => `${part.replace(/\./g, "")[0]?.toUpperCase() ?? ""}.`)
    .join(" ")
    .trim();
}

function apaSingleReferenceLead(author: string): string {
  const { family, given } = parseAuthorNameParts(author);
  if (!family) return author.trim();
  if (!given) return family;
  const initials = givenNamesToInitials(given);
  return initials ? `${family}, ${initials}` : `${family}, ${given}`;
}

export function apaReferenceLead(author: string): string {
  const pieces = author.split(/\s+and\s+|\s+&\s+/i).map((p) => p.trim()).filter(Boolean);
  if (pieces.length >= 2) {
    return pieces.map((p) => apaSingleReferenceLead(p)).join(", & ");
  }
  return apaSingleReferenceLead(author);
}

export function mlaWorksCitedAuthor(author: string): string {
  const display = author.replace(/^the\s+/i, "").trim();
  if (/\b(of|for)\s+the\s+/i.test(display) || (/\s/.test(display) && /\b(department|university|congress|institute|center|centre)\b/i.test(display))) {
    return display;
  }
  const hasJr = /\s+Jr\.?$/i.test(author);
  const core = author.replace(/\s+Jr\.?$/i, "").trim();
  const parts = core.split(/\s+/).filter(Boolean);
  if (!parts.length) return author.replace(/\.\./g, ".");
  const last = parts[parts.length - 1]!;
  const first = parts.slice(0, -1).join(" ");
  const inverted = first ? `${last}, ${first}` : last;
  return hasJr ? `${inverted}, Jr.` : inverted;
}

export function normalizeReadingTitleKey(title: string): string {
  return title.replace(/\s+/g, " ").trim().replace(/[.?:]+$/g, "").toLowerCase();
}