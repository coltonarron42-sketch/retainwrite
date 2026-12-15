import { PAU_PERSONALITY } from "@/lib/coach/personality";
import { pauCore } from "@/lib/coach/pau-prompt";
import { assertCoachingOnly } from "@/lib/ai/guard";
import { extractRequiredTitle } from "@/lib/assignment/paper-title";
import type {
  DocumentActor,
  SharedDocumentOp,
  SharedNoteTone,
  SharedPaperDocument,
} from "@/lib/papers/shared-document";
import { splitSentences } from "@/lib/text/sentences";
import { sectionStudentSentences } from "@/lib/papers/section-student-sentences";
import { isWriteRequest } from "@/lib/stages/stance-intent";
import { isResendAsk } from "@/lib/coach/resend-ask";

type DirectionChange = "none" | "tweak" | "new_direction";
type ParagraphIntent = "none" | "brainstorm_note" | "paper_sentence" | "clarify";
type NoteUpdateAction = "add_idea" | "settle_direction" | "replace_direction";

type ContinuousNoteUpdate = {
  action: NoteUpdateAction;
  sectionId: string;
  noteId: string;
  text: string;
};

type RawModelAssignmentPatch = {
  requiredLength: string;
  dueDate: string;
  citationStyle: string;
  course: string;
  formattingRules: string[];
};

export type ContinuousTurnPayload = {
  paras: string[];
  directionChange: DirectionChange;
  paragraphIntent: ParagraphIntent;
  targetSectionId: string;
  studentTextToPlace: string;
  noteUpdates: ContinuousNoteUpdate[];
  refinedTitle: string;
  titleRequestedByStudent: boolean;
  assignmentPatch: RawModelAssignmentPatch;
  readyForFlowCheck: boolean;
  /** Ids of idea notes the student asked to keep as sentences (#489). */
  placeNotesAsSentences: string[];
};

export type PlannedContinuousOps = {
  studentOps: SharedDocumentOp[];
  pauOps: SharedDocumentOp[];
  retiredNoteIds: string[];
  placedSentences: string[];
  nextTitle: string | null;
  titleActor: DocumentActor | null;
  /** What happened to the student's line, and why. Logged so a walk shows the cause (#470). */
  decision: CaptureDecision;
};

type CaptureDecision = {
  /** What the bookkeeping call said, and what the app finally treated the line as. */
  intent: string;
  finalIntent: string;
  outcome: "sentence_placed" | "note_added" | "covered_by_note_update" | "already_saved" | "dropped";
  reason: string;
  section: string | null;
  /** Where the section came from: the chat's focus, the bookkeeping call, the section the student is in, or the first. */
  sectionFrom: "focus" | "model" | "hint" | "first" | "none";
  words: number;
  notesInSection: number;
};

type MutableNote = {
  id: string;
  text: string;
  addressed: boolean;
  tone?: SharedNoteTone;
};

/** The app's bookkeeping for the same turn, read from the student's message. It never carries Pau's words. */
export const CONTINUOUS_CAPTURE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    directionChange: { type: "string", enum: ["none", "tweak", "new_direction"] },
    paragraphIntent: { type: "string", enum: ["none", "brainstorm_note", "paper_sentence", "clarify"] },
    targetSectionId: { type: "string" },
    studentTextToPlace: { type: "string" },
    noteUpdates: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          action: { type: "string", enum: ["add_idea", "settle_direction", "replace_direction"] },
          sectionId: { type: "string" },
          noteId: { type: "string" },
          text: { type: "string" },
        },
        required: ["action", "sectionId", "noteId", "text"],
      },
    },
    refinedTitle: { type: "string" },
    titleRequestedByStudent: { type: "boolean" },
    assignmentPatch: {
      type: "object",
      additionalProperties: false,
      properties: {
        requiredLength: { type: "string" },
        dueDate: { type: "string" },
        citationStyle: { type: "string" },
        course: { type: "string" },
        formattingRules: { type: "array", items: { type: "string" } },
      },
      required: ["requiredLength", "dueDate", "citationStyle", "course", "formattingRules"],
    },
    readyForFlowCheck: { type: "boolean" },
    placeNotesAsSentences: { type: "array", items: { type: "string" } },
  },
  required: [
    "directionChange",
    "paragraphIntent",
    "targetSectionId",
    "studentTextToPlace",
    "noteUpdates",
    "refinedTitle",
    "titleRequestedByStudent",
    "assignmentPatch",
    "readyForFlowCheck",
  ],
} as const;

/** Pau's lean core: the same core every Pau prompt uses, plus the approved voice and the facts about how the app saves. */
const PAU_LEAN_ROLE = `${pauCore()}

What the app does around you:
- The last turn of the conversation is the student's newest message, also given as student_message.
- Saving is the app's job and happens quietly after you answer, so there is nothing about saving for you to announce or confirm. The Skeleton in front of you is the record: each section lists the student's sentences and their open idea notes (activeNotes) as they stand now, and anything the student wrote that is not there yet, including their newest message, is saved once you have answered, so they never have to add or paste it themselves. A complete sentence in their own words goes in as their sentence, and a rough idea becomes a note. saved_from_recent_messages lists where the app put their earlier messages, as "sentence" or "idea note".
- progress lists each section with its state and how many of the student's sentences it holds.
- Plain text, short and natural.

${PAU_PERSONALITY}`;

