// SOP: coaching only, never generate submission text.
// PC-30 The Skeleton (full screen): the paper's sections in order, which ones are done, and
// where each one is worked on now. Pure functions over the existing data (the ghost shape view
// and the student's saved section notes); nothing here stores or invents content.
import { confirmedNotes } from "@/lib/coaching/locked-notes";
import { decisionLineFromNotes } from "@/lib/coaching/skeletonRow";
import { FLOW_CHECKS_PROGRESS_KEY } from "@/lib/flow-checks/types";
import {
  isSentenceStorageFieldKey,
  parseSectionSentenceStore,
  stripSentenceIdeaLinks,
  type DraftSentenceRecord,
} from "@/lib/papers/sentence-records";
import { savedSectionText } from "@/lib/papers/student-paper";
import type { SkeletonView } from "@/lib/skeleton/shape";

export type SkeletonGroup = "intro" | "body" | "conclusion";

/** The student's own saved words per section group (from the loop session). */
export type SkeletonWords = Partial<Record<SkeletonGroup, { locked: boolean; notes: string[]; outline?: string[] }>>;

/** The loop session's three sections: intro, body, conclusion. */
type SessionSectionLike = {
  key: string;
  kind: string;
  status: string;
  ideas: string[];
  /** The idea locked at confirm. Replaced notes stay in the chat, not here. */
  lockedNotes?: string[] | null;
  title?: string;
  skeletonTitle?: string;
  skeletonSummary?: string;
};

/** One row in The Skeleton. */
export type PaperSection = {
  /** Stable id (the shape block key, or "title"). */
  id: string;
  /** Where it sits in the paper ("Body Paragraph 2"); null when the title already says it. */
  kicker: string | null;
  /** The shaped title from #64's skeleton (ghost #2's short title, else the shape's focus). */
  title: string;
  group: SkeletonGroup | "title";
  /** The loop session section this is worked on in (intro | body | conclusion), or null. */
  sectionKey: string | null;
  /** Done: the section is locked AND has the student's own words. */
  completed: boolean;
  /** The student's own saved words (only for completed sections). */
  preview: string[];
  /** Pattern 2: unfinished rows show a light "needs attention" and are not clickable. */
  needsAttention?: boolean;
  /** Code-built ≤12-word decision summary (spec §9.2). */
  decisionSummary?: string | null;
  /** The student's own locked notes for this row. Never model prose. */
  notes?: string[];
};

type Block = SkeletonView["blocks"][number];

/** Notes the student kept (the same rule as the loop: blank lines dropped). */
function kept(ideas: string[]): string[] {
  return ideas.map((i) => i.trim()).filter(Boolean);
}

/**
 * The student's words per group, from the loop session (the one source of truth).
 * Locked = confirmed in Stance, or outlined in Stage 3.
 */
export function skeletonWordsFromSession(
  sections: SessionSectionLike[],
  outlineDone: string[] = [],
  keep: (ideas: string[]) => string[] = kept,
): SkeletonWords {
  const out: SkeletonWords = {};
  for (const item of sections) {
    const g: SkeletonGroup = item.kind === "intro" ? "intro" : item.kind === "conclusion" ? "conclusion" : "body";
    const locked = item.status === "confirmed" || outlineDone.includes(item.key);
    const notes = keep(item.ideas ?? []);
    const prev = out[g];
    // More than one body section: their notes add up (never overwrite each other).
    out[g] = prev ? { locked: prev.locked || locked, notes: [...prev.notes, ...notes] } : { locked, notes };
  }
  return out;
}

const STYLE_WORD = /\b(servant|transformational|transactional|situational|democratic|autocratic|authoritarian|authentic|charismatic|laissez-faire|participative|adaptive|visionary|affiliative|pacesetting|behavioral)\b/gi;
const stylesOf = (t: string | null | undefined) => [...new Set([...String(t ?? "").matchAll(STYLE_WORD)].map((m) => m[1]!.toLowerCase()))];

