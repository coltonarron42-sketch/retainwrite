/**
 * Short reading names for Stage 1 read-back lists (not checklist citation labels).
 * SOP: coaching only, never generate submission text.
 */
import { readingFields, stripLead } from "@/lib/stage1/reading-label";
import { lookupSheetReference } from "@/lib/stage1/sheet-facts";

const APA_YEAR = /\((\d{4})\)\.\s+(.+)$/;

/** Drop ". Journal, volume, pages" (or "? Journal, …") after the article title in APA lines. */
export function stripApaBibliographicTail(titlePart: string): string {
  let t = titlePart.replace(/\s+/g, " ").trim();
  t = t.replace(/[.;]+$/, "");
  t = t.replace(/,\s*\d{1,4}\s*,\s*[\d][\d\s–\-]*(?:\s*[-–]\s*[\d][\d\s–\-]*)?\s*$/, "");
  t = t.replace(/,\s*[\d]{1,3}(?:\s*[-–]\s*[\d]{1,3})?\s*$/, "");

  const qJournal = /^(.+?\?)\s+([A-Z].+)$/.exec(t);
  if (qJournal && journalTailLooksBibliographic(qJournal[2]!)) return qJournal[1]!.trim();

  const dotIdx = t.lastIndexOf(". ");
  if (dotIdx > 0) {
    const head = t.slice(0, dotIdx).trim();
    const tail = t.slice(dotIdx + 2).trim();
    if (head.length >= 8 && journalTailLooksBibliographic(tail)) return head;
  }
  return t.trim();
}

function journalTailLooksBibliographic(tail: string): boolean {
  const j = tail.replace(/[.;]+$/, "").trim();
  if (!j || j.length > 120) return false;
  if (/:\s*the\s+/i.test(j)) return false;
  return true;
}

/** Sheet-style APA reference line: `Author, A. (2001). Title here.` */
export function parseApaReferenceLine(raw: string): { title: string; year: string | null; author: string | null } | null {
  let t = raw.replace(/\s+/g, " ").trim().replace(/^[“"‘']|[”"’']$/g, "");
  t = t.replace(/^the assigned (?:reading|article|chapter):\s*/i, "").trim();
  const m = APA_YEAR.exec(t);
  if (!m) return null;
  const authorPart = t.slice(0, m.index).trim().replace(/\.+$/, "");
  const title = stripApaBibliographicTail(m[2]!.trim());
  if (!title || title.length > 200) return null;
  if (!/^[A-Z][a-z]/.test(authorPart) && !/^[A-Z][a-z]+,\s+[A-Z]/.test(authorPart)) return null;
  const shortAuthor = authorPart
    .split(/,\s*&\s*/)
    .map((chunk) => chunk.replace(/,.*$/, "").trim())
    .filter(Boolean)
    .join(" & ");
  return { title, year: m[1]!, author: shortAuthor || authorPart };
}

export function looksLikeApaReferenceLine(s: string): boolean {
  return Boolean(parseApaReferenceLine(s));
}

type ReadingRow = { title?: string | null; author?: string | null; year?: string | null };

function tidyTitle(title: string): string {
  return title.replace(/\s+/g, " ").trim().replace(/^[“"‘']|[”"’']$/g, "");
}

function enrichFromSheet(title: string, author: string | null | undefined, year: string | null | undefined, sheetText: string) {
  if (author && year) return { author, year };
  const hit = sheetText ? lookupSheetReference(title, sheetText) : null;
  if (!hit) return { author: author ?? null, year: year ?? null };
  return { author: author ?? hit.author, year: year ?? hit.year };
}

/** One line for "A strong answer needs …" — title-first, no raw citation punctuation. */
export function readbackReadingPhrase(text: string, sheetText = ""): string | null {
  const t = stripLead(text.replace(/\s+/g, " ").trim());
  if (!t) return null;
  const apa = parseApaReferenceLine(t);
  if (apa) return formatReadbackReading(apa.title, apa.author, apa.year);
  const f = readingFields(t);
  if (f?.title) {
    const fromSheet = enrichFromSheet(f.title, f.author, null, sheetText);
    return formatReadbackReading(tidyTitle(f.title), fromSheet.author, fromSheet.year);
  }
  if (f?.asWritten && !looksLikeApaReferenceLine(f.asWritten)) {
    const inner = parseApaReferenceLine(f.asWritten);
    if (inner) return formatReadbackReading(inner.title, inner.author, inner.year);
    return tidyTitle(f.asWritten);
  }
  if (looksLikeApaReferenceLine(t)) return null;
  const clean = tidyTitle(t);
  const fromSheet = enrichFromSheet(clean, null, null, sheetText);
  if (fromSheet.author || fromSheet.year) return formatReadbackReading(clean, fromSheet.author, fromSheet.year);
  return clean;
}

export function readbackReadingPhraseFromRow(row: ReadingRow, sheetText = ""): string | null {
  const title = row.title?.replace(/\s+/g, " ").trim();
  if (!title) return null;
  const apa = parseApaReferenceLine(title);
  if (apa) return formatReadbackReading(apa.title, row.author?.trim() || apa.author, row.year?.trim() || apa.year);
  const author = row.author?.trim();
  const year = row.year?.trim();
  const clean = tidyTitle(title);
  const fromSheet = enrichFromSheet(clean, author, year, sheetText);
  if (fromSheet.author || fromSheet.year) return formatReadbackReading(clean, fromSheet.author, fromSheet.year);
  const fromFields = readbackReadingPhrase(title, sheetText);
  return fromFields ?? clean;
}

function formatReadbackReading(title: string, author: string | null | undefined, year: string | null | undefined): string {
  const ttl = tidyTitle(title).replace(/\?$/, "");
  if (author && year) return `${ttl} (${author}, ${year})`;
  if (author) return `${ttl} (${author})`;
  if (year) return `${ttl} (${year})`;
  return ttl;
}

/** Prompt/task lines, not readings (QA n=132 B). */
export function isStrongAnswerTaskPhrase(item: string): boolean {
  const t = item.replace(/\s+/g, " ").trim();
  if (!t || t.length > 160) return false;
  if (/^(?:research|write|describe|discuss|analyze|explain|compare|you (?:are|will|need to))\b/i.test(t)) return true;
  if (/\bbackground of\b/i.test(t)) return true;
  if (/\bprotests and Henry David Thoreau\b/i.test(t)) return false;
  return false;
}