export function buildContinuousCoachSystem(opts?: { ghostGuidanceText?: string | null }): string {
  const parts = [PAU_LEAN_ROLE, opts?.ghostGuidanceText?.trim() || ""].filter(Boolean);
  return parts.join("\n\n");
}

/**
 * The app's bookkeeping call: it reads the student's message and the Skeleton and says what to save.
 * It never writes to the student and says nothing about how Pau coaches.
 */
const CAPTURE_SYSTEM = `You do the app's bookkeeping for one turn of a writing chat. Read student_message, the Skeleton, the conversation and pau_reply (what the coach just said to the student), and return what to save. Judge the turn the way the coach did. You never write to the student.
- paragraphIntent: "paper_sentence" when student_message is a complete sentence in the student's own words that could stand in their paper as written, even if it is plain; "brainstorm_note" when it is a rough idea, a fragment, a plan ("I want to say…") or a detail, not yet a sentence; "clarify" only when it is truly unclear which they mean; "none" for questions, greetings and procedural lines such as "what's next". If pau_reply treats the line as one of their sentences, it is one. A complete sentence the student wrote for their paper stays their sentence even when pau_reply suggests they could add more to it; use "brainstorm_note" only when the line itself is not yet a sentence they could keep as written, or they are asked to reword it.
- Talk to the coach about the paper or the process is "none" and is not an idea: a request about how something is saved ("Keep these as sentences."), saying they are finished or asking what happens next, and other instructions. It is never saved as a note.
- targetSectionId: the Skeleton section the student is talking about or working in.
  On a fresh paper whose introduction is still empty, the student's first claim is usually their thesis, which belongs in the introduction, unless they or the conversation point to another section.
- studentTextToPlace: for "paper_sentence", the student's exact words from student_message, copied word for word, changing nothing.
- placeNotesAsSentences: when the student asks for lines they wrote earlier that were saved as idea notes to be kept as sentences, list the ids of those notes (from the Skeleton); otherwise an empty list.
- noteUpdates: "add_idea" saves the student's own thinking in their words. "replace_direction" saves the new direction when they change direction. You never remove or rewrite a note the student has; their notes stay until they remove them.
- directionChange: "tweak" for a small refinement, "new_direction" when they move to a different argument or example.
- refinedTitle: only when the paper's direction clearly suggests a better provisional title, and never when the assignment requires a title or the student set one.
- assignmentPatch: only the assignment details (length, due date, citation style, course, formatting rules) the student corrected in this message.
- readyForFlowCheck: true only when every section already has the student's sentences and the student asks for Flow Check.
Leave a field empty when nothing applies.`;

export function buildContinuousCaptureSystem(): string {
  return CAPTURE_SYSTEM;
}

/** Every turn of the continuous chat stays in the chat, so Pau always answers with the Skeleton and the conversation in front of her. */
export function continuousTurnStaysInChat(input: { continuous: boolean; message: string }): boolean {
  return input.continuous === true;
}
export function formatSkeletonContextForContinuousPrompt(doc: SharedPaperDocument | null | undefined): {
  title: string | null;
  titleUpdatedBy: DocumentActor | null;
  sections: {
    id: string;
    title: string;
    role: string;
    state: string;
    sentences: string[];
    activeNotes: { id: string; text: string; tone: SharedNoteTone }[];
  }[];
} | null {
  if (!doc) return null;
  const ordered = doc.sections.slice().sort((a, b) => a.order - b.order);
  return {
    title: doc.title,
    titleUpdatedBy: doc.titleUpdatedBy,
    sections: ordered.map((sec) => ({
      id: sec.id,
      title: sec.title,
      role: sec.role,
      // #496: every student sentence in the section, however it was added.
      sentences: sectionStudentSentences(sec),
      state:
        sec.sentences.length > 0 || sec.prose.trim().length > 0
          ? "has the student's sentences"
          : sec.notes.some((n) => !n.addressed && n.text.trim().length > 0)
            ? "has an idea, no sentences yet"
            : "empty",
      activeNotes: sec.notes
        .filter((n) => !n.addressed && n.text.trim().length > 0)
        .map((n) => ({
          id: n.id,
          text: n.text.trim(),
          tone: n.tone ?? (sec.status === "confirmed" ? "direction" : "idea"),
        })),
    })),
  };
}

