import type { Field, ProvidedReading } from "@/lib/assignment/schema";
import { cleanCapturedAuthor, cleanCapturedTitle } from "@/lib/stage1/author-cleanup";
import { isRejectedIntakeSourceLabel } from "@/lib/intake/source-check-label";

export function confirmRequirementField<T>(
  field: Field<T>,
  patch?: Partial<Field<T>>,
): Field<T> {
  const nextSource =
    patch?.value !== undefined && patch.value !== field.value
      ? "student_edited"
      : field.source === "missing"
        ? "student_entered"
        : field.source;
  return { ...field, ...patch, confirmed: true, source: nextSource };
}

export function clearRequirementField<T>(_field: Field<T>): Field<T> {
  return { value: null, confidence: 0, source: "student_entered", confirmed: true };
}

export type ConfirmTurn =
  | { text: string; role: "student" }
  | {
      role: "pau";
      paras: string[];
      apply?: { updates?: Record<string, unknown>; note?: string };
      skip?: string;
      material?: boolean;
    };

export const INTAKE_CHAT_KEY = "intake:confirm-chat";

const HTTP_LINK_RE = /https?:\/\/[^\s<>"']+\.[^\s<>"']+/i;

export function extractFirstUrl(text: string): string | null {
  const hit = text.match(HTTP_LINK_RE);
  return hit ? hit[0].replace(/[).,;!?]+$/, "") : null;
}

export function readConfirmTurns(raw: string | null | undefined): ConfirmTurn[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const turns: ConfirmTurn[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const rec = item as Record<string, unknown>;
      if (rec.role === "student" && typeof rec.text === "string") {
        turns.push(item as ConfirmTurn);
      } else if (rec.role === "pau" && Array.isArray(rec.paras)) {
        turns.push(item as ConfirmTurn);
      }
    }
    return turns;
  } catch {
    return [];
  }
}

