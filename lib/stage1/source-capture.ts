import type { ProvidedReading } from "@/lib/assignment/schema";
import { cleanCapturedAuthor } from "@/lib/stage1/author-cleanup";
import { linkIn } from "@/lib/stage1/confirm-reply";

const YEAR = /\b(1[89]\d{2}|20\d{2})\b/;

function stripQuotes(title: string): string {
  return title.replace(/^["“]|["”]$/g, "").trim();
}

/** A blob is worth parsing as source material (not general chat). */
export function messageHasSourceCue(text: string): boolean {
  const t = text.replace(/\s+/g, " ").trim();
  if (!t) return false;
  if (/https?:\/\//i.test(t)) return true;
  if (/["“][^"”]{3,}["”]\s+by\s+/i.test(t)) return true;
  if (/\bby\s+[A-Z][A-Za-z.'-]{1,40}(?:\s+and\s+[A-Z])?/i.test(t)) return true;
  if (/\b(1[89]\d{2}|20\d{2})\b/.test(t) && /\bby\b/i.test(t)) return true;
  if (/^\s*the readings are\b/i.test(t)) return true;
  return false;
}

export function chunkLooksLikeSource(chunk: string): boolean {
  const text = chunk.replace(/\s+/g, " ").trim();
  if (text.length < 6) return false;
  if (/https?:\/\//i.test(text)) return true;
  if (/["“][^"”]{3,}["”]\s+by\s+/i.test(text)) return true;
  if (/.+\sby\s+[A-Za-z].{2,}/i.test(text) && (YEAR.test(text) || /https?:\/\//i.test(text))) return true;
  if (/^\s*the readings are\b/i.test(text)) return true;
  return false;
}

function parseOneSourceLine(line: string): ProvidedReading | null {
  const text = line.replace(/\s+/g, " ").trim();
  if (!text || text.length < 4 || !chunkLooksLikeSource(text)) return null;
  const urls = [...text.matchAll(/https?:\/\/[^\s)]+/gi)].map((m) => m[0]!);
  const url = urls[0] ?? null;
  const withoutUrls = text.replace(/https?:\/\/\S+/gi, " ").replace(/\s+/g, " ").trim();

  const quotedBy = withoutUrls.match(
    /["“]([^"”]{3,})["”]\s+by\s+([^(]+?)(?:\s*\((1[89]\d{2}|20\d{2})\)|\s*,\s*(1[89]\d{2}|20\d{2})|\s*[,.]\s*(1[89]\d{2}|20\d{2})|\s*$)/i,
  );
  if (quotedBy) {
    const year = quotedBy[3] ?? quotedBy[4] ?? quotedBy[5];
    return {
      title: stripQuotes(quotedBy[1]!),
      author: cleanCapturedAuthor(quotedBy[2]!.trim()) ?? undefined,
      year,
      url: url ?? undefined,
      extraUrls: urls.slice(1),
      origin: "manual",
    };
  }

  const titleByAuthor = withoutUrls.match(/^(.+?)\s+by\s+(.+?),\s*(1[89]\d{2}|20\d{2})\b/i);
  if (titleByAuthor) {
    const title = stripQuotes(titleByAuthor[1]!.trim());
    const author = cleanCapturedAuthor(titleByAuthor[2]!.trim()) ?? undefined;
    const year = titleByAuthor[3];
    return {
      title,
      author,
      year: year?.toString(),
      url: url ?? undefined,
      extraUrls: urls.slice(1),
      origin: "manual",
    };
  }

  const looseBy = withoutUrls.match(/^(.+?)\s+by\s+(.+)$/i);
  if (looseBy && YEAR.test(withoutUrls)) {
    return {
      title: stripQuotes(looseBy[1]!.trim()),
      author: looseBy[2]!.replace(/\s*,\s*\d{4}.*$/, "").trim(),
      year: withoutUrls.match(YEAR)?.[0],
      url: url ?? undefined,
      extraUrls: urls.slice(1),
      origin: "manual",
    };
  }
  if (url && withoutUrls.length >= 4) {
    return {
      title: stripQuotes(withoutUrls.slice(0, 180)),
      url,
      extraUrls: urls.slice(1),
      notes: withoutUrls,
      origin: "manual",
    };
  }
  if (url) return { url, origin: "manual" };
  return null;
}

/** Split a line that lists two sources joined with “and”. Never split inside an author pair. */
export function splitSourceChunks(text: string): string[] {
  const normalized = text.replace(/\r\n/g, "\n").trim();
  if (!normalized) return [];

  const lines = normalized
    .split(/\n+/)
    .map((line) => line.replace(/^\s*\d+[.)]\s*/, "").trim())
    .filter(Boolean);
  if (lines.length > 1) return lines;

  const oneLine = normalized.replace(/\s+/g, " ").trim();
  const conversational = oneLine.replace(/^.*?\breadings are\s+/i, "").replace(/[.!?]+$/, "").trim();
  const base = conversational.length >= 8 ? conversational : oneLine;

  const quotedSources = [...base.matchAll(/["“][^"”]+["”]\s+by\s+[^"“”]*(?:\([^)]+\))?[^"“”]*(?=(?:\s+and\s+["“]|$))/gi)].map(
    (m) => m[0]!.trim(),
  );
  if (quotedSources.length > 1) return quotedSources;

  const titleByChunks = [...base.matchAll(/(?:^|\s+and\s+)([^;]+?\sby\s+.+?)(?=\s+and\s+["“]|$)/gi)].map((m) =>
    m[1]!.trim(),
  );
  if (titleByChunks.length > 1 && titleByChunks.every(chunkLooksLikeSource)) return titleByChunks;

  const cautiousAnd = base.split(/\s+and\s+(?=["“])/i).map((p) => p.trim()).filter(Boolean);
  if (cautiousAnd.length > 1 && cautiousAnd.every(chunkLooksLikeSource)) return cautiousAnd;

  const titleByAnd = base
    .split(/\s+and\s+(?=[A-Z][^;]+?\sby\s+)/i)
    .map((p) => p.trim())
    .filter(Boolean);
  if (titleByAnd.length > 1 && titleByAnd.every(chunkLooksLikeSource)) return titleByAnd;

  const semi = base.split(/\s*;\s*/).map((part) => part.trim()).filter(Boolean);
  if (semi.length > 1 && semi.every(chunkLooksLikeSource)) return semi;

  return [base];
}

/** Turn a student sources reply into structured readings (title, author, year, links). */
export function readingsFromSourcesMessage(text: string): ProvidedReading[] {
  if (!messageHasSourceCue(text)) return [];
  const chunks = splitSourceChunks(text);
  const out: ProvidedReading[] = [];
  for (const chunk of chunks) {
    const row = parseOneSourceLine(chunk);
    if (row) out.push(row);
  }
  if (!out.length && linkIn(text)) {
    const u = linkIn(text)!;
    const rest = text.replace(u, "").trim();
    if (chunkLooksLikeSource(rest) || /by\s+[A-Z]/i.test(rest)) {
      out.push(rest.length >= 4 ? { title: rest.slice(0, 160), url: u, origin: "manual" } : { url: u, origin: "manual" });
    }
  }
  return out;
}

/** Source details in a student message (strict gate; not general chat). */
export function readingsMentionedInStudentText(text: string): ProvidedReading[] {
  if (!text?.trim() || text.length < 12) return [];
  if (!messageHasSourceCue(text)) return [];
  return readingsFromSourcesMessage(text);
}