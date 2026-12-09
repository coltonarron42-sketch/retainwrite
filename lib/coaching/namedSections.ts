// SOP: coaching only, never generate submission text.

import { coachingSectionsFromTitles, type PaperSectionPlan } from "@/lib/stage1/assignment-sections";

/** Stage 2, when the confirmed assignment named no sections (QA #99 follow-up). */

export const UNNAMED_SECTIONS_TEACH = "The assignment didn't name the sections of the paper.";
export const UNNAMED_SECTIONS_ASK =
  "I can use a simple roadmap from the assignment. Name the sections only if you want to.";
export const UNNAMED_SECTIONS_RETRY =
  "We can keep going with that roadmap. Name sections only if you want a different shape.";

const JUNK = /^(i\s+don'?t\s+know|idk|not\s+sure|whatever|you\s+pick|n\/?a|none|no\s+idea|help\s+me|just\s+write\s+it)$/i;

/** "about two pages, double spaced" is a length answer, not a list of section titles. */
const LENGTH_ANSWER =
  /\b(?:about|around|roughly|at least|under|over|\d+|one|two|three|four|five|six|seven|eight|nine|ten)?\s*(?:pages?|words?)\b|\b(?:double|single)[\s-]?spaced\b|\bspacing\b/i;
const SECTION_WORD = /\b(?:introduction|intro|conclusion|body|section|paragraph|thesis)\b/i;

function isLengthOrFormat(text: string): boolean {
  const t = text.replace(/\s+/g, " ").trim();
  return LENGTH_ANSWER.test(t) && !SECTION_WORD.test(t);
}

function cleanPart(raw: string): string {
  return raw
    .replace(/^[\s•\-–—*]+/, "")
    .replace(/^(?:sections?|parts?|i\s+(?:want|need|think|guess)(?:\s+to\s+(?:do|work\s+on|include))?)\s*[:\-]?\s*/i, "")
    .replace(/^(?:and\s+)+/i, "")
    .replace(/[.,;:]+$/, "")
    .replace(/\s+/g, " ")
    .trim();
}

function splitSectionParts(text: string): string[] {
  const t = text.replace(/\s+/g, " ").trim();
  if (!t) return [];
  const numbered = t.split(/(?:^|\s+)(?:\d+[\).:-]|[a-z][\).]|[-•*])\s+/i).map(cleanPart).filter(Boolean);
  if (numbered.length >= 2) return numbered;
  // "and" stays inside a title ("Relief and the WPA"). Commas, semicolons, and new lines separate titles.
  const punct = t.split(/\s*(?:;|\n|\/|\band\s+then\b|\bthen\b|\bplus\b|,)\s*/i).map(cleanPart).filter(Boolean);
  if (punct.length >= 2) return punct;
  return t ? [cleanPart(t)].filter(Boolean) : [];
}


const COUNT_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };

function expandCountedParts(parts: string[]): string[] {
  const out: string[] = [];
  for (const p of parts) {
    const m = p.match(/^(?:a |the )?(\d+|one|two|three|four|five|six)\s+(body|bodies|paragraphs?|sections?)\b(.*)$/i);
    if (m) {
      const n = COUNT_WORDS[m[1]!.toLowerCase()] ?? Number(m[1]);
      const tail = (m[3] ?? "").trim();
      if (Number.isFinite(n) && n >= 1 && n <= 8) {
        for (let i = 1; i <= n; i += 1) out.push(n === 1 ? (tail ? `Body ${tail}` : "Body") : `Body ${i}`);
        continue;
      }
    }
    out.push(p);
  }
  return out;
}

function looksLikeReadingsReply(text: string): boolean {
  const t = text.trim();
  if (/^\s*i\s+read\b/i.test(t)) return true;
  return /\bby\s+[A-Z]/.test(t) && /["“]/.test(t) && /\b(18|19|20)\d{2}\b/.test(t);
}

/** Parse the student's own words into coaching sections. Empty if nothing usable was named. */
export function plansFromStudentSections(text: string): PaperSectionPlan[] {
  const raw = (text ?? "").replace(/\s+/g, " ").trim();
  if (!raw || JUNK.test(raw) || isLengthOrFormat(raw) || looksLikeReadingsReply(raw)) return [];
  const parts = expandCountedParts(splitSectionParts(raw).filter((p) => p.length >= 3 && !JUNK.test(p)));
  return coachingSectionsFromTitles(parts, { exact: true });
}

function joinNames(xs: string[]): string {
  if (xs.length <= 1) return xs[0] ?? "this section";
  if (xs.length === 2) return `${xs[0]} and ${xs[1]}`;
  return `${xs.slice(0, -1).join(", ")}, and ${xs.at(-1)}`;
}

/** Brief warm ack after the student names sections. Nothing is locked yet (QA #107). */
export function namedSectionsAck(titles: string[]): string {
  const list = joinNames(titles.map((t) => t.replace(/\s+/g, " ").trim()).filter(Boolean));
  return list ? `Got it. We'll work through ${list}.` : "Got it. We'll start with the first section you named.";
}


/** On reload, a locally named section list wins over an empty or unpersisted server copy. */
export function preferSessionOnReload<T extends { sections?: unknown[] | null }>(
  remote: T | null | undefined,
  local: T | null | undefined,
): T | null {
  const remoteCount = remote?.sections?.length ?? 0;
  const localCount = local?.sections?.length ?? 0;
  if (localCount && !remoteCount) return local ?? null;
  return remote ?? local ?? null;
}
