/**
 * Recover assignment facts from pasted sheet text when stored fields are thin or low-confidence.
 * SOP: coaching only, never generate submission text.
 */
import type { LengthValue } from "@/lib/assignment/schema";
import { parseApaReferenceLine } from "@/lib/stage1/readback-reading-label";

/** Extend stored course with a parenthetical or subtitle that appears literally on the sheet. */
export function courseFromSheet(stored: string | null | undefined, sheetText: string): string | null {
  const course = stored?.replace(/\s+/g, " ").trim();
  if (!course || !sheetText.trim()) return null;
  const esc = course.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const lines = sheetText.replace(/\r\n/g, "\n").split("\n");
  for (const line of lines) {
    const trimmed = line.trim();
    const paren = new RegExp(`^${esc}\\s*(\\([^)]+\\))`, "i").exec(trimmed);
    if (paren) return `${course} ${paren[1]}`.replace(/\s+/g, " ").trim();
    const colon = new RegExp(`^${esc}\\s*:\\s*(.+)$`, "i").exec(trimmed);
    if (colon && course.length <= 28) {
      let rest = colon[1]!.trim();
      rest = rest.replace(/\s*[-–]\s*Essay\b.*$/i, "").trim().replace(/[.,]+$/, "");
      if (rest.length >= 3 && rest.length <= 100) return `${course}: ${rest}`;
    }
  }
  const blob = sheetText.replace(/\s+/g, " ");
  const inlineParen = new RegExp(`${esc}\\s*(\\([^)]+\\))`).exec(blob);
  if (inlineParen) return `${course} ${inlineParen[1]}`.replace(/\s+/g, " ").trim();
  return null;
}

const COUNT_WORD: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
};

/** Minimum source count when the sheet says e.g. "At least two sources". */
export function requiredSourcesFromSheet(sheetText: string): { countMin: number } | null {
  const m = sheetText.match(/\bat least\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+sources?\b/i);
  if (!m) return null;
  const n = COUNT_WORD[m[1]!.toLowerCase()] ?? Number(m[1]);
  if (!n || n < 1) return null;
  return { countMin: n };
}

/** Count sentence plus paraphrase/quotation rules — not a named source or types field to keep. */
export function isSourceRequirementBlurb(text: string): boolean {
  const t = text.replace(/\s+/g, " ").trim();
  if (!t) return false;
  if (/^at least\s+one\s+(?:paraphrase|summary|direct quotation)/i.test(t)) return true;
  if (
    /^at least\s+(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+sources?\b/i.test(t) &&
    /\b(?:must include|you must include)\b/i.test(t) &&
    /\b(?:paraphrase|summary|direct quotation|quotation)\b/i.test(t)
  ) {
    return true;
  }
  if (/\b(?:paraphrase|summary|direct quotation|quotation)\b/i.test(t) && /\b(?:speech|writing|analyzing)\b/i.test(t)) {
    return true;
  }
  return false;
}

/** Drop sheet-level source blurbs when count comes from the sheet. */
export function sanitizeStoredSourceFields(
  types: string,
  notes: string,
  sheetText: string,
): { types: string; notes: string } {
  const clean = (s: string) => (isSourceRequirementBlurb(s) ? "" : s.replace(/\s+/g, " ").trim());
  let outTypes = clean(types);
  let outNotes = clean(notes);
  if (requiredSourcesFromSheet(sheetText)) {
    if (isSourceRequirementBlurb(outTypes)) outTypes = "";
    if (isSourceRequirementBlurb(outNotes)) outNotes = "";
  }
  return { types: outTypes, notes: outNotes };
}

/** Page or word length stated on the sheet (e.g. "Page length: 4-6 pages"). */
export function lengthFromAssignmentSheet(sheetText: string): LengthValue | null {
  const t = sheetText.replace(/\r\n/g, "\n");
  const pages =
    t.match(/(?:page\s*length|length)\s*:\s*(\d{1,3})\s*[-–]\s*(\d{1,3})\s*pages?/i) ??
    t.match(/\b(\d{1,3})\s*[-–]\s*(\d{1,3})\s*pages?\b/i);
  if (pages) {
    const a = Number(pages[1]);
    const b = Number(pages[2]);
    return { pagesMin: a, pagesMax: b, raw: `${a}-${b} pages` };
  }
  const words = t.match(/(?:page\s*length|length)\s*:\s*([\d,]+)\s*[-–]\s*([\d,]+)\s*words?/i);
  if (words) {
    const a = Number(words[1]!.replace(/,/g, ""));
    const b = Number(words[2]!.replace(/,/g, ""));
    return { wordsMin: a, wordsMax: b, raw: `${a}-${b} words` };
  }
  return null;
}

export type SheetApaRef = { title: string; year: string; author: string; raw: string };

export function apaReferencesFromSheet(sheetText: string): SheetApaRef[] {
  const out: SheetApaRef[] = [];
  const seen = new Set<string>();
  for (const line of sheetText.replace(/\r\n/g, "\n").split("\n")) {
    const raw = line.trim();
    if (!raw) continue;
    const apa = parseApaReferenceLine(raw);
    if (!apa?.year || !apa.author) continue;
    const key = titleKey(apa.title);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ title: apa.title, year: apa.year, author: apa.author, raw });
  }
  return out;
}

export function readingApaLinesFromSheet(sheetText: string): string[] {
  const text = sheetText.replace(/\r\n/g, "\n");
  const head = /readings?\s+for\s+this\s+topic\s*:?\s*\n/i.exec(text);
  const start = head ? head.index! + head[0].length : 0;
  const lines = text.slice(start).split("\n");
  const out: string[] = [];
  for (const line of lines) {
    const raw = line.trim();
    if (!raw) {
      if (out.length) break;
      continue;
    }
    if (out.length && /^(?:format|source requirement|page length|essay assignment)/i.test(raw)) break;
    if (parseApaReferenceLine(raw)) out.push(raw);
    else if (out.length) break;
  }
  return out;
}

export function lookupSheetReference(title: string, sheetText: string): SheetApaRef | null {
  const key = titleKey(title.replace(/\?$/, ""));
  for (const row of apaReferencesFromSheet(sheetText)) {
    if (titleKey(row.title) === key) return row;
    if (titleKey(row.title).includes(key) || key.includes(titleKey(row.title))) return row;
  }
  return null;
}

function titleKey(title: string): string {
  return title.replace(/\s+/g, " ").trim().replace(/[?!.;:]+$/g, "").toLowerCase();
}

/** Citation pages named on the sheet when stored structural reqs are empty. */
export function citationPagesFromSheet(sheetText: string): string[] {
  const t = sheetText.replace(/\r\n/g, "\n");
  const out: string[] = [];
  if (/\bWorks Cited page\b/i.test(t)) out.push("a Works Cited page");
  else if (/\bworks cited\b/i.test(t)) out.push("a Works Cited page");
  if (/\bReferences page\b/i.test(t)) out.push("a References page");
  else if (/\breference list\b/i.test(t) && !out.length) out.push("a References page");
  return out;
}