import type { ProvidedReading } from "@/lib/assignment/schema";
import { linkIn } from "@/lib/stage1/confirm-reply";

const YEAR = /\b(1[89]\d{2}|20\d{2})\b/;

function stripQuotes(title: string): string {
  return title.replace(/^["“]|["”]$/g, "").trim();
}

function parseOneSourceLine(line: string): ProvidedReading | null {
  const text = line.replace(/\s+/g, " ").trim();
  if (!text || text.length < 4) return null;
  const urls = [...text.matchAll(/https?:\/\/[^\s)]+/gi)].map((m) => m[0]!);
  const url = urls[0] ?? null;
  const withoutUrls = text.replace(/https?:\/\/\S+/gi, " ").replace(/\s+/g, " ").trim();

  const quotedBy = withoutUrls.match(
    /["“]([^"”]{3,})["”]\s+by\s+([^(]+?)(?:\s*\((1[89]\d{2}|20\d{2})\)|\s*,\s*(1[89]\d{2}|20\d{2})|\s*$)/i,
  );
  if (quotedBy) {
    return {
      title: stripQuotes(quotedBy[1]!),
      author: quotedBy[2]!.trim().replace(/[,;]+$/, ""),
      year: quotedBy[3] ?? quotedBy[4],
      url: url ?? undefined,
      extraUrls: urls.slice(1),
      origin: "manual",
    };
  }

  const by = withoutUrls.match(/^(.+?)\s+by\s+([A-Za-z][A-Za-z\s.'-]{1,60})(?:\s*[,;]|\s+(1[89]\d{2}|20\d{2})\b|\s*$)/i);
  if (by) {
    const title = stripQuotes(by[1]!.trim());
    const author = by[2]!.trim();
    const year = by[3] ?? withoutUrls.match(YEAR)?.[0] ?? undefined;
    const notes = withoutUrls.replace(title, "").replace(author, "").trim() || undefined;
    return {
      title,
      author,
      year: year?.toString(),
      url: url ?? undefined,
      extraUrls: urls.slice(1),
      notes,
      origin: "manual",
    };
  }
  const titleYear = withoutUrls.match(/^(.+?)\s+by\s+(.+?)\s+(1[89]\d{2}|20\d{2})\b/i);
  if (titleYear) {
    return {
      title: stripQuotes(titleYear[1]!.trim()),
      author: titleYear[2]!.trim(),
      year: titleYear[3],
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
  if (withoutUrls.length >= 6 && !/^the readings are/i.test(withoutUrls)) {
    return { title: stripQuotes(withoutUrls.slice(0, 180)), origin: "manual" };
  }
  return null;
}

/** Split a line that lists two sources joined with “and”. */
export function splitSourceChunks(text: string): string[] {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (!normalized) return [];
  const conversational = normalized.replace(/^.*?\breadings are\s+/i, "").replace(/[.!?]+$/, "").trim();
  const base = conversational.length >= 8 ? conversational : normalized;
  const byQuoted = [...base.matchAll(/["“][^"”]+["”]\s+by\s+[^"“”;]+?(?=(?:\s+and\s+["“])|$)/gi)].map((m) =>
    m[0]!.trim(),
  );
  if (byQuoted.length > 1) return byQuoted;
  const byTitle = [...base.matchAll(/(?:^|\s+and\s+)([^;]+?\s+by\s+[A-Za-z].+?)(?=\s+and\s+[A-Z"“]|$)/gi)].map(
    (m) => m[1]!.trim(),
  );
  if (byTitle.length > 1) return byTitle;
  const andSplit = base.split(/\s+and\s+(?=["“]?[A-Z]|\bhttps?:\/\/)/i).map((p) => p.trim()).filter(Boolean);
  if (andSplit.length > 1) return andSplit;
  const lines = base
    .split(/\n+/)
    .map((line) => line.replace(/^\s*\d+[.)]\s*/, "").trim())
    .filter(Boolean);
  if (lines.length > 1) return lines;
  const semi = base.split(/\s*;\s*/).map((part) => part.trim()).filter(Boolean);
  if (semi.length > 1) return semi;
  return [base];
}

/** Turn a student sources reply into structured readings (title, author, year, links). */
export function readingsFromSourcesMessage(text: string): ProvidedReading[] {
  const chunks = splitSourceChunks(text);
  const out: ProvidedReading[] = [];
  for (const chunk of chunks) {
    const row = parseOneSourceLine(chunk);
    if (row) out.push(row);
  }
  if (!out.length && linkIn(text)) {
    const u = linkIn(text)!;
    const rest = text.replace(u, "").trim();
    out.push(rest.length >= 4 ? { title: rest.slice(0, 160), url: u, origin: "manual" } : { url: u, origin: "manual" });
  }
  return out;
}

/** Any Stage 1 student message may contain source details. */
export function readingsMentionedInStudentText(text: string): ProvidedReading[] {
  if (!text?.trim() || text.length < 12) return [];
  return readingsFromSourcesMessage(text);
}