function normalizeForVerbatimCompare(text: string): string {
  return text
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Authorship guard: accepts ONLY a verbatim substring of the student's message
 * (after collapsing whitespace and smart quotes). Any AI rewrite or invention returns null.
 */
export function extractVerifiedStudentSentence(
  studentMessage: string,
  candidateText: string | null | undefined,
): string | null {
  const normMsg = normalizeForVerbatimCompare(studentMessage);
  const normCand = normalizeForVerbatimCompare(candidateText ?? "");
  if (!normMsg || !normCand) return null;
  const wordCount = normCand.split(/\s+/).filter(Boolean).length;
  if (wordCount < 2 && normCand.length < 10) return null;

  const limit = normMsg.length - normCand.length;
  for (let start = 0; start <= limit; start += 1) {
    if (normMsg.slice(start, start + normCand.length) === normCand) {
      return normMsg.slice(start, start + normCand.length);
    }
  }
  return null;
}

function asString(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

function asStringArray(v: unknown): string[] {
  return Array.isArray(v)
    ? v.map((item) => (typeof item === "string" ? item.trim() : "")).filter(Boolean)
    : [];
}

export function parseContinuousTurnOutput(raw: unknown): ContinuousTurnPayload {
  const obj = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const rawDir = asString(obj.directionChange);
  const directionChange: DirectionChange =
    rawDir === "tweak" || rawDir === "new_direction" ? rawDir : "none";

  const rawIntent = asString(obj.paragraphIntent);
  const paragraphIntent: ParagraphIntent =
    rawIntent === "brainstorm_note" || rawIntent === "paper_sentence" || rawIntent === "clarify"
      ? rawIntent
      : "none";

  const rawUpdates = Array.isArray(obj.noteUpdates) ? obj.noteUpdates : [];
  const noteUpdates: ContinuousNoteUpdate[] = [];
  for (const item of rawUpdates) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const action = asString(row.action);
    if (
      action !== "add_idea" &&
      action !== "settle_direction" &&
      action !== "replace_direction"
    ) {
      continue;
    }
    noteUpdates.push({
      action,
      sectionId: asString(row.sectionId),
      noteId: asString(row.noteId),
      text: asString(row.text),
    });
  }

  const rawPatch =
    obj.assignmentPatch && typeof obj.assignmentPatch === "object" && !Array.isArray(obj.assignmentPatch)
      ? (obj.assignmentPatch as Record<string, unknown>)
      : {};

  return {
    paras: asStringArray(obj.paras),
    directionChange,
    paragraphIntent,
    targetSectionId: asString(obj.targetSectionId),
    studentTextToPlace: asString(obj.studentTextToPlace),
    noteUpdates,
    refinedTitle: asString(obj.refinedTitle),
    titleRequestedByStudent: obj.titleRequestedByStudent === true,
    assignmentPatch: {
      requiredLength: asString(rawPatch.requiredLength),
      dueDate: asString(rawPatch.dueDate),
      citationStyle: asString(rawPatch.citationStyle),
      course: asString(rawPatch.course),
      formattingRules: asStringArray(rawPatch.formattingRules),
    },
    readyForFlowCheck: obj.readyForFlowCheck === true,
    placeNotesAsSentences: asStringArray(obj.placeNotesAsSentences),
  };
}

function resolveSectionId(doc: SharedPaperDocument, rawId: string): string | null {
  const clean = rawId.trim().toLowerCase();
  if (!clean) return null;
  for (const sec of doc.sections) {
    if (sec.id.toLowerCase() === clean) return sec.id;
  }
  for (const sec of doc.sections) {
    if (sec.title.trim().toLowerCase() === clean) return sec.id;
  }
  return null;
}

function normKey(text: string): string {
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}

function nextNoteId(sectionId: string, existing: readonly MutableNote[]): string {
  const used = new Set(existing.map((n) => n.id));
  let counter = existing.length + 1;
  while (used.has(`note_${sectionId}_${counter}`)) counter += 1;
  return `note_${sectionId}_${counter}`;
}

const NOT_A_STATEMENT =
  /^\s*(?:ok(?:ay)?|yes|yeah|yep|sure|thanks?|got it|sounds good|alright|let'?s|i'?m (?:ready|done|finished)|i am (?:ready|done|finished)|that'?s (?:my|the) .{0,30}done)\b|\b(?:is|are) (?:done|finished)\b|what'?s next|\b(?:can|could|would|will) you\b|\bhelp me\b|\bshow me\b|\b(?:give|tell) me\b/i;

/**
 * A plain statement of the student's own idea or sentence (P1 #439). The model returned
 * "none" for most of these on QA paper 248e56b1 and they were never saved, so a statement
 * is kept as an idea note even when the model skipped it. Questions and procedural lines are not.
 */
function isStudentStatement(message: string): boolean {
  const text = message.replace(/\s+/g, " ").trim();
  if (text.includes("?")) return false;
  if (text.split(" ").length < 6) return false;
  return !NOT_A_STATEMENT.test(text);
}

/**
 * Whether a student line the bookkeeping call skipped is still worth keeping as an idea note, and if not, why.
 * A short plain line ("Bikes are sort of nice.") is still the student's thinking; questions and procedural
 * lines ("ok", "what's next") are not.
 */
/**
 * #489: talk to the coach about the paper or the process (a request about how something is saved, saying they
 * are finished, asking what happens next) is not the student's idea for the paper, so it is never kept as a note.
 */
const META_TALK =
  /\b(?:keep|save|use|make|put|place|store)\b[^.?!]{0,40}\b(?:as|into|in)\s+(?:a\s+|the\s+)?(?:sentences?|notes?|the paper|my paper|skeleton)\b|\b(?:call|calling)\s+(?:it|this|that|my (?:draft|paper))\s+(?:finished|done|complete)\b|\b(?:my |the )?(?:draft|paper) is (?:done|finished|complete)\b|\bwhat (?:happens|do i do|should i do)\s+next\b|\bi(?:'|’)?m (?:done|finished)\b/i;

export function isMetaTalk(message: string): boolean {
  return META_TALK.test(message.replace(/\s+/g, " ").trim());
}

/** #489: the student asks for lines saved as notes to be kept as their sentences. */
const KEEP_AS_SENTENCES =
  /\b(?:keep|save|use|make|put|place|treat|count)\b[^.?!]{0,60}\b(?:as|into)\s+(?:a\s+|the\s+|my\s+)?sentences?\b|\b(?:should|meant to|supposed to)\s+be\s+(?:a\s+)?sentences?\b/i;

/**
 * #489: a hedged idea the student floats as a question ("maybe something about traffic?") is their thinking, not a
 * question to the coach, so it is kept as a note. A real question to the coach starts with a question word or asks her.
 */
const HEDGED_IDEA = /^\s*(?:maybe|perhaps|something (?:about|like|on)|what about|how about|or maybe|possibly)\b/i;
const ASKS_THE_COACH = /\b(?:you|your|we)\b/i;

export function isHedgedIdeaQuestion(message: string): boolean {
  const text = message.replace(/\s+/g, " ").trim();
  return text.includes("?") && HEDGED_IDEA.test(text) && !ASKS_THE_COACH.test(text);
}

/** #489: the student's own words in a message that also says "keep these as sentences", without that request. */
export function withoutKeepRequest(message: string): string {
  return message
    .split(/(?<=[.!?”"])\s+|\n+/)
    .filter((part) => part.trim() && !asksToKeepAsSentences(part) && !isMetaTalk(part))
    .join(" ")
    .trim();
}

export function asksToKeepAsSentences(message: string): boolean {
  return KEEP_AS_SENTENCES.test(message.replace(/\s+/g, " ").trim());
}

/** A complete sentence written for the paper: ends a sentence, is not a question, and is not talk to the coach. */
function completeStudentSentence(message: string): boolean {
  const text = message.replace(/\s+/g, " ").trim().replace(/[*_]+$/, "");
  if (!/[.!”"]$/.test(text)) return false;
  if (text.includes("?")) return false;
  if (text.split(" ").length < 4) return false;
  if (isMetaTalk(text) || NOT_A_STATEMENT.test(text)) return false;
  return true;
}

/**
 * P3: strip a short structural lead-in label followed by a colon ("my thesis:", "thesis:", "intro:", "hook:", etc.)
 * when placing a student's sentence, keeping every remaining word of their sentence untouched.
 */
const LEAD_IN_LABEL =
  /^(?:(?:here(?:'|’)?s|here is|for)\s+)?(?:(?:my|the|a|an)\s+)?(?:(?:first|second|third|fourth|fifth|next|new|final|revised|updated|opening|closing|draft)\s+)?(?:(?:intro(?:duction)?|body(?:\s+paragraph)?(?:\s+\d+)?|paragraph\s+\d+|section\s+\d+|conclusion|counter-?argument|rebuttal|summary|analysis)(?:\s+(?:paragraph|sentence|line|draft|hook|thesis|topic\s+sentence))?|thesis(?:\s+statement)?|hook(?:\s+(?:sentence|line))?|topic\s+sentence|opening(?:\s+(?:sentence|line))?|closing(?:\s+(?:sentence|line))?|transition(?:\s+(?:sentence|line))?|sentence(?:\s+\d+)?|draft(?:\s+(?:sentence|line))?|claim(?:\s+\d+)?|stance|reason(?:\s+\d+)?)\s*:\s*/i;

export function stripSentenceLeadInLabel(text: string): string {
  const trimmed = text.trim();
  const match = LEAD_IN_LABEL.exec(trimmed);
  if (!match) return trimmed;
  const rest = trimmed.slice(match[0].length).trim();
  if (rest.split(/\s+/).filter(Boolean).length < 2) return trimmed;
  return rest;
}

/**
 * #489: a complete sentence written for the paper, as opposed to a rough idea, a plan or a hedge. Every part of a
 * multi-sentence line must end as a sentence, and none may read as tentative or as a plan.
 */
const ROUGH_OR_PLAN =
  /\b(?:maybe|perhaps|something (?:about|like)|not sure|i think|i guess|kind of|sort of|i (?:want|plan|hope|could|might|will|would|should)(?: to)?|i'?m (?:going|thinking|planning)|thinking (?:about|of)|my idea|idea:|could (?:be|talk|write|say)|might|possibly|about how|talk about|write about|say something)\b|\.\.\.|…|(?<!\d):(?!\d)/i;

/** Talk about the writing itself ("Writing my thesis is hard.") is not a sentence for the paper. */
const PROCESS_TALK =
  /^\s*(?:writing|starting|drafting|finishing|planning|outlining)\b|\b(?:my|this|the) (?:thesis|essay|paper|draft|assignment|introduction|conclusion) is\b/i;

function alreadyKept(doc: SharedPaperDocument, message: string): boolean {
  const raw = message.replace(/\s+/g, " ").trim().slice(0, 320);
  const key = normKey(raw);
  const strippedKey = normKey(stripSentenceLeadInLabel(raw));
  return doc.sections.some(
    (s) =>
      s.sentences.some((x) => {
        const k = normKey(x.text);
        return k === key || k === strippedKey;
      }) ||
      (s.notes ?? []).some((n) => {
        if (n.addressed) return false;
        const k = normKey(n.text);
        return k === key || k === strippedKey;
      }),
  );
}

export function finishedPaperSentence(message: string): boolean {
  const text = stripSentenceLeadInLabel(message.replace(/\s+/g, " ").trim().replace(/[*_]+$/, ""));
  if (!completeStudentSentence(text)) return false;
  if (ROUGH_OR_PLAN.test(text)) return false;
  if (PROCESS_TALK.test(text)) return false;
  const pieces = splitSentences(text).map((p) => p.trim()).filter(Boolean);
  if (pieces.length === 0) return false;
  return pieces.every((p) => /[.!”"]$/.test(p) && !p.includes("?"));
}

function keepableLine(message: string): { keep: true } | { keep: false; reason: "question" | "too_short" | "not_a_statement" | "write_request" | "resend_ask" } {
  const text = message.replace(/\s+/g, " ").trim();
  // Asking Pau to write something is said TO her, never the student's own idea, whatever the bookkeeping decided (#477).
  if (isWriteRequest(text)) return { keep: false, reason: "write_request" };
  // Asking to hear earlier content again is said TO her, never the student's own idea (#475).
  if (isResendAsk(text)) return { keep: false, reason: "resend_ask" };
  // #489: talk to the coach about the paper or the process is never an idea note.
  if (isMetaTalk(text)) return { keep: false, reason: "not_a_statement" };
  if (isHedgedIdeaQuestion(text)) return { keep: true };
  if (text.includes("?")) return { keep: false, reason: "question" };
  if (text.split(" ").length < 3) return { keep: false, reason: "too_short" };
  if (NOT_A_STATEMENT.test(text)) return { keep: false, reason: "not_a_statement" };
  return { keep: true };
}

/**
 * Naming the author of an assigned reading starts the reading search only when the student is
 * asking about it. In the continuous chat a plain statement stays in the chat, so the Skeleton captures it (#442).
 */
export function readingNameStartsResearch(input: { message: string; continuous: boolean }): boolean {
  return !(input.continuous && isStudentStatement(input.message));
}

export function planContinuousDocumentOps(input: {
  doc: SharedPaperDocument;
  studentMessage: string;
  payload: ContinuousTurnPayload;
  /** The section the student is working in (the chat's section title or id). */
  sectionHint?: string | null;
  /** Section the student is talking about right now (named by them or announced by Pau); wins over the model's target. */
  focusSectionId?: string | null;
  assignmentRawText?: string | null;
  requiredTitle?: string | null;
  /** The student's earlier messages, so "keep these as sentences" can find the notes that are their own lines (#489). */
  earlierStudentMessages?: string[];
  /** #505: true on the turn where captureAssignmentFromChat captured the student's assignment message. */
  assignmentCapturedThisTurn?: boolean;
}): PlannedContinuousOps {
  const { doc, payload } = input;
  // #489: "For my conclusion, ... . keep these as sentences" carries the student's sentence too. The request part is
  // handled below; the sentence part is saved like any other message instead of being dropped as talk to the coach.
  const keepRequestWithSentence =
    asksToKeepAsSentences(input.studentMessage) && withoutKeepRequest(input.studentMessage).length > 0;
  const studentMessage = keepRequestWithSentence ? withoutKeepRequest(input.studentMessage) : input.studentMessage;
  const studentOps: SharedDocumentOp[] = [];
  const pauOps: SharedDocumentOp[] = [];
  const retiredNoteIds: string[] = [];
  const placedSentences: string[] = [];

  const fromFocus = resolveSectionId(doc, input.focusSectionId ?? "");
  const fromModel = resolveSectionId(doc, payload.targetSectionId);
  const fromHint = resolveSectionId(doc, input.sectionHint ?? "");
  const targetSecId = fromFocus ?? fromModel ?? fromHint ?? doc.sections[0]?.id ?? null;
  const sectionFrom: CaptureDecision["sectionFrom"] = fromFocus ? "focus" : fromModel ? "model" : fromHint ? "hint" : targetSecId ? "first" : "none";
  const decision: CaptureDecision = {
    intent: payload.paragraphIntent,
    finalIntent: payload.paragraphIntent,
    outcome: "dropped",
    reason: "no_intent",
    section: targetSecId,
    sectionFrom,
    words: studentMessage.trim().split(/\s+/).filter(Boolean).length,
    notesInSection: 0,
  };

  // #505 (walk 275): the message that stated the assignment on the turn it was captured is the prompt, not paper prose.
  if (input.assignmentCapturedThisTurn) {
    decision.finalIntent = "none";
    decision.reason = "assignment_captured";
    return {
      studentOps,
      pauOps,
      retiredNoteIds,
      placedSentences,
      nextTitle: null,
      titleActor: null,
      decision,
    };
  }

  // Initialize mutable per-section note maps
  const notesBySection = new Map<string, MutableNote[]>();
  const statusBySection = new Map<string, string>();
  const dirtySections = new Set<string>();
  for (const sec of doc.sections) {
    statusBySection.set(sec.id, sec.status);
    notesBySection.set(
      sec.id,
      sec.notes.map((n) => ({
        id: n.id,
        text: n.text,
        addressed: Boolean(n.addressed),
        ...(n.tone ? { tone: n.tone } : {}),
      })),
    );
  }

  // 1. Apply noteUpdates
  for (const upd of payload.noteUpdates) {
    // A note copied from a write request is the request, not an idea (#477).
    if (isWriteRequest(studentMessage) && isWriteRequest(upd.text)) continue;
    if (isResendAsk(studentMessage) && isResendAsk(upd.text)) continue;
    // #489: a note copied from talk to the coach about the paper or the process is not an idea.
    if (isMetaTalk(studentMessage) && normKey(upd.text) === normKey(studentMessage)) continue;
    if (isMetaTalk(upd.text)) continue;
    const secId = resolveSectionId(doc, upd.sectionId) ?? targetSecId;
    if (!secId) continue;
    const list = notesBySection.get(secId);
    if (!list) continue;
    const secStatus = statusBySection.get(secId) ?? "open";
    const effTone = (n: MutableNote): SharedNoteTone =>
      n.tone ?? (secStatus === "confirmed" ? "direction" : "idea");

    if (upd.action === "add_idea") {
      const clean = upd.text.replace(/\s+/g, " ").trim();
      if (!clean) continue;
      const key = normKey(clean);
      const exists = list.some((n) => !n.addressed && normKey(n.text) === key);
      if (!exists) {
        list.push({ id: nextNoteId(secId, list), text: clean, addressed: false, tone: "idea" });
        dirtySections.add(secId);
      }
      continue;
    }

    if (upd.action === "settle_direction") {
      // The student's note keeps its words. Settling only marks it as their direction; a different text is a new note.
      const clean = upd.text.replace(/\s+/g, " ").trim();
      let matched: MutableNote | null = null;
      if (upd.noteId) {
        for (const item of list) {
          if (item.id === upd.noteId && !item.addressed) {
            matched = item;
            break;
          }
        }
      }
      if (!matched && clean) {
        const key = normKey(clean);
        for (const item of list) {
          if (!item.addressed && normKey(item.text) === key) {
            matched = item;
            break;
          }
        }
      }
      if (matched && (!clean || normKey(clean) === normKey(matched.text))) {
        matched.tone = "direction";
        dirtySections.add(secId);
      } else if (clean) {
        list.push({ id: nextNoteId(secId, list), text: clean, addressed: false, tone: "direction" });
        dirtySections.add(secId);
      }
      continue;
    }

    if (upd.action === "replace_direction") {
      // The new direction is added as a note. Earlier notes stay until the student removes them.
      const clean = upd.text.replace(/\s+/g, " ").trim();
      if (!clean) continue;
      if (!list.some((n) => !n.addressed && normKey(n.text) === normKey(clean))) {
        list.push({ id: nextNoteId(secId, list), text: clean, addressed: false, tone: "direction" });
        dirtySections.add(secId);
      }
    }
  }

  // 2. Early-paragraph / drafting intent handling
  // An unclear line is still the student's thinking: it is kept as an idea note in their words, never dropped (#470).
  let intent = payload.paragraphIntent === "clarify" ? "brainstorm_note" : payload.paragraphIntent;
  // #489: a sentence the bookkeeping marked as one of theirs but did not copy back is still placed, word for word
  // from their message, when the message itself is a complete sentence written for the paper.
  let sentenceText = payload.studentTextToPlace;
  if (
    intent === "paper_sentence" &&
    !payload.studentTextToPlace.trim() &&
    !sentenceText.trim() &&
    completeStudentSentence(studentMessage)
  ) {
    sentenceText = studentMessage.trim();
  }
  if (intent === "paper_sentence" && !extractVerifiedStudentSentence(studentMessage, sentenceText)) {
    intent = "brainstorm_note";
  }
  let skipped: ReturnType<typeof keepableLine> | null = null;
  const askedHerToWrite = isWriteRequest(studentMessage) || isResendAsk(studentMessage) || isMetaTalk(studentMessage);
  if (askedHerToWrite) {
    intent = "none";
    skipped = { keep: false, reason: isWriteRequest(studentMessage) ? "write_request" : "resend_ask" };
  } else if (intent === "none" && !payload.refinedTitle && !payload.titleRequestedByStudent) {
    skipped = keepableLine(studentMessage);
    if (skipped.keep) intent = "brainstorm_note";
  }
  // #489 (second fail): a thesis or other complete sentence the student wrote for the paper was filed as an idea
  // note whenever the bookkeeping called it a rough idea or skipped it. A line that is a complete sentence in their
  // own words, with no sign it is still a rough idea or a plan, is placed as their sentence instead.
  if (
    intent === "brainstorm_note" &&
    payload.paragraphIntent !== "clarify" &&
    !askedHerToWrite &&
    finishedPaperSentence(studentMessage) &&
    // A line already kept as a note or sentence stays where it is; one idea is saved once (#475).
    !alreadyKept(doc, studentMessage)
  ) {
    intent = "paper_sentence";
    sentenceText = studentMessage.trim();
  }
  decision.finalIntent = intent;
  decision.notesInSection = targetSecId ? (notesBySection.get(targetSecId)?.filter((n) => !n.addressed).length ?? 0) : 0;
  if (intent === "brainstorm_note" && targetSecId) {
    const list = notesBySection.get(targetSecId);
    // Only an update that saved some text of its own stands in for the line, in whichever section it went, so one idea
    // is saved once (P3). Settling an older note, or an update with no text, saves nothing new (#470).
    const covering = payload.noteUpdates.filter(
      (u) => (u.action === "add_idea" || u.action === "replace_direction") && u.text.replace(/\s+/g, " ").trim().length > 0,
    );
    if (covering.length > 0) {
      decision.outcome = "covered_by_note_update";
      decision.reason = `${covering[0]!.action}_in_${resolveSectionId(doc, covering[0]!.sectionId) ?? targetSecId}`;
    } else if (list) {
      const snippet = studentMessage.replace(/\s+/g, " ").trim().slice(0, 320);
      let elsewhere: string | null = null;
      for (const [secId, notes] of notesBySection) {
        if (notes.some((n) => !n.addressed && normKey(n.text) === normKey(snippet))) {
          elsewhere = secId;
          break;
        }
      }
      if (!snippet) {
        decision.reason = "empty";
      } else if (elsewhere) {
        decision.outcome = "already_saved";
        decision.reason = elsewhere === targetSecId ? "same_note_in_section" : `same_note_in_${elsewhere}`;
      } else if (doc.sections.some((x) => x.sentences.some((y) => normKey(y.text) === normKey(snippet)))) {
        decision.outcome = "already_saved";
        decision.reason = "same_sentence_in_paper";
      } else {
        list.push({ id: nextNoteId(targetSecId, list), text: snippet, addressed: false, tone: "idea" });
        dirtySections.add(targetSecId);
        decision.outcome = "note_added";
        decision.reason = payload.paragraphIntent === "none" ? "kept_skipped_line" : payload.paragraphIntent === "paper_sentence" ? "sentence_not_verified" : "intent_note";
      }
    } else {
      decision.reason = "no_notes_list";
    }
  } else if (intent === "paper_sentence" && targetSecId) {
    const verified = extractVerifiedStudentSentence(studentMessage, sentenceText);
    if (verified) {
      const strippedVerified = stripSentenceLeadInLabel(verified);
      const sec = doc.sections.filter((s) => s.id === targetSecId)[0];
      if (sec) {
        const existingNorm = new Set(sec.sentences.map((s) => normKey(s.text)));
        const pieces = splitSentences(strippedVerified).filter((s) => s.trim().length > 0);
        const toInsert = pieces.length > 0 ? pieces : [strippedVerified];
        const linkedIdeas: string[] = [];
        let offset = 0;
        for (const piece of toInsert) {
          const cleanPiece = stripSentenceLeadInLabel(piece.replace(/\s+/g, " ").trim());
          if (!cleanPiece || existingNorm.has(normKey(cleanPiece))) continue;
          existingNorm.add(normKey(cleanPiece));
          studentOps.push({
            type: "insert_sentence",
            sectionId: targetSecId,
            insertAt: sec.sentences.length + offset,
            text: cleanPiece,
            ...(linkedIdeas.length > 0 ? { sourceIdeaIds: [...linkedIdeas] } : {}),
          });
          placedSentences.push(cleanPiece);
          offset += 1;
        }
        decision.outcome = offset > 0 ? "sentence_placed" : "already_saved";
        decision.reason = offset > 0 ? "verified_sentence" : "same_sentence_in_section";
      }
    }
  } else if (intent === "none") {
    decision.reason = skipped && !skipped.keep ? skipped.reason : payload.refinedTitle || payload.titleRequestedByStudent ? "title_request" : "none";
  } else if (!targetSecId) {
    decision.reason = "no_target_section";
  }

  // #489: "Keep these as sentences": idea notes the student wrote as sentences become their sentences, in the
  // section where they were saved, and the note is retired. Notes the bookkeeping named win; otherwise the notes
  // that are the student's own earlier messages, word for word, are used.
  if (asksToKeepAsSentences(input.studentMessage)) {
    const named = new Set(payload.placeNotesAsSentences ?? []);
    const earlier = new Set(
      (input.earlierStudentMessages ?? []).map((m) => normKey(m)).filter(Boolean),
    );
    for (const sec of doc.sections) {
      const list = notesBySection.get(sec.id);
      if (!list) continue;
      const existingNorm = new Set(sec.sentences.map((x) => normKey(x.text)));
      let offset = 0;
      const retire = new Set<string>();
      for (const note of list) {
        if (note.addressed) continue;
        const text = note.text.replace(/\s+/g, " ").trim();
        const chosen = named.size > 0 ? named.has(note.id) : earlier.has(normKey(text)) || earlier.has(normKey(text.replace(/[.!]$/, "")));
        if (!chosen || !/[.!”"]$/.test(text) || isMetaTalk(text)) continue;
        retire.add(note.id);
        const cleanText = stripSentenceLeadInLabel(text);
        if (existingNorm.has(normKey(cleanText))) continue;
        existingNorm.add(normKey(cleanText));
        studentOps.push({ type: "insert_sentence", sectionId: sec.id, insertAt: sec.sentences.length + offset, text: cleanText, sourceIdeaIds: [note.id] });
        placedSentences.push(cleanText);
        offset += 1;
      }
      if (retire.size > 0) {
        for (const note of list) if (retire.has(note.id)) note.addressed = true;
        dirtySections.add(sec.id);
        decision.outcome = "sentence_placed";
        decision.reason = "notes_kept_as_sentences";
      }
    }
  }

  // #489 (walk 270): a line placed as a sentence was also saved as an idea note in the same turn, so it showed
  // twice. A note that is word for word a sentence now in its section, or one placed this turn, is retired.
  {
    const placed = new Set(placedSentences.map((t) => normKey(t)));
    const placedTargets = new Set(
      studentOps.filter((op) => op.type === "insert_sentence").map((op) => (op as { sectionId: string }).sectionId),
    );
    for (const sec of doc.sections) {
      const list = notesBySection.get(sec.id);
      if (!list) continue;
      const sentenceKeys = new Set(sec.sentences.map((x) => normKey(x.text)));
      for (const op of studentOps) {
        if (op.type === "insert_sentence" && (op as { sectionId: string }).sectionId === sec.id) {
          sentenceKeys.add(normKey((op as { text: string }).text));
        }
      }
      let changed = false;
      for (const note of list) {
        if (note.addressed) continue;
        const key = normKey(note.text);
        const strippedKey = normKey(stripSentenceLeadInLabel(note.text));
        if (!key) continue;
        if (
          sentenceKeys.has(key) ||
          sentenceKeys.has(strippedKey) ||
          (placedTargets.has(sec.id) && (placed.has(key) || placed.has(strippedKey)))
        ) {
          note.addressed = true;
          changed = true;
        }
      }
      if (changed) dirtySections.add(sec.id);
    }
  }

  for (const secId of dirtySections) {
    const notes = notesBySection.get(secId);
    if (!notes) continue;
    pauOps.push({
      type: "set_section_notes",
      sectionId: secId,
      notes: notes.map((n) => ({
        id: n.id,
        text: n.text,
        addressed: n.addressed,
        ...(n.tone ? { tone: n.tone } : {}),
      })),
    });
  }

  // 3. Title refinement respecting requiredTitle and titleUpdatedBy === "student"
  let nextTitle: string | null = null;
  let titleActor: DocumentActor | null = null;
  const requiredTitle = input.requiredTitle ?? extractRequiredTitle(input.assignmentRawText);
  const candidateTitle = payload.refinedTitle
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[“"']|[”"']$/g, "")
    .trim();

  if (
    !requiredTitle &&
    candidateTitle.length >= 2 &&
    candidateTitle.length <= 110 &&
    candidateTitle !== (doc.title ?? "").trim() &&
    assertCoachingOnly(candidateTitle).ok
  ) {
    const studentOwnsTitle = doc.titleUpdatedBy === "student";
    if (!studentOwnsTitle) {
      pauOps.push({ type: "set_title", title: candidateTitle });
      nextTitle = candidateTitle;
      titleActor = "pau";
    } else if (payload.titleRequestedByStudent) {
      studentOps.push({ type: "set_title", title: candidateTitle });
      nextTitle = candidateTitle;
      titleActor = "student";
    }
  }

  return {
    studentOps,
    pauOps,
    retiredNoteIds,
    placedSentences,
    nextTitle,
    titleActor,
    decision,
  };
}

/** Last question sentence in a Pau reply ("" when none). */
export function lastQuestionOf(text: string): string {
  return (text.match(/[^.!?\n]*\?/g) ?? []).map((x) => x.trim()).filter(Boolean).at(-1) ?? "";
}