/**
 * QA prod quick-lock (41e4b81, paper 13ccbcdb): where each Body note goes, the same on every
 * device and every refresh. Ghost #2's model matched notes against the shape's private focus
 * lines ("the leader's change story"), not the titles on screen ("Sam Walton, servant
 * leadership"), so the same two answers landed in Body 3 and 4 on prod and Body 1 and 2 on the
 * preview. Rules, in order:
 *  1. A note that names exactly one style goes to the paragraph titled with that style.
 *  2. When paragraphs are titled from their picked styles, the model's placement is not used
 *     (the titles are the plan); the other notes fill those paragraphs first, in the order the
 *     student wrote them, then the remaining empty paragraphs.
 *  3. With no style titles, the model's placement (ideaRefs) still applies, then the order rule.
 * Extra notes stay in the last paragraph they reached. Each note shows once; none is dropped.
 * Returns note indexes per body block key.
 */
export function placeBodyNotes(bodyBlocks: Block[], notes: string[]): Record<string, number[]> {
  const out: Record<string, number[]> = Object.fromEntries(bodyBlocks.map((b) => [b.key, [] as number[]]));
  if (!bodyBlocks.length) return out;
  const titled = bodyBlocks.map((b) => stylesOf(b.title));
  const styleTitled = titled.some((t) => t.length > 0);
  const placed = new Set<number>();
  notes.forEach((n, j) => {
    const st = stylesOf(n);
    if (st.length !== 1) return;
    const i = titled.findIndex((ts) => ts.includes(st[0]!));
    if (i < 0) return;
    out[bodyBlocks[i]!.key]!.push(j);
    placed.add(j);
  });
  if (!styleTitled) {
    for (const b of bodyBlocks) {
      for (const r of b.ideaRefs) {
        if (r < 0 || r >= notes.length || placed.has(r)) continue;
        out[b.key]!.push(r);
        placed.add(r);
      }
    }
  }
  const free = notes.map((_, j) => j).filter((j) => !placed.has(j));
  if (free.length) {
    const empty = bodyBlocks.filter((b) => !out[b.key]!.length && (styleTitled || !b.ideaRefs.length));
    const homes = styleTitled
      ? [...empty.filter((b) => stylesOf(b.title).length), ...empty.filter((b) => !stylesOf(b.title).length)]
      : empty;
    const to = homes.length ? homes : [bodyBlocks[bodyBlocks.length - 1]!];
    free.forEach((j, k) => out[to[Math.min(k, to.length - 1)]!.key]!.push(j));
  }
  for (const k of Object.keys(out)) out[k]!.sort((x, y) => x - y);
  return out;
}

/** Which of the student's own words belong to a block. */
export function wordsForBlock(block: Block, bodyBlocks: Block[], words: SkeletonWords): string[] {
  const w = words[block.group];
  if (!w) return [];
  if (block.group !== "body") return [...w.notes, ...(w.outline ?? [])];
  const i = bodyBlocks.findIndex((b) => b.key === block.key);
  if (i < 0) return [];
  const own = (placeBodyNotes(bodyBlocks, w.notes)[block.key] ?? []).map((j) => w.notes[j]!).filter(Boolean);
  // Without the model's placement the outline lines follow the notes in the last paragraph (as before).
  const last = i === bodyBlocks.length - 1;
  return last && !bodyBlocks.some((b) => b.ideaRefs.length) ? [...own, ...(w.outline ?? [])] : own;
}

/** Does the assignment call for a title page? (formatting rules or sheet wording only). */
export function needsTitlePage(input: { formattingRules?: string[] | null; citationStyle?: string | null; text?: string | null }): boolean {
  const rules = (input.formattingRules ?? []).join(" ");
  const blob = `${rules} ${input.text ?? ""}`;
  if (/\b(title|cover)\s*page\b/i.test(blob)) return !/\bno\s+(title|cover)\s*page\b/i.test(blob);
  return false;
}

/** The session section a shape group is worked on in. */
function sessionKeyFor(group: SkeletonGroup, sessionKeys: string[] | null): string | null {
  if (!sessionKeys) return group;
  const exact = sessionKeys.find((k) => k === group);
  if (exact) return exact;
  return sessionKeys.find((k) => k.startsWith(group)) ?? null;
}

/**
 * The paper in order: (Title Page), Introduction, Body Paragraph 1..N, Conclusion. The count
 * comes from the shape (the real assignment), never a fixed three. A section shows its card
 * only when it's done and has the student's own words; ghost prose never appears.
 */