export function capConfirmTurns(turns: ConfirmTurn[]): ConfirmTurn[] {
  return turns.slice(-30).map((entry) => {
    if (entry.role === "student") {
      return { ...entry, text: entry.text.slice(0, 2000) };
    }
    return { ...entry, paras: entry.paras.slice(0, 12).map((p) => p.slice(0, 2000)) };
  });
}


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
  if (/^\s*my sources?\b/i.test(t)) return true;
  if (/[A-Z][A-Za-z'-]+,\s*[A-Z]\.?\s*\(\s*(1[89]\d{2}|20\d{2})\s*\)/.test(t)) return true;
  return false;
}

export function chunkLooksLikeSource(chunk: string): boolean {
  const text = chunk.replace(/\s+/g, " ").trim();
  if (text.length < 6) return false;
  if (/https?:\/\//i.test(text)) return true;
  if (/["“][^"”]{3,}["”]\s+by\s+/i.test(text)) return true;
  if (/.+\sby\s+[A-Za-z].{2,}/i.test(text) && (YEAR.test(text) || /https?:\/\//i.test(text))) return true;
  if (/^\s*the readings are\b/i.test(text)) return true;
  if (/^\s*my sources?\b/i.test(text)) return true;
  if (/[A-Z][A-Za-z'-]+,\s*[A-Z]\.?\s*\(\s*(1[89]\d{2}|20\d{2})\s*\)/.test(text)) return true;
  return false;
}

function apaAuthorsFromLead(lead: string): string | null {
  const trimmed = lead.trim().replace(/\s+&\s+/g, " and ");
  const parts = trimmed.split(/\s+and\s+/).map((p) => p.trim()).filter(Boolean);
  if (!parts.length) return null;
  const formatOne = (chunk: string) => {
    const m = chunk.match(/^([A-Za-z][A-Za-z' -]+),\s*((?:[A-Z]\.?\s*)+)$/);
    if (!m) return chunk.trim();
    return `${m[1]!.trim()} ${m[2]!.replace(/\s+/g, " ").trim()}`.trim();
  };
  if (parts.length === 1) return formatOne(parts[0]!);
  return `${formatOne(parts[0]!)} and ${formatOne(parts[1]!)}`;
}

function parseApaBibliographyLine(withoutUrls: string): ProvidedReading | null {
  const trimmed = withoutUrls.replace(/^(?:sources?|my sources?(?:\s+are)?|our sources?(?:\s+are)?)\s*:?\s*/i, "").trim();
  if (/\sby\s/i.test(trimmed)) return null;
  const parenForm = trimmed.match(
    /^(.+?)\s*\((1[89]\d{2}|20\d{2})\)(?:\.\s*(.+)|\s*$)/i,
  );
  if (!parenForm) return null;
  const authorLead = parenForm[1]!.trim();
  const year = parenForm[2]!;
  const rest = (parenForm[3] ?? "").trim();
  const author = apaAuthorsFromLead(authorLead);
  if (!author) return null;
  let title = rest;
  if (title) {
    const journalSplit = rest.match(/^(.+?)[.](?:\s+[A-Z][^,]+,\s*\d)/);
    if (journalSplit) title = journalSplit[1]!.trim();
    else title = rest.split(/[.!?]\s+/)[0]?.trim() ?? rest;
    title = title.replace(/\?+$/, "").trim();
  }
  if (!title) title = authorLead.split(/\s+and\s+/i)[0]!.trim();
  return {
    title: cleanCapturedTitle(stripQuotes(title)) ?? stripQuotes(title),
    author: cleanCapturedAuthor(author) ?? author,
    year,
    origin: "manual",
  };
}

function parseOneSourceLine(line: string): ProvidedReading | null {
  const text = line.replace(/\s+/g, " ").trim();
  if (!text || text.length < 4) return null;
  const urls = [...text.matchAll(/https?:\/\/[^\s)]+/gi)].map((m) => m[0]!);
  const url = urls[0] ?? null;
  const withoutUrls = text.replace(/https?:\/\/\S+/gi, " ").replace(/\s+/g, " ").trim();

  const stripped = withoutUrls.replace(/^(?:sources?|my sources?(?:\s+are)?|our sources?(?:\s+are)?|the readings are)\s*:?\s*/i, "").trim();

  const quotedBy = stripped.match(
    /["“]([^"”]{3,})["”]\s+by\s+([^(]+?)(?:\s*\((1[89]\d{2}|20\d{2})\)|\s*,\s*(1[89]\d{2}|20\d{2})|\s*[,.]\s*(1[89]\d{2}|20\d{2})|\s*$)/i,
  );
  if (quotedBy) {
    const year = quotedBy[3] ?? quotedBy[4] ?? quotedBy[5];
    return {
      title: cleanCapturedTitle(stripQuotes(quotedBy[1]!)) ?? stripQuotes(quotedBy[1]!),
      author: cleanCapturedAuthor(quotedBy[2]!.trim()) ?? undefined,
      year,
      url: url ?? undefined,
      extraUrls: urls.slice(1),
      origin: "manual",
    };
  }

  const titleByAuthorParen = stripped.match(/^(.+?)\s+by\s+(.+?)\s*\((1[89]\d{2}|20\d{2})\)/i);
  if (titleByAuthorParen) {
    const title = stripQuotes(titleByAuthorParen[1]!.trim());
    const author = cleanCapturedAuthor(titleByAuthorParen[2]!.trim()) ?? undefined;
    const year = titleByAuthorParen[3];
    return {
      title: cleanCapturedTitle(title) ?? title,
      author,
      year: year?.toString(),
      url: url ?? undefined,
      extraUrls: urls.slice(1),
      origin: "manual",
    };
  }

  const apa = parseApaBibliographyLine(withoutUrls);
  if (apa) {
    return { ...apa, url: url ?? undefined, extraUrls: urls.slice(1), origin: "manual" };
  }

  if (!chunkLooksLikeSource(text)) return null;

  const titleByAuthor = stripped.match(/^(.+?)\s+by\s+(.+?),\s*(1[89]\d{2}|20\d{2})\b/i);
  if (titleByAuthor) {
    const title = stripQuotes(titleByAuthor[1]!.trim());
    const author = cleanCapturedAuthor(titleByAuthor[2]!.trim()) ?? undefined;
    const year = titleByAuthor[3];
    return {
      title: cleanCapturedTitle(title) ?? title,
      author,
      year: year?.toString(),
      url: url ?? undefined,
      extraUrls: urls.slice(1),
      origin: "manual",
    };
  }

  const looseBy = stripped.match(/^(.+?)\s+by\s+(.+)$/i);
  if (looseBy && YEAR.test(stripped)) {
    return {
      title: stripQuotes(looseBy[1]!.trim()),
      author: looseBy[2]!.replace(/\s*,\s*\d{4}.*$/, "").trim(),
      year: stripped.match(YEAR)?.[0],
      url: url ?? undefined,
      extraUrls: urls.slice(1),
      origin: "manual",
    };
  }
  if (url && withoutUrls.length >= 4) {
    const candidate = stripQuotes(withoutUrls.slice(0, 180));
    if (!isRejectedIntakeSourceLabel(candidate)) {
      return {
        title: cleanCapturedTitle(candidate) ?? candidate,
        url,
        extraUrls: urls.slice(1),
        notes: withoutUrls,
        origin: "manual",
      };
    }
    return { url, extraUrls: urls.slice(1), origin: "manual" };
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
  const conversational = oneLine
    .replace(/^(?:my sources?(?:\s+are)?|our sources?(?:\s+are)?|the readings are|i read these sources?)\s*:?\s*/i, "")
    .replace(/[.!?]+$/, "")
    .trim();
  const base = conversational.length >= 8 ? conversational : oneLine;

  const apaAnd = base
    .split(/\s+and\s+(?=[A-Z][A-Za-z' -]+,\s*[A-Z])/i)
    .map((p) => p.trim())
    .filter(Boolean);
  if (apaAnd.length > 1 && apaAnd.every((chunk) => parseApaBibliographyLine(chunk.replace(/https?:\/\/\S+/gi, " ").trim()))) {
    return apaAnd;
  }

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
  if (!out.length && extractFirstUrl(text)) {
    const u = extractFirstUrl(text)!;
    const rest = text.replace(u, "").trim();
    if (chunkLooksLikeSource(rest) || /by\s+[A-Z]/i.test(rest)) {
      const title = rest.slice(0, 160);
      if (rest.length >= 4 && !isRejectedIntakeSourceLabel(title)) {
        out.push({ title, url: u, origin: "manual" });
      } else {
        out.push({ url: u, origin: "manual" });
      }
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