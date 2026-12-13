// Neutral coaching turn-step, transcript-append, and copy helpers (no gates or stage moves).

import { keptIdeas, probeForThinNote } from "@/lib/coaching/thin";
import { replaceClaim } from "@/lib/coaching/logicRevision";
import { unsureReply } from "@/lib/stages/stance-intent";
import { sectionPurpose } from "@/lib/stage1/paper-context";
import { capitalizeJobLead, finishJobSentence, type SectionPlace } from "@/lib/stage1/assignment-sections";
import type { LoopLine } from "@/lib/chat/past-chat";

export type { LoopLine };

export type LoopTurnMode =
  | "teach_card"
  | "mirror"
  | "probe"
  | "name_lead"
  | "pick_lead"
  | "summarize"
  | "select"
  | "confirm"
  | "logic_opener"
  | "logic_result"
  | "locked_in"
  | "recap"
  | "none";

export type LoopStepState = {
  mode: "lesson" | "memory";
  loopStep: string;
  status: string;
  hasLogic: boolean;
  logicRevealed: boolean;
  recap?: null | "ask" | "deeper" | "done";
};

export function pickSectionTurn(
  section: LoopStepState,
  flags: { hasCard: boolean; personalized: boolean; hasBatch: boolean },
): LoopTurnMode {
  if (section.recap === "ask" || section.recap === "deeper") return "recap";
  if (section.loopStep === "teach") {
    if (section.mode === "lesson") return flags.hasCard ? "teach_card" : "none";
    return "mirror";
  }
  if (section.loopStep === "probe") return "probe";
  if (section.loopStep === "search") {
    if (!flags.personalized) return "name_lead";
    return flags.hasBatch ? "pick_lead" : "probe";
  }
  if (section.loopStep === "summarize") return "summarize";
  if (section.loopStep === "select") return "select";
  if (section.loopStep === "confirm") return "confirm";
  if (section.loopStep === "logic_check") {
    if (!section.hasLogic) return "none";
    return section.logicRevealed ? "logic_result" : "logic_opener";
  }
  if (section.status === "confirmed" || section.loopStep === "confirmed") return "locked_in";
  return "none";
}

type ProbeSection = {
  ideas: string[];
  searchStatus: "required" | "not_needed";
};

type ProbeOutcome = {
  ideas: string[];
  loopStep: "confirm" | "search" | "probe";
};

export function stepAfterProbe(
  section: ProbeSection,
  idea: string,
  replacing: boolean,
): ProbeOutcome {
  if (unsureReply(idea) || probeForThinNote(idea)) {
    const retained = keptIdeas(section.ideas);
    return { ideas: retained, loopStep: "probe" };
  }
  const nextIdeas = replacing
    ? replaceClaim(section.ideas, idea)
    : [...keptIdeas(section.ideas), idea];
  if (!keptIdeas(nextIdeas).length) {
    const retained = keptIdeas(section.ideas);
    return { ideas: retained, loopStep: "probe" };
  }
  return { ideas: nextIdeas, loopStep: "confirm" };
}

export function stepAfterMirror(
  section: { ideas: string[] },
  idea: string,
): { ideas: string[]; loopStep: "probe" } {
  const combined = [...keptIdeas(section.ideas), idea];
  return { ideas: combined, loopStep: "probe" };
}

export function applyOutlineDrafts<T extends { key: string; ideas: string[] }>(
  sections: T[],
  drafts: Record<string, undefined | string>,
): T[] {
  return sections.map((row) => {
    const draft = drafts[row.key]?.trim();
    if (!draft || draft === keptIdeas(row.ideas).join("\n")) return row;
    return { ...row, ideas: [draft] };
  });
}

export function nextOpenSlot(sections: { key: string }[], doneKeys: string[]): number {
  for (let pos = 0; pos < sections.length; pos++) {
    if (!doneKeys.includes(sections[pos]!.key)) return pos;
  }
  return -1;
}

function lineKeyOf(entry: { k: string; who: string; text: string }): string {
  const norm = entry.text.replace(/\s+/g, " ").trim().toLowerCase();
  return `${entry.k}\0${entry.who}\0${norm}`;
}