export function paperSections(input: {
  view: SkeletonView | null;
  words: SkeletonWords;
  titlePage?: boolean;
  /** Keys of the loop session's sections, when known (to map groups to where they're worked on). */
  sessionKeys?: string[] | null;
}): PaperSection[] {
  const { view, words } = input;
  if (!view) return [];
  const body = view.blocks.filter((b) => b.group === "body");
  const out: PaperSection[] = [];
  if (input.titlePage) out.push({ id: "title", kicker: null, title: "Title Page", group: "title", sectionKey: null, completed: false, preview: [] });
  for (const b of view.blocks) {
    const n = body.findIndex((x) => x.key === b.key);
    const { kicker, title } = shapedTitle(b, n);
    const mine = wordsForBlock(b, body, words).map((t) => t.trim()).filter(Boolean);
    const completed = Boolean(words[b.group]?.locked) && mine.length > 0;
    out.push({ id: b.key, kicker, title, group: b.group, sectionKey: sessionKeyFor(b.group, input.sessionKeys ?? null), completed, preview: completed ? mine : [] });
  }
  return out;
}

/**
 * Pattern 2: the vertical outline is the confirmed Stage 2 section list, in order,
 * even when the ghost shape is not ready. Never invents Introduction / Body / Conclusion.
 */
export function paperSectionsFromLoop(sections: SessionSectionLike[]): PaperSection[] {
  return sections.map((s) => {
    const completed = s.status === "confirmed";
    const group: PaperSection["group"] = s.kind === "intro" ? "intro" : s.kind === "conclusion" ? "conclusion" : s.kind === "title" ? "title" : "body";
    const title = (s.skeletonTitle || s.title || s.key).replace(/\s+/g, " ").trim();
    const summary = (s.skeletonSummary ?? "").replace(/\s+/g, " ").trim();
    const notes = s.status === "confirmed"
      ? ((s.lockedNotes ?? []).map((n) => n.trim()).filter(Boolean).length
          ? (s.lockedNotes ?? []).map((n) => n.trim()).filter(Boolean)
          : confirmedNotes(s.ideas))
      : [];
    const own = decisionLineFromNotes(notes);
    return {
      id: s.key,
      kicker: null,
      title,
      group,
      sectionKey: s.key,
      completed,
      preview: completed ? (own ? [own] : summary ? [summary] : notes) : [],
      needsAttention: !completed,
      decisionSummary: completed ? (own || summary || null) : null,
      notes,
    };
  });
}


/** Named Stage 2 rows win. An empty student list (ask still open) must not fall back to a default intro/body/conclusion shape. */
export function resolveSkeletonRows(input: {
  loopRows: PaperSection[] | null | undefined;
  waiting?: string | null;
  paperStage: number;
  fallback: PaperSection[];
  fallbackWaiting?: string | null;
}): { sections: PaperSection[]; waiting: string | null } {
  const unnamedAsk = "The assignment didn't name sections yet.";
  if (input.loopRows && input.loopRows.length) {
    return { sections: input.loopRows, waiting: null };
  }
  const waitingForNames = Boolean(input.waiting) || (input.paperStage >= 2 && Array.isArray(input.loopRows) && input.loopRows.length === 0);
  if (waitingForNames) {
    return { sections: [], waiting: input.waiting || unnamedAsk };
  }
  if (input.fallback.length) return { sections: input.fallback, waiting: null };
  return { sections: [], waiting: input.fallbackWaiting ?? null };
}

/** Known acronyms kept uppercase in section titles (QA: "Goleman ei" → "Goleman EI"). */
const TITLE_ACRONYMS = new Set(["EI", "EQ", "IQ", "AI", "APA", "MLA", "CEO", "CFO", "HR", "SWOT", "CSR", "MBA", "PHD"]);

/**
 * Sentence-case a skeleton title: first word starts with a capital, known acronyms stay
 * uppercase, everything else is left as it arrived (never invent wording).
 */
export function displaySectionTitle(raw: string): string {
  const t = raw.replace(/\s+/g, " ").trim();
  if (!t) return t;
  return t
    .split(" ")
    .map((word, i) => {
      const m = word.match(/^([^A-Za-z]*)([A-Za-z]+)([^A-Za-z]*)$/);
      if (!m) return i === 0 ? word[0]!.toUpperCase() + word.slice(1) : word;
      const [, pre, letters, post] = m;
      const upper = letters.toUpperCase();
      if (TITLE_ACRONYMS.has(upper)) return `${pre}${upper === "PHD" ? "PhD" : upper}${post}`;
      if (i === 0) return `${pre}${letters[0]!.toUpperCase()}${letters.slice(1)}${post}`;
      return word;
    })
    .join(" ");
}

