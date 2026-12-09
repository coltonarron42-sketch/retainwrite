import type { ProvidedReading } from "@/lib/assignment/schema";
import { linkIn } from "@/lib/stage1/confirm-reply";

const YEAR = /\b(1[89]\d{2}|20\d{2})\b/;

function parseOneSourceLine(line: string): ProvidedReading | null {
  const text = line.replace(/\s+/g, " ").trim();
  if (!text || text.length < 4) return null;
  const urls = [...text.matchAll(/https?:\/\/[^\s)]+/gi)].map((m) => m[0]!);
  const url = urls[0] ?? null;
  const withoutUrls = text.replace(/https?:\/\/\S+/gi, " ").replace(/\s+/g, " ").trim();
  const by = withoutUrls.match(/^(.+?)\s+by\s+([A-Za-z][A-Za-z\s.'-]{1,60})(?:\s*[,;]|\s+(1[89]\d{2}|20\d{2})\b|\s*$)/i);
  if (by) {
    const title = by[1]!.trim().replace(/^["“]|["”]$/g, "");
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
      title: titleYear[1]!.trim().replace(/^["“]|["”]$/g, ""),
      author: titleYear[2]!.trim(),
      year: titleYear[3],
      url: url ?? undefined,
      extraUrls: urls.slice(1),
      origin: "manual",
    };
  }
  const authorYearTail = withoutUrls.match(/^(.+?)\s+(1[89]\d{2}|20\d{2})\s*$/);
  if (authorYearTail && !url) {
    const chunk = authorYearTail[1]!.trim();
    const parts = chunk.split(/\s+by\s+/i);
    if (parts.length === 2) {
      return {
        title: parts[0]!.replace(/^["“]|["”]$/g, "").trim(),
        author: parts[1]!.trim(),
        year: authorYearTail[2],
        origin: "manual",
      };
    }
  }
  if (url && withoutUrls.length >= 4) {
    return {
      title: withoutUrls.slice(0, 180),
      url,
      extraUrls: urls.slice(1),
      notes: withoutUrls,
      origin: "manual",
    };
  }
  if (url) return { url, origin: "manual" };
  if (withoutUrls.length >= 6) return { title: withoutUrls.slice(0, 180), origin: "manual" };
  return null;
}

/** Turn a student sources reply into structured readings (title, author, year, links). */
export function readingsFromSourcesMessage(text: string): ProvidedReading[] {
  const lines = text
    .split(/\n+/)
    .map((line) => line.replace(/^\s*\d+[.)]\s*/, "").trim())
    .filter(Boolean);
  const chunks = lines.length > 1 ? lines : text.split(/\s*;\s*/).map((part) => part.trim()).filter(Boolean);
  const out: ProvidedReading[] = [];
  for (const chunk of chunks.length ? chunks : [text]) {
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