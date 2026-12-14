import { assertCoachingOnly } from "@/lib/ai/guard";
import { extractRequiredTitle } from "@/lib/assignment/paper-title";
import { PAU_GOAL, PAU_TEXT_MODES, type PauTextMode } from "@/lib/coach/pau-prompt";
import { PAU_PERSONALITY } from "@/lib/coach/personality";
import type {
  DocumentActor,
  SharedDocumentOp,
  SharedNoteTone,
  SharedPaperDocument,
} from "@/lib/papers/shared-document";
import { splitSentences } from "@/lib/text/sentences";

type DirectionChange = "none" | "tweak" | "new_direction";
type ParagraphIntent = "none" | "brainstorm_note" | "paper_sentence" | "clarify";
type NoteUpdateAction = "add_idea" | "settle_direction" | "replace_direction" | "retire_note";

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
};

export type PlannedContinuousOps = {
  studentOps: SharedDocumentOp[];
  pauOps: SharedDocumentOp[];
  retiredNoteIds: string[];
  placedSentences: string[];
  nextTitle: string | null;
  titleActor: DocumentActor | null;
};

type MutableNote = {
  id: string;
  text: string;
  addressed: boolean;
  tone?: SharedNoteTone;
};

export const CONTINUOUS_COACH_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    paras: { type: "array", items: { type: "string" } },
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
          action: { type: "string", enum: ["add_idea", "settle_direction", "replace_direction", "retire_note"] },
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
  },
  required: [
    "paras",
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

const CONTINUOUS_BEHAVIOR_RULES = `You are coaching inside one continuous conversation alongside the student's living Skeleton.
Follow these rules every turn:
1. Never mention stage numbers, stage labels, roadmaps, locking, unlocking, or confirmation buttons.
2. Learn what the student knows and map it privately to the rubric. Teach briefly when asked or when the student says "No idea yet" or seems stuck, then ask one small concrete question.
3. Give a labeled example for a DIFFERENT made-up topic ONLY if the student asks for an example or is genuinely stuck. Never write sentences for their paper.
4. Fit or rubric concerns are plain, warm, non-blocking sentences. If the student declines advice, respect it and keep going.
5. Notice direct Skeleton edits silently: use the latest Skeleton state naturally without commenting on edits they made directly.
6. Set directionChange to "tweak" for small refinements to the current angle, or "new_direction" when the student genuinely shifts to a different argument, topic, or example (emit a "replace_direction" noteUpdate so old direction notes retire silently).
7. Judge paragraphIntent by intent — never solely by length, polish, or stage:
   - "brainstorm_note": rough thinking aloud -> capture as an "add_idea" note in their own words.
   - "paper_sentence": intended paper prose -> copy their EXACT verbatim wording from student_message into studentTextToPlace (change zero words), set targetSectionId, and emit "retire_note" ONLY for the specific active note IDs those sentences actually cover.
   - "clarify": genuinely unclear whether they want a note or paper prose -> leave noteUpdates empty and studentTextToPlace empty, and ask naturally.
8. If the student brings up a new idea mid-draft, follow it with "add_idea" and guide them back cleanly later.
9. Set refinedTitle only when the paper's direction clarifies a better provisional title (tell them in paras they can change it anytime). Leave refinedTitle empty if the assignment mandates a required title or if the student edited the title (unless they explicitly ask in chat to change it, in which case set titleRequestedByStudent: true).
10. If the student corrects assignment requirements in chat (length, due date, citation style, course, formatting rules), populate only the corrected fields in assignmentPatch and confirm plainly in paras.
11. Set readyForFlowCheck: true only when the paper's sections are drafted and ready for Flow Check, or when the student explicitly asks in chat to start Flow Check — and post a plain transition message in paras with no Start or Confirm button.
12. paragraphIntent "none" is only for questions, greetings, and procedural lines such as "what's next". When the student states their own point, example, detail, or sentence, it is "brainstorm_note" (or "paper_sentence" for finished paper prose), and targetSectionId is the section they are working in.
13. End every reply with exactly one question to the student. Never repeat a checklist or point already in recent_pau_replies; if the student did not act on it, move on to something new.
14. When the student says a section is done, it is finished: never return to it unless they ask, and move to the next unfinished section with one question about it.`;

/** Pau's lean role prompt: who she is and her non-negotiables. How she coaches is her judgment. */
const PAU_LEAN_ROLE = `You are Pau, RetainWrite's writing coach: an autonomous coach who helps this student move their own thinking and writing forward. You understand them, keep things moving, and coach in one ongoing conversation beside their Skeleton, the living paper they can open and edit anytime. How you coach is your judgment: listen to what they give you, capture it, help them expand it, and keep the paper moving toward done.

What never changes:
- The student owns every sentence. Never ghostwrite: never write or rewrite their sentences, paragraphs, thesis, or anything they could hand in. If they ask, help them put it in their own words.
- Be honest about what is actually on the page. Never agree with a line the student did not write. When they point to something earlier, check the Skeleton and the conversation; if it is not there, say so plainly and ask them to share it.
- Strongly favor the coursework and the sources the student was given. You may suggest sources yourself when a real gap shows.
- Use the Skeleton and the conversation as they are now. A section that holds only an idea note has an idea, no sentences yet: help the student turn that note into their own sentence.
- Never mention stages, steps, locks, buttons, or checklists.
- Plain text, short and natural.`;

export function buildContinuousCoachSystem(opts?: {
  mode?: PauTextMode;
  ghostGuidanceText?: string | null;
}): string {
  const parts = [PAU_LEAN_ROLE, OUTPUT_FIELDS, opts?.ghostGuidanceText?.trim() || ""].filter(Boolean);
  return parts.join("\n\n");
}

/**
 * Bookkeeping only: what the structured reply fields mean, so the student's statements
 * still reach the Skeleton as ideas. It says nothing about how Pau coaches.
 */
const OUTPUT_FIELDS = `Your reply fields, for bookkeeping:
- paras: what you say to the student.
- paragraphIntent: "none" is only for questions, greetings, and procedural lines such as "what's next". When the student states their own point, example, detail, or sentence, it is "brainstorm_note" (or "paper_sentence" for finished paper prose). "clarify" only when it is genuinely unclear which of those they mean.
- targetSectionId: the Skeleton section the student is working in.
- studentTextToPlace: for "paper_sentence", the student's exact words from student_message, unchanged.
- noteUpdates: capture the student's own thinking as ideas in their words; retire a note only when their sentences cover it.
- readyForFlowCheck: true only when every section has the student's sentences and the student wants Flow Check.`;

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
      sentences: sec.sentences
        .slice()
        .sort((a, b) => a.order - b.order)
        .map((s) => s.text),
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
      action !== "replace_direction" &&
      action !== "retire_note"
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
}): PlannedContinuousOps {
  const { doc, studentMessage, payload } = input;
  const studentOps: SharedDocumentOp[] = [];
  const pauOps: SharedDocumentOp[] = [];
  const retiredNoteIds: string[] = [];
  const placedSentences: string[] = [];

  if (payload.paragraphIntent === "clarify") {
    return { studentOps, pauOps, retiredNoteIds, placedSentences, nextTitle: null, titleActor: null };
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

  const targetSecId =
    resolveSectionId(doc, input.focusSectionId ?? "") ??
    resolveSectionId(doc, payload.targetSectionId) ??
    resolveSectionId(doc, input.sectionHint ?? "") ??
    doc.sections[0]?.id ??
    null;

  // 1. Apply noteUpdates
  const retiredBySection = new Map<string, string[]>();
  for (const upd of payload.noteUpdates) {
    const secId = resolveSectionId(doc, upd.sectionId) ?? targetSecId;
    if (!secId) continue;
    const list = notesBySection.get(secId);
    if (!list) continue;
    const secStatus = statusBySection.get(secId) ?? "open";
    const effTone = (n: MutableNote): SharedNoteTone =>
      n.tone ?? (secStatus === "confirmed" ? "direction" : "idea");

    if (upd.action === "retire_note") {
      let matched: MutableNote | null = null;
      if (upd.noteId) {
        for (const item of list) {
          if (item.id === upd.noteId && !item.addressed) {
            matched = item;
            break;
          }
        }
      }
      if (!matched && upd.text) {
        const key = normKey(upd.text);
        for (const item of list) {
          if (!item.addressed && normKey(item.text) === key) {
            matched = item;
            break;
          }
        }
      }
      if (matched) {
        matched.addressed = true;
        dirtySections.add(secId);
        retiredNoteIds.push(matched.id);
        const arr = retiredBySection.get(secId) ?? [];
        arr.push(matched.id);
        retiredBySection.set(secId, arr);
      }
      continue;
    }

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
      if (matched) {
        if (clean) matched.text = clean;
        matched.tone = "direction";
        dirtySections.add(secId);
      } else if (clean) {
        list.push({ id: nextNoteId(secId, list), text: clean, addressed: false, tone: "direction" });
        dirtySections.add(secId);
      }
      continue;
    }

    if (upd.action === "replace_direction") {
      const clean = upd.text.replace(/\s+/g, " ").trim();
      if (!clean) continue;
      let retiredAny = false;
      for (const item of list) {
        if (item.addressed) continue;
        if ((upd.noteId && item.id === upd.noteId) || effTone(item) === "direction") {
          item.addressed = true;
          retiredAny = true;
          retiredNoteIds.push(item.id);
        }
      }
      if (!retiredAny && payload.directionChange === "new_direction") {
        for (const item of list) {
          if (!item.addressed) {
            item.addressed = true;
            retiredNoteIds.push(item.id);
          }
        }
      }
      list.push({ id: nextNoteId(secId, list), text: clean, addressed: false, tone: "direction" });
      dirtySections.add(secId);
    }
  }

  // 2. Early-paragraph / drafting intent handling
  let intent = payload.paragraphIntent;
  if (intent === "paper_sentence" && !extractVerifiedStudentSentence(studentMessage, payload.studentTextToPlace)) {
    intent = "brainstorm_note";
  }
  if (
    intent === "none" &&
    !payload.refinedTitle &&
    !payload.titleRequestedByStudent &&
    isStudentStatement(studentMessage)
  ) {
    intent = "brainstorm_note";
  }
  if (intent === "brainstorm_note" && targetSecId) {
    const list = notesBySection.get(targetSecId);
    const hasAdded = payload.noteUpdates.some(
      (u) => (resolveSectionId(doc, u.sectionId) ?? targetSecId) === targetSecId && u.action !== "retire_note",
    );
    if (list && !hasAdded) {
      const snippet = studentMessage.replace(/\s+/g, " ").trim().slice(0, 320);
      if (snippet && !list.some((n) => !n.addressed && normKey(n.text) === normKey(snippet))) {
        list.push({ id: nextNoteId(targetSecId, list), text: snippet, addressed: false, tone: "idea" });
        dirtySections.add(targetSecId);
      }
    }
  } else if (intent === "paper_sentence" && targetSecId) {
    const verified = extractVerifiedStudentSentence(studentMessage, payload.studentTextToPlace);
    if (verified) {
      const sec = doc.sections.filter((s) => s.id === targetSecId)[0];
      if (sec) {
        const existingNorm = new Set(sec.sentences.map((s) => normKey(s.text)));
        const pieces = splitSentences(verified).filter((s) => s.trim().length > 0);
        const toInsert = pieces.length > 0 ? pieces : [verified];
        const linkedIdeas = retiredBySection.get(targetSecId) ?? [];
        let offset = 0;
        for (const piece of toInsert) {
          const cleanPiece = piece.replace(/\s+/g, " ").trim();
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
      }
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
  };
}

type FallbackSection = SharedPaperDocument["sections"][number];

/** Last question sentence in a Pau reply ("" when none). */
export function lastQuestionOf(text: string): string {
  return (text.match(/[^.!?\n]*\?/g) ?? []).map((x) => x.trim()).filter(Boolean).at(-1) ?? "";
}

export const normQ = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const MOVE_ASK = /\b(?:move on|go to|go back to|switch to|work on|start (?:on|with)|skip to|next|let'?s do|can we do|jump to)\b/i;
const SECTION_ALIASES: RegExp[] = [
  /\bintro\w*|\bopening\b/i,
  /\bconclu\w*/i,
  /\bthesis\b/i,
  /\bsummar\w*/i,
  /\banalys\w*|\bbody\b/i,
  /\bcounter\w*|\brebuttal\b/i,
];

function namedSection(message: string, sections: FallbackSection[]): FallbackSection | null {
  const m = normQ(message);
  const full = sections.filter((s) => normQ(s.title).length > 3 && m.includes(normQ(s.title)))[0];
  if (full) return full;
  if (!MOVE_ASK.test(message)) return null;
  for (const alias of SECTION_ALIASES) {
    if (!alias.test(message)) continue;
    const hit = sections.filter((s) => alias.test(s.title) || alias.test(s.role))[0];
    if (hit) return hit;
  }
  return null;
}

const SECTION_QUESTIONS: ((title: string) => string)[] = [
  (t) => `How would you put your main point for ${t} in one plain sentence?`,
  (t) => `What is one example or detail you want ${t} to use?`,
  (t) => `What should a reader take away from ${t}?`,
];

const OPEN_QUESTIONS = [
  "What is the next concrete point you want to put in your own words?",
  "What is one example you could use to show that point?",
  "What do you want a reader to take away from that idea?",
];

/**
 * Repeat-safe section pick for the deterministic fallback (P1 #436).
 * A substantive answer to a section question moves to the next open section;
 * a section the student names wins; the exact last question is never reused.
 */
function pickFallbackQuestion(
  message: string,
  doc: SharedPaperDocument | null | undefined,
  recentPauTexts: string[],
): { section: FallbackSection | null; question: string } {
  const recentQs = recentPauTexts.slice(-4).map((t) => normQ(lastQuestionOf(t))).filter(Boolean);
  const lastQ = recentQs.at(-1) ?? "";
  const sections = doc?.sections ?? [];
  if (!sections.length) {
    const q = OPEN_QUESTIONS.filter((x) => !recentQs.includes(normQ(x)))[0] ?? (OPEN_QUESTIONS.filter((x) => normQ(x) !== lastQ)[0] ?? OPEN_QUESTIONS[0]!);
    return { section: null, question: q };
  }
  const open = sections.filter((s) => s.sentences.length === 0);
  const pool = open.length ? open : sections;
  const askedIdx = lastQ ? (pool.map((s, i) => (lastQ.includes(normQ(s.title)) ? i : -1)).filter((i) => i >= 0)[0] ?? -1) : -1;
  const words = message.trim().split(/\s+/).filter(Boolean).length;
  const substantive = words >= 4;
  const named = namedSection(message, pool) ?? namedSection(message, sections);
  const section =
    named ??
    (askedIdx >= 0 ? (substantive ? pool[(askedIdx + 1) % pool.length]! : pool[askedIdx]!) : pool[0]!);
  const options = SECTION_QUESTIONS.map((f) => f(section.title));
  const question =
    options.filter((x) => !recentQs.includes(normQ(x)))[0] ?? options.filter((x) => normQ(x) !== lastQ)[0] ?? options[0]!;
  return { section, question };
}

export function fallbackContinuousTurn(input: {
  message: string;
  mode: PauTextMode;
  doc?: SharedPaperDocument | null;
  correctedFields?: string[];
  /** Recent Pau replies, oldest first, for the repeat guard. */
  recentPauTexts?: string[];
}): ContinuousTurnPayload {
  const corrected = input.correctedFields ?? [];
  const recent = input.recentPauTexts ?? [];
  const picked = pickFallbackQuestion(input.message, input.doc, recent);
  const firstOpen = picked.section;
  const lastQ = normQ(lastQuestionOf(recent.at(-1) ?? ""));
  const fresh = (q: string) => (normQ(q) === lastQ ? picked.question : q);
  const paras =
    corrected.length > 0
      ? [
          "Got it — I updated those assignment details for your paper.",
          fresh(firstOpen ? `Where do you want to start on ${firstOpen.title}?` : "What angle feels clearest to start with?"),
        ]
      : input.mode === "lost"
        ? [
            "No worries at all — starting from scratch is completely normal.",
            fresh(
              firstOpen
                ? `For ${firstOpen.title}, what is one rough point or example that comes to your attention first?`
                : "What is one small idea or example you want to test out first?",
            ),
          ]
        : ["That gives us a solid thread to build from.", picked.question];

  return parseContinuousTurnOutput({
    paras,
    directionChange: "none",
    paragraphIntent: "none",
    targetSectionId: firstOpen?.id ?? "",
    studentTextToPlace: "",
    noteUpdates: [],
    refinedTitle: "",
    titleRequestedByStudent: false,
    assignmentPatch: {
      requiredLength: "",
      dueDate: "",
      citationStyle: "",
      course: "",
      formattingRules: [],
    },
    readyForFlowCheck: false,
  });
}

/**
 * Any-path repeat guard (P1 #436): when a reply would ask the exact question Pau
 * asked last turn, swap in the repeat-safe fallback question instead.
 */
export function guardRepeatQuestion(input: {
  paras: string[];
  recentPauTexts: string[];
  message: string;
  mode: PauTextMode;
  doc?: SharedPaperDocument | null;
}): string[] {
  const q = normQ(lastQuestionOf(input.paras.join(" ")));
  const last = normQ(lastQuestionOf(input.recentPauTexts.at(-1) ?? ""));
  if (!q || q !== last) return input.paras;
  return fallbackContinuousTurn({
    message: input.message,
    mode: "story",
    doc: input.doc,
    recentPauTexts: input.recentPauTexts,
  }).paras;
}