/**
 * Path + search + hash with ?section= removed, so the URL can be cleared as soon as
 * the page mounts (QA: it lingered 3–6 s waiting for the session to load).
 */
export function withoutSectionQuery(href: string): string {
  const url = new URL(href, "http://local.test");
  url.searchParams.delete("section");
  return `${url.pathname}${url.search}${url.hash}`;
}

/** sessionStorage key for a section captured from ?section= before the URL is cleared. */
export function pendingSectionStorageKey(paperId: string): string {
  return `rw:skeleton-section:${paperId}`;
}

/**
 * Read ?section= from the URL, or the value saved after a previous clear (so a remount
 * still knows which section to open). When the URL has a key, it is written to storage.
 */
export function readPendingSection(paperId: string, href: string, stored: string | null): string | null {
  const url = new URL(href, "http://local.test");
  const fromUrl = url.searchParams.get("section");
  return fromUrl || stored;
}

export function pendingSectionHref(href: string): { key: string | null; next: string } {
  const url = new URL(href, "http://local.test");
  const key = url.searchParams.get("section");
  url.searchParams.delete("section");
  return { key, next: `${url.pathname}${url.search}${url.hash}` };
}

/**
 * Round 3: the row titles come from #64's shaped skeleton. Body rows: ghost #2's short title (from
 * the student's own choices, leak-checked server side), else the shape's focus for that paragraph,
 * under a small "Body Paragraph n" kicker. Intro and conclusion keep their names, with the shape's
 * subheading as the title line ("Introduction" / "Hook, context and your thesis").
 */
export function shapedTitle(b: SkeletonView["blocks"][number], bodyIndex: number): { kicker: string | null; title: string } {
  const sub = displaySectionTitle((b.sub ?? "").replace(/\s+/g, " ").trim());
  if (b.group === "body") {
    const own = displaySectionTitle((b.title ?? "").replace(/\s+/g, " ").trim());
    const kicker = `Body Paragraph ${bodyIndex + 1}`;
    return { kicker, title: own || sub || kicker };
  }
  const name = b.group === "intro" ? "Introduction" : "Conclusion";
  return sub ? { kicker: name, title: sub } : { kicker: null, title: name };
}

/**
 * Where a section is worked on now. Drafting (Stage 4+) is paused, so: Stage 2 (Stance) while
 * the paper is in Stage 2, the Stage 3 outline after that (read-only once Stage 3 is done).
 * Nothing opens while the paper is in Stage 1 (Stage 2 is still ahead).
 */
export function sectionTarget(paperStage: number, section: Pick<PaperSection, "sectionKey">): { stage: 2 | 3; section: string } | null {
  if (!section.sectionKey || paperStage < 2) return null;
  return { stage: paperStage === 2 ? 2 : 3, section: section.sectionKey };
}

export function sectionHref(paperId: string, target: { stage: number; section: string }): string {
  return `/app/papers/${paperId}/chat?section=${encodeURIComponent(target.section)}`;
}

/** A short, whole-sentence preview of the student's words (never cut mid-word). */
export function previewText(lines: string[], max = 420): string {
  const t = lines.map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean).join(" ");
  if (t.length <= max) return t;
  return `${t.slice(0, max).replace(/\s+\S*$/, "")}…`;
}
/** Their direction, short: their own sentences, no repeats, no fragments (their words only). */
export function shortDirection(text: string | null | undefined, max = 240): string | null {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of (text ?? "").replace(/\s+/g, " ").split(/(?<=[.!?…])\s+/)) {
    const sent = raw.trim();
    const key = sent.toLowerCase().replace(/[^a-z ]/g, "");
    if (!sent || /…$/.test(sent) || sent.split(" ").length < 4 || seen.has(key)) continue;
    if ([...seen].some((k) => k.includes(key) || key.includes(k))) continue;
    seen.add(key);
    if (out.length && [...out, sent].join(" ").length > max) break;
    out.push(sent);
    if (out.length === 2) break;
  }
  const t = out.join(" ");
  return t ? (t.length > max ? `${t.slice(0, max).replace(/\s+\S*$/, "")}…` : t) : null;
}