export function stampLineIds(lines: LoopLine[]): LoopLine[] {
  const tally = new Map<string, number>();
  return lines.map((entry) => {
    const key = lineKeyOf(entry);
    const seq = (tally.get(key) ?? 0) + 1;
    tally.set(key, seq);
    if (entry.id) return entry;
    const prefix = entry.text.replace(/\s+/g, " ").trim().toLowerCase().slice(0, 48);
    return { ...entry, id: `t:${entry.k}:${entry.who}:${seq}:${prefix}` };
  });
}

export function concatLines(
  existing: LoopLine[] | undefined,
  added: LoopLine[],
): LoopLine[] {
  const kept = added.filter((entry) => entry.text.trim().length > 0);
  return stampLineIds([...(existing ?? []), ...kept]).slice(-80);
}

function dedupeIdeaList(items: string[]): string[] {
  const clean: string[] = [];
  const usedKeys = new Set<string>();
  for (const raw of items) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const norm = trimmed.replace(/\s+/g, " ").toLowerCase();
    if (usedKeys.has(norm)) continue;
    usedKeys.add(norm);
    clean.push(trimmed);
  }
  return clean;
}

export function combineIdeaLists(
  current: string[] | undefined,
  incoming: string[] | undefined,
  replace = false,
): string[] {
  if (replace) return dedupeIdeaList(incoming ?? []);
  return dedupeIdeaList([...(current ?? []), ...(incoming ?? [])]);
}

export function combineTranscript(
  current: LoopLine[] | undefined,
  incoming: LoopLine[] | undefined,
): LoopLine[] {
  const base = current ?? [];
  const coachSeen = new Set<string>();
  const studentCounts = new Map<string, number>();
  for (const entry of base) {
    if (entry.who === "you") {
      const k = `${entry.k}\0${entry.text}`;
      studentCounts.set(k, (studentCounts.get(k) ?? 0) + 1);
    } else {
      coachSeen.add(`${entry.k}\0${entry.who}\0${entry.text}`);
    }
  }
  const seenIncomingStudent = new Map<string, number>();
  const extra: LoopLine[] = [];
  for (const entry of incoming ?? []) {
    if (!entry.text.trim()) continue;
    if (entry.who === "you") {
      const k = `${entry.k}\0${entry.text}`;
      const count = (seenIncomingStudent.get(k) ?? 0) + 1;
      seenIncomingStudent.set(k, count);
      if (count <= (studentCounts.get(k) ?? 0)) continue;
      extra.push(entry);
      continue;
    }
    const ck = `${entry.k}\0${entry.who}\0${entry.text}`;
    if (coachSeen.has(ck)) continue;
    coachSeen.add(ck);
    extra.push(entry);
  }
  return stampLineIds([...base, ...extra]).slice(-80);
}

export function patchSectionRecord<
  T extends { sections: { key: string; ideas: string[] }[]; transcript?: LoopLine[] },
>(
  state: T,
  sectionKey: string,
  changes: Partial<T["sections"][number]>,
  extra?: Partial<T>,
  replaceIdeas = false,
): T {
  const nextTranscript =
    extra && "transcript" in extra
      ? combineTranscript(state.transcript, extra.transcript)
      : state.transcript;
  return {
    ...state,
    ...extra,
    transcript: nextTranscript,
    sections: state.sections.map((row) =>
      row.key === sectionKey
        ? {
            ...row,
            ...changes,
            ideas: changes.ideas
              ? combineIdeaLists(row.ideas, changes.ideas, replaceIdeas)
              : row.ideas,
          }
        : row,
    ) as T["sections"],
  };
}