function anyDraftTextPresent(
  drafts: Record<string, string> | null | undefined,
  sentenceRecords: Record<string, DraftSentenceRecord[]> | null | undefined,
): boolean {
  if (drafts) {
    for (const val of Object.values(drafts)) {
      if (savedSectionText(val).length > 0) return true;
    }
  }
  if (sentenceRecords) {
    for (const list of Object.values(sentenceRecords)) {
      if (Array.isArray(list) && list.some((row) => row.text.trim().length > 0)) return true;
    }
  }
  return false;
}

const POST_DRAFTING_SCREENS = new Set(["flow_checks", "formatting", "export", "pau_grade"]);

/**
 * True when the paper has moved past active drafting (Flow checks, formatting,
 * export, Pau's grade, or a ready paper with saved draft prose).
 */
export function isPaperPastDrafting(input: {
  paperStage?: number | null;
  resumeScreen?: string | null;
  flowProgressRaw?: string | null;
  drafts?: Record<string, string> | null;
  sentenceRecords?: Record<string, DraftSentenceRecord[]> | null;
}): boolean {
  const screen = (input.resumeScreen ?? "").trim();
  if (POST_DRAFTING_SCREENS.has(screen)) return true;
  if (Boolean(input.flowProgressRaw?.trim())) return true;
  if (typeof input.paperStage === "number" && input.paperStage >= 6) return true;
  if (screen === "ready" && anyDraftTextPresent(input.drafts, input.sentenceRecords)) return true;
  return false;
}

/** Extract the raw flow_checks progress JSON string from an autosave payload. */
export function flowProgressRawFromAutosavePayload(payload: {
  drafts?:
    | {
        fieldKey?: string | null;
        field_key?: string | null;
        text?: string | null;
        draft_text?: string | null;
      }[]
    | null;
} | null | undefined): string | null {
  for (const row of payload?.drafts ?? []) {
    const fieldKey = String(row.fieldKey ?? row.field_key ?? "");
    if (fieldKey === FLOW_CHECKS_PROGRESS_KEY) {
      const raw = String(row.text ?? row.draft_text ?? "").trim();
      return raw || null;
    }
  }
  return null;
}

/**
 * Extract sentence-to-idea links from GET /api/papers/[paperId]/autosave payload.
 * Uses server-loaded sentenceRecords for trusted links; any raw draft:{sectionKey}:sentences
 * sibling records always have their links stripped to [].
 */
export function sentenceRecordsFromAutosavePayload(payload: {
  sentenceRecords?: Record<string, DraftSentenceRecord[]> | null;
  drafts?:
    | {
        fieldKey?: string | null;
        field_key?: string | null;
        text?: string | null;
        draft_text?: string | null;
        updatedAt?: string | null;
        updated_at?: string | null;
      }[]
    | null;
} | null | undefined): Record<string, DraftSentenceRecord[]> {
  const out: Record<string, DraftSentenceRecord[]> = {};
  if (payload?.sentenceRecords) {
    for (const [key, list] of Object.entries(payload.sentenceRecords)) {
      if (!key || !Array.isArray(list) || !list.length) continue;
      out[key] = list
        .slice()
        .sort((a, b) => a.order - b.order)
        .map((rec) => ({
          id: rec.id,
          text: rec.text,
          order: rec.order,
          sourceIdeaIds: [...rec.sourceIdeaIds],
        }));
    }
  }
  for (const row of payload?.drafts ?? []) {
    const fieldKey = String(row.fieldKey ?? row.field_key ?? "");
    if (!isSentenceStorageFieldKey(fieldKey)) continue;
    const secKey = fieldKey.slice("draft:".length, -":sentences".length);
    if (!secKey) continue;
    const parsed = parseSectionSentenceStore(row.text ?? row.draft_text ?? null);
    if (!parsed?.sentences.length) continue;
    const stripped = stripSentenceIdeaLinks(parsed.sentences);
    const trusted = out[secKey];
    if (!trusted?.length) {
      out[secKey] = stripped;
      continue;
    }
    const linksById = new Map<string, string[]>();
    for (const rec of trusted) {
      linksById.set(rec.id, [...rec.sourceIdeaIds]);
    }
    out[secKey] = stripped.map((rec) => ({
      ...rec,
      sourceIdeaIds: linksById.get(rec.id) ?? [],
    }));
  }
  return out;
}