const BRIEF_YES_RE =
  /^(?:y(?:es|ep|eah|up|a)?|sure|ok(?:ay)?|k|alright|correct|right|perfect|great|awesome|cool|exactly|definitely|ready|looks? (?:good|great|right|correct|fine|perfect)(?: to me)?|all good|all correct|that'?s (?:right|correct|it|perfect)|you got it|nailed it|good to go|sounds (?:good|great|right)|let'?s (?:go|do (?:it|this)|get rolling|roll|start)|i'?m ready|lock it in|check it|go ahead|do it)[.!\s]*$/i;

export function isBriefYes(text: string): boolean {
  return BRIEF_YES_RE.test(text.trim());
}

const SPOKEN_ALLOW = new Set([
  "yes", "yeah", "yep", "yup", "ya", "sure", "ok", "okay", "alright",
  "lock", "it", "in", "looks", "sounds", "good", "great", "perfect",
  "lets", "let's", "go", "ahead", "do", "please", "that", "that's",
  "thats", "is", "right", "correct", "ready", "one", "i'm", "im", "happy", "with",
]);
const SPOKEN_CORE_RE =
  /\b(?:yes|yeah|yep|yup|sure|ok(?:ay)?|alright|lock it in|looks good|sounds good|let'?s go|go ahead|do it|perfect)\b/;
const SPOKEN_NEG_RE =
  /\b(?:no|not|don'?t|nope|wait|but|change|instead|actually|hold|stop|never)\b/;

export function isSpokenAffirmation(text: string): boolean {
  const cleaned = text
    .toLowerCase()
    .replace(/[\u2019]/g, "'")
    .replace(/[^a-z' ]+/g, " ")
    .replace(/\b(?:um+|uh+|so|like)\b/g, " ")
    .trim();
  if (!cleaned || SPOKEN_NEG_RE.test(cleaned)) return false;
  const tokens = cleaned.split(/\s+/);
  if (tokens.length > 8) return false;
  return tokens.every((tok) => SPOKEN_ALLOW.has(tok)) && SPOKEN_CORE_RE.test(cleaned);
}

const SWAP_PREFIX = "^(?:(?:ok(?:ay)?|no|wait|hmm+|um+|uh+|so|actually)[,.!\\s]+)*";
const SWAP_PATTERNS: RegExp[] = [
  new RegExp(
    `${SWAP_PREFIX}(?:can you |could you |please |let'?s |i want to |i'?d like to )?(?:change|switch|update|replace|swap|make) (?:it|that|this|my (?:note|point|idea|claim|answer)|the (?:note|point|idea|claim))(?: (?:to|with|for|into|so it says|so it'?s))[:,]?\\s+(.+)$`,
    "i",
  ),
  new RegExp(
    `${SWAP_PREFIX}actually,?\\s+(?:my (?:real |main )?(?:point|idea|claim|note|answer) is|what i (?:mean|meant|want to say) is|i (?:mean|meant))(?: that)?[:,]?\\s+(.+)$`,
    "i",
  ),
  new RegExp(
    "^(?:(?:ok(?:ay)?|no|wait|so)[,.!\\s]+)*(?:my (?:real |new )?(?:point|note|claim) (?:should be|is now)|instead,? (?:say|put|use|make it))[:,]?\\s+(.+)$",
    "i",
  ),
];

export function extractReplacementClause(raw: string): string | null {
  const clean = raw.trim().replace(/[\u2019]/g, "'");
  for (const pat of SWAP_PATTERNS) {
    const hit = clean.match(pat);
    const body = hit?.[1]?.trim().replace(/^["“]|["”]$/g, "").trim();
    if (body && body.split(/\s+/).length >= 3) {
      return body.charAt(0).toUpperCase() + body.slice(1);
    }
  }
  return null;
}

export function isSwapAccept(raw: string): boolean {
  if (isBriefYes(raw)) return true;
  const t = raw.trim();
  if (!t || /\b(?:no|not|don'?t|keep)\b/i.test(t)) return false;
  return /^(?:(?:y(?:es|ep|eah|up)?|sure|ok(?:ay)?|please)[,.!\s]*)*(?:please|swap it(?: in)?|do it|go ahead|use (?:that|it|the new one)|change it|yes please)?[.!\s]*$/i.test(t);
}

export function isSwapDecline(raw: string): boolean {
  const t = raw.trim();
  return /^(?:(?:no|nope|nah|never ?m[i]nd|keep(?: it)?|leave it|cancel|don'?t(?: swap| change)?)[,.!\s]*)+(?:thanks?|please|as is|the old one|what i had)?[.!\s]*$/i.test(t);
}

export const SWAP_PROMPT = "Want me to swap that in?";

export function formatDiscussionReply(seed = 0): string {
  const choices = [
    "Your saved note stays as it is. Say \"change it to...\" if you want to swap it.",
    "I kept your note unchanged. Tell me \"change it to...\" if you want a new one.",
    "Your note above is unchanged; say \"change it to...\" whenever you want to update it.",
  ];
  return choices[Math.abs(seed) % choices.length]!;
}

export function hasSubstantiveNote(raw: string): boolean {
  const clean = (raw ?? "").replace(/\s+/g, " ").trim();
  if (!clean || /\?\s*$/.test(clean)) return false;
  if (isBriefYes(clean) || isSwapDecline(clean) || extractReplacementClause(clean)) return false;
  if (/^(?:no|nope|nah|ok(?:ay)?|sure|thanks?|cool|idk|i don'?t know)\b[\s.!,]*$/i.test(clean)) return false;
  return clean.split(" ").filter((tok) => /[a-z]/i.test(tok)).length >= 8;
}

// Neutral research/lead UI labels (non-gate)
export const DROPPED_LEAD_MSG = "We couldn't verify this lead, so we dropped it.";
export const VERIFY_TAG = "To verify";
export const PICK_LEAD_BTN = "Pick this lead";
export const PICK_ANYWAY_BTN = "Pick anyway";
export const OUTSIDE_BOX_TAG = "Outside the box";
export const MORE_LEADS_BTN = "Show me 3–5 more";
export const ASK_LEADS_BTN = "Show me research leads";
export const USE_PLAN_LABEL = "How I'll use this";
export const LISTEN_BTN_LABEL = "Listen";
export const ATTENTION_TAG = "needs attention";
export const LEAD_CHECK_NOTE = "This is a lead to check, not a source you can cite yet.";
export const WILDCARD_CAP_CODE = "wildcard_skipped_cap";

export function formatMoveForwardAsk(
  leader: string | null | undefined,
  style: string | null | undefined,
): string {
  const person = (leader ?? "").trim();
  const approach = (style ?? "").trim();
  if (person && approach) return `Are you comfortable moving forward with ${person} and ${approach}?`;
  if (person) return `Are you comfortable moving forward with ${person}?`;
  if (approach) return `Are you comfortable moving forward with ${approach}?`;
  return `Are you comfortable moving forward with this?`;
}

export function formatNoteReadBack(note: string): string {
  const clean = note.replace(/\s+/g, " ").trim();
  const ask = formatMoveForwardAsk(null, null);
  return clean ? `Your note: ${clean} ${ask}` : ask;
}

const DEFAULT_SECTION_JOB =
  "Each section has one job in your paper; this is where you work out yours.";
export const OPENING_TEACH =
  "The introduction hooks your reader and tells them what you'll argue.";
export const BODY_TEACH =
  "This part develops one piece of your argument and the example that shows it.";
export const CLOSING_TEACH =
  "The conclusion pulls it together: why your point matters, without just repeating it.";

export function formatStepCounter(
  pos: number,
  total: number,
  title: string,
  job: string | null | undefined,
): string {
  const heading = title.replace(/\s+/g, " ").trim() || "This section";
  const jobLine = finishJobSentence(capitalizeJobLead(job ?? ""));
  const prefix = `Section ${pos + 1} of ${total} · ${heading}`;
  if (!jobLine || jobLine.toLowerCase() === heading.toLowerCase()) return prefix;
  return `${prefix}: ${jobLine}`;
}

export function formatSectionTeach(title: string, place?: SectionPlace | null): string {
  if (place === "first") return OPENING_TEACH;
  if (place === "last") return CLOSING_TEACH;
  if (place === "middle") return BODY_TEACH;
  const label = title.replace(/\s+/g, " ").trim() || "this section";
  if (/^body\s*\d/i.test(label)) {
    return `Your ${label} is where you develop one main example and the evidence that shows it.`;
  }
  const purpose = sectionPurpose(label);
  return purpose !== DEFAULT_SECTION_JOB ? purpose : BODY_TEACH;
}

export type SectionStepName =
  | "teach"
  | "probe"
  | "search"
  | "summarize"
  | "select"
  | "confirm"
  | "logic_check"
  | "confirmed";

export type SectionStatusName = "open" | "confirmed" | "skipped";

export function readStoredSectionJob(section: {
  needs?: string | null;
  job?: string | null;
}): string {
  const raw = section.needs ?? section.job ?? "";
  return finishJobSentence(capitalizeJobLead(raw));
}

export function nextOpenSectionPos(
  sections: { status: SectionStatusName }[],
  current: number,
): number | null {
  for (let pos = current + 1; pos < sections.length; pos++) {
    if (sections[pos]!.status === "open") return pos;
  }
  for (let pos = 0; pos < current; pos++) {
    if (sections[pos]!.status === "open") return pos;
  }
  return null;
}
