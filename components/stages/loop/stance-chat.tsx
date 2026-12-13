"use client";

import { sectionInSentence } from "@/lib/copy/name-case";
import type { MaterialSummary } from "@/lib/stage1/paper-context";
import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent, type ReactNode } from "react";
import { withoutClosingQuestion } from "@/lib/copy/sentences";
import { DsButton } from "@/components/ui/ds-button";
import { ComposerDock, PauPauGroup, PickedChip, ScrollToNewest, StudentBubble } from "@/components/stages/stage1/chat-bubbles";
import { FocusOpener, useFocusReturn } from "@/components/stages/stage1/welcome-back";
import type { LoopLine, PastLine } from "@/lib/chat/turn-recorder";
import type { SkeletonWords } from "@/lib/skeleton/sections";
import { openSkeleton } from "@/lib/skeleton/live";
import type { SkeletonView } from "@/lib/skeleton/shape";
import { ChatComposer } from "@/components/stages/stage1/chat-composer";
import { ChatHeader, ReplayButton, SpeakNew, useStopSpeechOnUnmount } from "@/components/stages/stage1/voice";
import { asHeading } from "@/lib/copy/topic-phrase";
import { dsCaption, dsEyebrow, dsLink } from "@/lib/ds/classes";
import type { PreparedLead } from "@/lib/coaching/leadBatch";
import { LeadBatchView } from "@/components/coaching/lead-batch";
import { keepLogicWarningCard } from "@/lib/coaching/probeLogic";
import { SourceSummaryCardView } from "@/components/coaching/source-summary-card";
import { capitalizeJobLead, finishJobSentence, sectionPlace, type SectionPlace } from "@/lib/stage1/assignment-sections";
import type { SourceSummaryCard } from "@/lib/coaching/sourceSummary";
import {
  LOGIC_ALERT_LABEL,
  LOGIC_MODERATE_TITLE,
  LOGIC_PASS,
  LOGIC_WRITER,
  LOGIC_CONTINUE,
  LOGIC_STRONG_DETAIL,
  LOGIC_STRONG_HEADLINE,
  LOGIC_TWEAK,
  LOGIC_YES,
  looksLikeLogicClaim,
} from "@/lib/coaching/logicCheck";
import { oneQuipParas, quipFor } from "@/lib/coach/quips";
import { isVagueNote } from "@/lib/coach/answer";
import { hedgedVagueNote, keptIdeas, studentNoteRoute } from "@/lib/coaching/thin";
import { explicitLeadAsk, idkFollowUp, leadOfferReply } from "@/lib/coaching/leadOffer";
import { recapChoice, recapScreenLines, type StoredLesson } from "@/lib/coaching/sectionRecap";
import { entriesFromTranscript, mergeChatLog, sectionConfirmPaste, sectionLogicCards, settleLogicCards, type ChatLogEntry, type PasteOffer } from "@/lib/coaching/chat-log";
import { ChatLog } from "@/components/stages/chat-log";
import { dropBarePraise, mayNeedLookup, sectionPurpose } from "@/lib/stage1/paper-context";
import { visibleSourceLead } from "@/lib/coaching/exampleLeads";
import { LESSON_PROBE_OPENER, MEMORY_CONFIRM, MEMORY_PROBE_OPENER } from "@/lib/coaching/memoryPath";
import { MEMORY_TRIGGER_INTRO, SCRIPTED_MEMORY_FOLLOW_UP, type MemoryTrigger } from "@/lib/coaching/memoryTriggers";
import { KNOW_THIS_ONE, SOMETHING_ELSE, TEACH_FOOTER, teachRequest, type TeachCard } from "@/lib/coaching/teach";
import { nextOpenSection } from "@/lib/stages/resume-section";
import { alertClaimQuote } from "@/lib/coaching/skeletonRow";
import { wordCount } from "@/lib/utils";
import { asideFollowUp, directionAsk, jobTeachAsk, pickedTeachOption, unsureReply, type IntentTurn, type StanceIntent } from "@/lib/stages/stance-intent";
import type { SaveStatusValue as DraftSaveStatus } from "@/lib/papers/use-draft-save";
import type { SpeakItem } from "@/lib/voice/speech";
import { sectionLabel, type PaperWelcomeStage, type WelcomeFill } from "@/lib/coach/welcome-back";
import { RealtimeControls, useRealtimeCall, useRealtimeFlag } from "@/components/stages/loop/realtime-voice";
import { LiveTurns } from "@/components/stages/loop/live-turns";

export type StanceTurnStep =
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

const SHOW_MORE_LEADS = "Show me 3–5 more";
const SWAP_ASK = "Want me to swap that in?";

function storedSectionJob(section: { needs?: string | null; job?: string | null }): string {
  return finishJobSentence(capitalizeJobLead(section.needs ?? section.job ?? ""));
}

function sectionStepLabel(slot: number, count: number, title: string, job: string | null | undefined): string {
  const name = title.replace(/\s+/g, " ").trim() || "This section";
  const line = finishJobSentence(capitalizeJobLead(job ?? ""));
  const head = `Section ${slot + 1} of ${count} · ${name}`;
  if (!line || line.toLowerCase() === name.toLowerCase()) return head;
  return `${head}: ${line}`;
}

function sectionTeachLine(title: string, place?: SectionPlace | null): string {
  if (place === "first") return "The introduction hooks your reader and tells them what you'll argue.";
  if (place === "last") return "The conclusion pulls it together: why your point matters, without just repeating it.";
  if (place === "middle") return "This part develops one piece of your argument and the example that shows it.";
  const t = title.replace(/\s+/g, " ").trim() || "this section";
  if (/^body\s*\d/i.test(t)) return `Your ${t} is where you develop one main example and the evidence that shows it.`;
  const purpose = sectionPurpose(t);
  if (purpose !== "Each section has one job in your paper; this is where you work out yours.") return purpose;
  return "This part develops one piece of your argument and the example that shows it.";
}

function confirmMovingForwardPrompt(leader: string | null | undefined, style: string | null | undefined): string {
  const who = (leader ?? "").trim();
  const how = (style ?? "").trim();
  if (who && how) return `Are you comfortable moving forward with ${who} and ${how}?`;
  if (who) return `Are you comfortable moving forward with ${who}?`;
  if (how) return `Are you comfortable moving forward with ${how}?`;
  return "Are you comfortable moving forward with this?";
}

function noteReadBack(note: string): string {
  const idea = note.replace(/\s+/g, " ").trim();
  const ask = confirmMovingForwardPrompt(null, null);
  return idea ? `Your note: ${idea} ${ask}` : ask;
}

const SPOKEN_YES_WORDS = new Set(
  "yes yeah yep yup ya sure ok okay alright lock it in looks sounds good great perfect lets let's go ahead do please that that's thats is right correct ready one i'm im happy with".split(" "),
);
const SPOKEN_YES_CORE = /\b(yes|yeah|yep|yup|sure|ok(ay)?|alright|lock it in|looks good|sounds good|let'?s go|go ahead|do it|perfect)\b/;
const SPOKEN_NO = /\b(no|not|don'?t|nope|wait|but|change|instead|actually|hold|stop|never)\b/;

function isSpokenYes(text: string): boolean {
  const t = text.toLowerCase().replace(/[\u2019]/g, "'").replace(/[^a-z' ]+/g, " ").replace(/\b(um+|uh+|so|like)\b/g, " ").trim();
  if (!t || SPOKEN_NO.test(t)) return false;
  const words = t.split(/\s+/);
  if (words.length > 8) return false;
  return words.every((w) => SPOKEN_YES_WORDS.has(w)) && SPOKEN_YES_CORE.test(t);
}

function isPlainYes(text: string): boolean {
  return /^(y(es|ep|eah|up)?|sure|ok(ay)?|lock it in|looks good|sounds good|let'?s go|check it|go ahead|do it)[.!\s]*$/i.test(text.trim());
}

const REPLACE_CUES: RegExp[] = [
  /^(?:(?:ok(?:ay)?|no|wait|hmm+|um+|uh+|so|actually)[,.!\s]+)*(?:can you |could you |please |let'?s |i want to |i'?d like to )?(?:change|switch|update|replace|swap|make) (?:it|that|this|my (?:note|point|idea|claim|answer)|the (?:note|point|idea|claim))(?: (?:to|with|for|into|so it says|so it'?s))[:,]?\s+(.+)$/i,
  /^(?:(?:ok(?:ay)?|no|wait|hmm+|um+|uh+|so)[,.!\s]+)*actually,?\s+(?:my (?:real |main )?(?:point|idea|claim|note|answer) is|what i (?:mean|meant|want to say) is|i (?:mean|meant))(?: that)?[:,]?\s+(.+)$/i,
  /^(?:(?:ok(?:ay)?|no|wait|so)[,.!\s]+)*(?:my (?:real |new )?(?:point|note|claim) (?:should be|is now)|instead,? (?:say|put|use|make it))[:,]?\s+(.+)$/i,
];

function replacementText(text: string): string | null {
  const t = text.trim().replace(/[\u2019]/g, "'");
  for (const re of REPLACE_CUES) {
    const m = t.match(re);
    const note = m?.[1]?.trim().replace(/^["“]|["”]$/g, "").trim();
    if (note && note.split(/\s+/).length >= 3) return note.charAt(0).toUpperCase() + note.slice(1);
  }
  return null;
}

function isSwapYes(text: string): boolean {
  if (isPlainYes(text)) return true;
  return /^(?:(?:y(?:es|ep|eah|up)?|sure|ok(?:ay)?|please)[,.!\s]*)*(?:please|swap it(?: in)?|do it|go ahead|use (?:that|it|the new one)|change it|yes please)?[.!\s]*$/i.test(text.trim()) && /\S/.test(text) && !/\b(no|not|don'?t|keep)\b/i.test(text);
}

function isSwapNo(text: string): boolean {
  return /^(?:no|nope|nah|never ?mind|keep (?:it|the (?:old|first|saved) one|my (?:old |first )?note)|leave it|don'?t)\b/i.test(text.trim());
}

function discussionLine(seed: number): string {
  const lines = [
    "Your saved note stays as it is. If you want it changed, say “change it to…” and I'll check with you first.",
    "I haven't changed your note. Say “change it to…” if you want that in instead.",
    "Your note is still the one above; tell me “change it to…” to swap it.",
  ];
  return lines[Math.abs(seed) % lines.length]!;
}

function substantiveNote(text: string): boolean {
  const t = (text ?? "").replace(/\s+/g, " ").trim();
  if (!t || /\?\s*$/.test(t)) return false;
  if (isPlainYes(t) || isSwapNo(t) || replacementText(t)) return false;
  if (/^(no|nope|nah|ok(?:ay)?|sure|thanks?|cool|idk|i don'?t know)\b[\s.!,]*$/i.test(t)) return false;
  return t.split(" ").filter((w) => /[a-z]/i.test(w)).length >= 8;
}


/** Typing pause before the intent check starts early. */
export const INTENT_WARM_MS = 600;

/**
 * Typed-send latency (QA 8:08 PM): when typing pauses, start the intent check
 * for those exact words so Send usually finds it already answered.
 */
export function IntentWarm(props: { idea: string; ask: string; classify: (text: string, ask: string) => Promise<unknown> }) {
  const { idea, ask, classify } = props;
  const classifyRef = useRef(classify);
  useEffect(() => {
    classifyRef.current = classify;
  });
  useEffect(() => {
    const text = idea.trim();
    if (wordCount(text) < 2) return;
    const timer = setTimeout(() => void classifyRef.current(text, ask), INTENT_WARM_MS);
    return () => clearTimeout(timer);
  }, [idea, ask]);
  return null;
}
export type LogicChoice = "yes" | "tweak" | "keep" | "adjust" | "new_angle" | "revise" | "reframe" | "continued";

export type StanceSectionView = {
  key: string;
  title: string;
  needs: string;
  mode: "lesson" | "memory";
  kind?: string;
  status: string;
  leadOffer?: "open" | "accepted" | "declined" | null;
  concept: string | null;
  teachAspect: string | null;
  chosenLead: string | null;
  ideas?: string[];
  continued?: boolean;
  logic: {
    result: {
      tier: "pass" | "moderate" | "strong";
      basis?: string;
      reason?: string;
      studentClaimRef?: { quote?: string } | null;
      citedTerm?: { quote?: string } | null;
      alternativeAngles: { question: string }[];
    };
  } | null;
  logicAlert?: { text: string; anchorId: string } | null;
  recap?: "ask" | "deeper" | "done" | null;
  taught?: StoredLesson | null;
  rubricRef?: string | null;
};

export type StanceHandlers = {
  teachAspect: (aspect: string, lines: LoopLine[]) => void;
  /** A teach-me request. A known concept opens that card. Otherwise the job teach. Never saved as a note. */
  teachAsk?: (lines: LoopLine[], concept: string | null) => void;
  teachSkip: (lines: LoopLine[]) => void;
  mirrorSave: (lines: LoopLine[], text?: string) => void | Promise<unknown>;
  /** Typed words saved as the note. fromTeach: typed over the teach chips; replace: typed over a choice turn (a revised claim). */
  probeSave: (lines: LoopLine[], opts?: { fromTeach?: boolean; replace?: boolean; text?: string; append?: boolean }) => void | Promise<unknown>;
  followUpAspect: (aspect: string) => void;
  followUpSkip: () => void;
  triggerPick: (trigger: MemoryTrigger) => void;
  triggerHide: (trigger: MemoryTrigger) => void;
  triggersSkip: () => void;
  nameLead: (text: string, lines: LoopLine[]) => void;
  pickLead: (lead: PreparedLead, lines: LoopLine[]) => void;
  showMoreLeads?: (lines: LoopLine[]) => void;
  useSource?: (lines: LoopLine[], studentUse: string) => void;
  skipSource?: (lines: LoopLine[]) => void;
  selectIdea?: (lines: LoopLine[], text: string) => void;
  confirm: (lines: LoopLine[]) => void;
  notYet?: (lines: LoopLine[]) => void;
  showLeadOffer?: (lines: LoopLine[]) => void;
  acceptLeads?: (lines: LoopLine[]) => void;
  declineLeads?: (lines: LoopLine[], ideaText: string) => void;
  recapChoice?: (choice: "next" | "deeper" | "teach", lines: LoopLine[]) => void;
  logicOpener: (choice: "yes" | "tweak", lines: LoopLine[]) => void;
  logicResult: (choice: LogicChoice | "pass", lines: LoopLine[]) => void;
  skipSection: (lines: LoopLine[]) => void;
  /** Lines added to the chat with nothing saved (discussion over a waiting choice). */
  discuss: (lines: LoopLine[]) => void;
  /** Continue anyway on a completely off-task aside. Does not lock the section. */
  continueOffTask?: (lines: LoopLine[]) => void;
  jumpTo: (index: number) => void;
  promptType: (value: "lesson" | "personal_experience" | "mixed") => void;
};

type Props = {
  paperId: string;
  /** Demo / older papers keep the STAGE 2 · STANCE eyebrow. North-star papers hide it. */
  legacyStageBar?: boolean;
  /** P3: the paper's stored sources (readings they gave us, pages Pau found), placed per section. */
  sources?: MaterialSummary[];
  intro: {
    heading: string;
    body: string;
    /** What this stage is for (north star E). */
    purpose?: string;
    /** Their Stage 1 decision, referenced instead of re-asked (north star D). */
    earlier?: string | null;
    /** QA 4:57 PM: the fit check for the style + leader they already gave, right after "Earlier you picked…". */
    fit?: string[];
    /** Key points from the material, labeled by source. */
    material?: { label: string; points: string[] }[];
  };
  promptType: "lesson" | "personal_experience" | "mixed";
  /** What "lesson" reads as for this assignment ("Argument", "Analysis" or "Lesson"). */
  lessonLabel?: string;
  sections: StanceSectionView[];
  active: number;
  kind: StanceTurnStep;
  card: TeachCard | null;
  followUpCard: TeachCard | null;
  mirrorAsk: string;
  triggers: MemoryTrigger[] | null;
  activeTrigger: string | null;
  safetyNote: string;
  /** Model search terms still on the way: show a placeholder, not keyword leads. */
  leadsPending?: boolean;
  batch: { ranked: PreparedLead[]; wildcard: PreparedLead | null; capReached: boolean; searchPrompt: string | null } | null;
  searchTerms?: { term: string; why: string }[];
  sourceCard?: SourceSummaryCard | null;
  sourceDropped?: boolean;
  studentUse?: string;
  onStudentUse?: (text: string) => void;
  voiceOn?: boolean;
  transcript: LoopLine[];
  /** Stage 1 assignment, read-back, and voice, kept with this thread. */
  earlierLog?: ChatLogEntry[];
  /** Insert confirmed words into the field they were confirmed for. */
  onPasteOffer?: (offer: PasteOffer) => void;
  /** Her answer to a request/question; shown inside the current turn only. */
  aside: { k: string; at: number; paras: string[]; intent?: StanceIntent; offTask?: boolean } | null;
  /** Confirmed prompt, used to tell a vague hedge from a completely off-task note. */
  promptText?: string;
  /** Assignment, section title, and earlier notes. */
  relatedText?: string;
  assignmentText?: string;
  /** The Stage 1 options again as chips after "just tell me some options" (QA 6:03 AM). */
  asideChips?: string[];
  classify: (text: string, ask: string) => Promise<StanceIntent>;
  /** When the sheet named no sections, a typed list is saved before any other reply. */
  onNameSections?: (text: string) => Promise<boolean>;
  onAside: (intent: StanceIntent, turn: IntentTurn, lines: LoopLine[], forced?: "vague" | "off_task" | "unsure" | "direction" | "job") => void | Promise<void>;
  /** A finished voice turn, stored with the paper. */
  onVoiceLine?: (who: "you" | "pau", text: string) => void;
  /** Pau is checking (relevance) before she answers. */
  busy?: boolean;
  /** PC-31 t213u: her live step while busy ("Searching for …"); replaces the generic lookup note. */
  busyNote?: string | null;
  idea: string;
  onIdea: (value: string) => void;
  onPaste: (event: ClipboardEvent<HTMLTextAreaElement>) => void;
  onDrop: (event: DragEvent<HTMLTextAreaElement>) => void;
  thinNote: string | null;
  noteStatus: DraftSaveStatus;
  skipped: { key: string; title: string }[];
  /** Voice note slot (PLAN.md 9: folded into her reply, never its own bubble). */
  voiceNote: string | null;
  handlers: StanceHandlers;
  /** After the roadmap, Section 1's teach and probe are their own frame. */
  afterRoadmap?: boolean;
  /** A later section's job only. The working section stays put. */
  lookAhead?: { title: string; job: string; estimate?: string | null } | null;
  onGoBack?: () => void;
  /** PC-28: the paper's skeleton (labels/titles) and the student's own words for it. */
  skeleton?: { view: SkeletonView | null; words: SkeletonWords; direction?: string | null };
  /** QA 1:11 AM #6: earlier stages for Past chat (Stage 1 here). */
  earlier?: PastLine[];
  /** Real post-lock stage (flow checks, formatting, export, drafting, ready) for welcome copy. */
  paperWelcomeStage?: PaperWelcomeStage;
};

/** PC-28: the earlier conversation for the read-only "Past chat" (section headings once). */
export function pastLines(transcript: LoopLine[], sections: { key: string; title: string }[]): PastLine[] {
  let lastK: string | null = null;
  return transcript.map((l) => {
    const heading = l.k !== lastK ? (sections.find((x) => x.key === l.k)?.title ?? null) : null;
    lastK = l.k;
    return { who: l.who, text: l.text, heading };
  });
}

/** A Ready paper has every section locked. The welcome stands alone. */
export function readyPaperQuiet(sections: { status: string }[]): boolean {
  return sections.length > 0 && sections.every((section) => section.status === "confirmed");
}

/** Hide the lock line and the section footer once every section is locked. */
export function readyPaperTurn(sections: { status: string }[], kind: string): boolean {
  return readyPaperQuiet(sections) && kind === "locked_in";
}

/** PC-28: what the welcome line names: the last locked section and the one they're on. */
export function focusFill(
  sections: { title: string; status: string }[],
  active: number,
  paperStage?: PaperWelcomeStage,
): WelcomeFill {
  if (sections.length > 0 && sections.every((section) => section.status === "confirmed")) {
    return paperStage ? { done: null, next: "", ready: true, paperStage } : { done: null, next: "", ready: true };
  }
  const done = [...sections.slice(0, active)].reverse().find((s) => s.status === "confirmed");
  return { done: done ? sectionLabel(done.title) : null, next: sectionLabel(sections[active]?.title) || "the next section" };
}

/** Said when a new reply joins their note (QA 8:31 AM: never a silent overwrite). */
export const ADDED_NOTE = "I added that to your note, and your earlier words stay too. If it should replace them instead, say \"change it to\" and the new words.";

const TAP_HINT = "Tap one of the choices in my message to keep going. Your words stay in the box.";

/**
 * "Quick lesson on <title>: <definition>" without splicing punctuation: a
 * title that ends in ?, ! or . is quoted and keeps its own mark.
 */
export function quickLessonLine(concept: string, definition: string): string {
  const c = concept.trim();
  if (/[?!.]$/.test(c)) return `Quick lesson on your question, “${c}” ${definition}`;
  return `Quick lesson on ${c}: ${definition}`;
}

/** Off-prompt claims lead with the mismatch, not a generalization critique (QA 10:38 #4). */
export function isOffPrompt(r: { basis?: string; reason?: string } | null | undefined): boolean {
  return Boolean(r && (r.basis === "off_prompt" || /^This doesn't answer the question your prompt asks/.test(r.reason ?? "")));
}

/** Pau's words for the current turn: what's spoken and what the turn says. */
export function stanceTurnParas(
  kind: StanceTurnStep,
  ctx: {
    section: StanceSectionView;
    card: TeachCard | null;
    mirrorAsk: string;
    activeTrigger: string | null;
    /** Per-paper quip deal (QA 3:35 B): the paper id and this section's index. */
    seed?: string;
    index?: number;
    /** How many sections the paper has, so the teach follows position. */
    count?: number;
    /** Their latest note in this section (praise matches its quality). */
    lastNote?: string;
    /** What this section is for, taught once per kind of section (north star E). */
    purpose?: string;
  },
): string[] {
  const { section, card } = ctx;
  return oneQuipParas(stanceTurnParasRaw(kind, ctx, section, card));
}

/** Praise that matches a vague note: honest, no hype (QA 11/23). */
export const VAGUE_CONFIRM = "Okay, that's a start. Want to go with it for now?";

/** One quip per section at most: even sections on the lead pick, odd ones on the logic opener. */
export function quipSlotFor(index: number | undefined): "pick_lead" | "logic_opener" {
  return (index ?? 0) % 2 === 0 ? "pick_lead" : "logic_opener";
}

/** The probe opener: a first-section start, a short hand-off for later sections. */
export function probeLead(index: number | undefined, title: string): string {
  const part = sectionInSentence(title);
  return index === undefined || index <= 0 ? `Let's start with ${part}.` : `On to ${part}.`;
}

/** "<lead> <quip> <ask>" from the paper's opener pool (quip optional). */
export function logicOpenerText(seed?: string, index?: number): string {
  const [lead, ask] = stockLine("logic_opener", seed, index).split("|") as [string, string];
  const q = quipSlotFor(index) === "logic_opener" ? quipFor(seed, index, "logic_opener") : null;
  return [lead, q, ask].filter(Boolean).join(" ");
}

/** The pass line for this section (rotates per paper). */
export function logicPassText(seed?: string, index?: number): string {
  return stockLine("logic_pass", seed, index);
}

function stanceTurnParasRaw(
  kind: StanceTurnStep,
  ctx: { mirrorAsk: string; activeTrigger: string | null; seed?: string; index?: number; count?: number; lastNote?: string; purpose?: string },
  section: StanceSectionView,
  card: TeachCard | null,
): string[] {
  switch (kind) {
    case "teach_card":
      return card ? [dropBarePraise(card.affirm), quickLessonLine(card.concept, card.definition), card.ask].filter((p): p is string => Boolean(p)) : [];
    case "mirror":
      return [ctx.mirrorAsk];
    case "probe": {
      // One-line teach for THIS section, then the ask (QA #106). The job stays in the footer.
      const place =
        typeof ctx.index === "number" && typeof ctx.count === "number" ? sectionPlace(ctx.index, ctx.count) : null;
      return [
        sectionTeachLine(section.title, place),
        section.mode === "memory" ? MEMORY_PROBE_OPENER : LESSON_PROBE_OPENER,
        ...(ctx.activeTrigger ? [SCRIPTED_MEMORY_FOLLOW_UP] : []),
      ];
    }
    case "summarize":
      return ["Here's what I can say about this lead. It's a lead to check, not a source you can cite yet."];
    case "select":
      return ["Which idea and source do you want to use in this section, and why? Say it in your own words."];
    case "name_lead":
      return ["I couldn't tie research directions to this assignment yet. Name a source or example you want to check, in your own words."];
    case "pick_lead":
    {
      const q = quipSlotFor(ctx.index) === "pick_lead" && !(ctx.lastNote && isVagueNote(ctx.lastNote)) ? quipFor(ctx.seed, ctx.index, "pick_lead") : null;
      const named = sectionInSentence(section.title);
      return [stockLine("pick_lead", ctx.seed, ctx.index).replace("your {x}", named).replace("{x}", named).replace("{q}", q ? ` ${q}` : "")];
    }
    case "confirm": {
      const kept = keptIdeas(section.ideas ?? []);
      if (!kept.length && ctx.lastNote && (isVagueNote(ctx.lastNote) || unsureReply(ctx.lastNote))) {
        return jobTeachAsk(section.title, section.needs ?? "");
      }
      const vague = Boolean(ctx.lastNote && isVagueNote(ctx.lastNote));
      const style = [section.teachAspect, section.concept].find((item) => item && item !== SOMETHING_ELSE && !/^(the )?(assigned )?concept$|^something else$/i.test(item)) ?? null;
      const ask = confirmMovingForwardPrompt(null, style);
      const idea = [...(section.ideas ?? [])].reverse().find((item) => item.trim()) ?? "";
      const echo = idea && !vague ? noteReadBack(idea) : null;
      return [echo ?? (vague ? VAGUE_CONFIRM : ask)];
    }
    case "logic_opener":
      return [logicOpenerText(ctx.seed, ctx.index)];
    case "logic_result": {
      const r = section.logic?.result;
      if (!r) return [];
      if (r.tier === "pass") return [logicPassText(ctx.seed, ctx.index)];
      // The concern is named in the same line as the flag (QA 11/23: "Here's a wrinkle." alone was hollow).
      if (r.tier === "moderate")
        return [`${stockLine("logic_moderate", ctx.seed, ctx.index)}: ${moderateConcern(r, ctx.lastNote, section.title)}`, stockLine("logic_writer", ctx.seed, ctx.index)];
      if (isOffPrompt(r)) return [`${LOGIC_ALERT_LABEL}: ${r.reason}`, "Let's make this section answer what your prompt asks."];
      return [`${LOGIC_ALERT_LABEL}: ${LOGIC_STRONG_HEADLINE}`, LOGIC_STRONG_DETAIL, ...(r.reason ? [r.reason] : [])];
    }
    case "locked_in":
      return ["That section is locked in."];
    case "recap":
      return [];
    default:
      return ["Let's keep going on this section."];
  }
}

/** The named concern for a moderate flag; never empty. */
export function moderateConcern(r: { reason?: string; alternativeAngles?: { question: string }[] }, note?: string, title = "this section"): string {
  const reason = (r.reason ?? "").trim();
  const ask = r.alternativeAngles?.[0]?.question?.trim();
  if (reason) return /[.?!”"]$/.test(reason) ? reason : `${reason}.`;
  const part = sectionInSentence(title);
  if (note && isVagueNote(note)) return `Your ${part} note is still general, so a reader can't tell what it'll prove yet. Which specific example, person or idea would show it?`;
  return ask ?? `Your ${part} could use one more specific detail. What example would show it best in your ${part}?`;
}

function Choices({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div
      className="flex flex-wrap items-center gap-2 pt-1"
      role="group"
      aria-label={label}
      data-choice-row
      style={{ scrollMarginBottom: "calc(var(--rw-dock-h, 0px) + 16px)" }}
    >
      {children}
    </div>
  );
}

/**
 * Stage 2 (Stance) as one Pau conversation. A question is optional.
 * The teach card, mirror, probe, lead pick, confirm and logic check are each
 * one Pau turn. Nothing about the paper is a hard gate.
 */
export function StanceChat(props: Props) {
  const {
    paperId,
    intro,
    sections,
    active,
    kind,
    card,
    followUpCard,
    transcript,
    idea,
    handlers: h,
  } = props;
  useStopSpeechOnUnmount();
  const [hintState, setHintState] = useState<{ text: string; key: string } | null>(null);
  const [checking, setChecking] = useState(false);
  // The box as it is right now (updated every render), so a reply that lands later never clobbers new typing.
  const ideaRef = useRef(idea);
  useEffect(() => {
    ideaRef.current = idea;
  });
  const [lookupNote, setLookupNote] = useState<string | null>(null);
  /** QA 6:44 PM: what they just sent, on screen the moment it's sent (until it's in the stored turns). */
  const [echo, setEcho] = useState<string | null>(null);
  // One send at a time, set synchronously (state lags a tap): a second send
  // waits in the composer's queue and never doubles her reply (QA 2:08 #4).
  const inFlight = useRef(false);
  const vaguePushed = useRef(new Set<string>());
  const section = sections[active];
  // PC-28: a return with history opens a clean chat: one welcome line, then the exact turn they were on.
  const focus = useFocusReturn(
    paperId,
    true,
    transcript.some((l) => l.who !== "pau") && sections.some((s) => s.status === "confirmed"),
    focusFill(sections, active, props.paperWelcomeStage),
  );
  const welcomeLine = focus.line;
  const [openerOpen, setOpenerOpen] = useState(false);
  const [panel, setPanel] = useState<"skeleton" | "past" | null>(null);
  // Grok Voice realtime (Stage 2 PoC, server flag): the only voice path when on.
  const rtFlag = useRealtimeFlag(paperId);
  const rtMode = rtFlag === true;
  const sendNowRef = useRef<(text: string, fromVoice?: boolean) => Promise<string>>(async () => "none");
  const screenRef = useRef("");
  const savedResume = useRef("");
  const noteBusy = useRef(0);
  // A replacement waiting for "Want me to swap that in?" (section:turn, the new note).
  const swapRef = useRef<{ key: string; text: string } | null>(null);
  const mountLen = useRef(transcript.length);
  const [mountAt] = useState(transcript.length);
  const rt = useRealtimeCall({
    paperId,
    saveNote: async (text) => {
      noteBusy.current = Date.now() + 60_000;
      try {
        const result = await sendNowRef.current(text, true);
        await new Promise((r) => setTimeout(r, 80));
        return { ok: true, result, screen: screenRef.current };
      } finally {
        noteBusy.current = Date.now() + 1_500;
      }
    },
    welcome: () => ({
      welcome: Boolean(welcomeLine) && transcript.length === mountLen.current,
      index: focus.index,
      text: welcomeLine,
    }),
    onLogged: (who, text) => props.onVoiceLine?.(who, text),
  });
  const rtTurnKey = section ? `${section.key}:${kind}:${transcript.length}` : "";
  const rtSeenKey = useRef<string | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  // A new scripted turn after a tap (not a restore, not her own save_note): she says it.
  useEffect(() => {
    if (!rt.on) {
      rtSeenKey.current = null;
      return;
    }
    // What's on screen and the choices waiting for a tap, so she can point to them.
    const choices = Array.from(rootRef.current?.querySelectorAll<HTMLButtonElement>('[role="group"] button') ?? [])
      .map((b) => b.textContent?.trim() ?? "")
      .filter(Boolean);
    if (rtSeenKey.current === null || rtSeenKey.current === rtTurnKey) {
      rtSeenKey.current = rtTurnKey;
      rt.setScreen(screenRef.current, choices);
      return;
    }
    rtSeenKey.current = rtTurnKey;
    if (Date.now() < noteBusy.current) {
      // Her voice note moved the app on: she points to any new choices after her reply.
      rt.setScreen(screenRef.current, choices, true);
      return;
    }
    rt.setScreen(screenRef.current, choices);
    rt.sayTurn(screenRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- per turn
  }, [rtTurnKey, rt.on]);
  const onVoiceLineRef = useRef(props.onVoiceLine);
  useEffect(() => {
    onVoiceLineRef.current = props.onVoiceLine;
  });
  const resumeShown = (() => {
    if (!section) return undefined;
    const prevNote = [...transcript].reverse().filter((l) => l.who === "you" && l.k === section.key)[0]?.text;
    const place0 = sectionPlace(active, sections.length);
    const purpose0 = sectionTeachLine(section.title, place0);
    let firstPurposeSlot = -1;
    for (let i = 0; i < sections.length; i += 1) {
      if (sectionPurpose(sections[i]!.title) === purpose0) {
        firstPurposeSlot = i;
        break;
      }
    }
    const purposeOnce0 = firstPurposeSlot === active ? purpose0 : undefined;
    const turnParas0 = stanceTurnParas(kind, {
      section,
      card,
      mirrorAsk: props.mirrorAsk,
      activeTrigger: props.activeTrigger,
      seed: paperId,
      index: active,
      count: sections.length,
      lastNote: prevNote,
      purpose: purposeOnce0,
    });
    const r0 = section.logic?.result;
    const asideHere0 = Boolean(props.aside && props.aside.k === section.key && props.aside.at === transcript.length);
    const freeText0 = kind === "probe" || kind === "teach_card" || kind === "mirror";
    const endsInQ0 = lastLineAsks(transcript, section.key);
    const p0 = asideHere0 && freeText0 ? (endsInQ0 ? [] : [asideFollowUp(props.aside?.intent, section.title)]) : turnParas0;
    const said0 = alreadyAnswered(transcript, section.key, p0.join(" "));
    const parasNow = said0 ? (endsInQ0 ? [] : sectionResume(transcript, section.key, section.title, freeText0)) : p0;
    const onCard0 = r0?.tier === "strong" || r0?.tier === "moderate";
    const resumeCard0 = onCard0 && !parasNow.some((line) => line.startsWith("Back to ")) ? sectionResume(transcript, section.key, section.title, false) : [];
    const lines0 = [...parasNow, ...resumeCard0];
    const dropRed0 = (line: string) => r0?.tier === "strong" && (line.startsWith("Your note:") || /comfortable moving forward/i.test(line));
    return lines0.filter((line) => !dropRed0(line)).filter((line) => line.startsWith("Back to "))[0];
  })();
  useEffect(() => {
    if (!section || !resumeShown) return;
    const mark = `${section.key}:${resumeShown}`;
    if (savedResume.current !== mark) {
      savedResume.current = mark;
      onVoiceLineRef.current?.("pau", resumeShown);
    }
  }, [resumeShown, section]);
  if (!section) return null;
  const lastNote = [...transcript].reverse().find((l) => l.who === "you" && l.k === section.key)?.text;
  const place = sectionPlace(active, sections.length);
  const purpose = sectionTeachLine(section.title, place);
  const purposeOnce = sections.findIndex((s) => sectionPurpose(s.title) === purpose) === active ? purpose : undefined;
  const turnParas = stanceTurnParas(kind, { section, card, mirrorAsk: props.mirrorAsk, activeTrigger: props.activeTrigger, seed: paperId, index: active, count: sections.length, lastNote, purpose: purposeOnce });
  const logicAsk = logicOpenerText(paperId, active);
  const pau = (text: string): LoopLine => ({ k: section.key, who: "pau", text });
  const teachRecord = card
    ? [quickLessonLine(card.concept, card.definition), card.ask].filter((line) => line.trim()).map((text) => pau(text))
    : [];
  const you = (text: string): LoopLine => ({ k: section.key, who: "you", text });
  // A tapped choice is app text: a "Picked: …" chip, never the student's words.
  const pick = (text: string): LoopLine => ({ k: section.key, who: "pick", text });
  const r = section.logic?.result;
  // Hints belong to this turn only; a new turn never shows an old hint.
  const turnId = `${section.key}:${kind}:${transcript.length}`;
  const hint = hintState?.key === turnId ? hintState.text : null;
  const setHint = (text: string | null) => setHintState(text ? { text, key: turnId } : null);
  // Her answer to a request/question is already in the transcript (append-only).
  // Legacy sessions may still carry it on the marker.
  const asideHere = Boolean(props.aside && props.aside.k === section.key && props.aside.at === transcript.length);
  const asideParas = asideHere ? props.aside!.paras : [];
  // After she answers, she never re-asks the opener: a short follow-up instead.
  const freeText = kind === "probe" || kind === "teach_card" || kind === "mirror";
  // QA 5:51 PM: when her last line already ends in a question, no extra "Back to…" / "When you're ready…" tag.
  const endsInQuestion = lastLineAsks(transcript, section.key);
  const paras0 = asideHere && freeText ? (endsInQuestion ? [] : [asideFollowUp(props.aside?.intent, section.title)]) : turnParas;
  // Idempotent turns (QA 5:44 PM): a turn already said AND answered in the
  // saved history for this section (by section id) is never said again
  // verbatim, whatever re-rendered it (a remount, a late restore, a toggle).
  const said = alreadyAnswered(transcript, section.key, paras0.join(" "));
  const paras = said ? (endsInQuestion ? [] : sectionResume(transcript, section.key, section.title, freeText)) : paras0;
  const onLogicCard = r?.tier === "strong" || r?.tier === "moderate";
  const resumeOnCard = onLogicCard && !paras.some((line) => line.startsWith("Back to "))
    ? sectionResume(transcript, section.key, section.title, false)
    : [];
  const turnLines = [...paras, ...resumeOnCard];
  const ask = turnLines.join(" ");
  // "Back to …" is only the live turn until it is written into the transcript.
  // A reload then keeps it with the cards instead of dropping it.
  const dropRedConfirm = (line: string) => r?.tier === "strong" && (line.startsWith("Your note:") || /comfortable moving forward/i.test(line));
  const spokenLines = turnLines.filter((line) => !dropRedConfirm(line));

  async function send() {
    const text = idea.trim();
    if (!text || checking || inFlight.current) return;
    inFlight.current = true;
    setChecking(true);
    // The box empties the moment it's sent; anything typed next is its own message.
    props.onIdea("");
    // QA 7:02 AM: "Digging it up…" at send time for anything that may need a lookup.
    // QA 8:31 AM: optimistic, same tick as send, never waiting on the server.
    setLookupNote(mayNeedLookup(text) ? "Digging it up…" : "Thinking…");
    setEcho(text);
    try {
      await sendNow(text);
    } finally {
      inFlight.current = false;
      setChecking(false);
      // The note stays while her answer loads (props.busy); it's cleared on the next send.
    }
  }

  async function sendNow(text: string, fromVoice = false): Promise<string> {
    // Put the words back only if nothing new was typed (a hint, a thin note).
    // QA 5:46: never over words typed since Enter; and a later "clear" only clears what was sent.
    const restore = () => {
      if (!ideaRef.current.trim()) props.onIdea(text);
    };
    const clearSent = () => {
      const cur = ideaRef.current.trim();
      if (!cur || cur === text.trim()) props.onIdea("");
    };
    setHint(null);
    // A locked section has no choices. Any note opens the next unfinished section
    // before classify can answer it in place (QA #112).
    if (kind === "locked_in") {
      clearSent();
      h.jumpTo(nextOpenSection(sections, active));
      return "saved";
    }
    if (props.onNameSections && (await props.onNameSections(text))) {
      clearSent();
      return "saved";
    }
    // A clear spoken yes ("Yes, lock it in") is the same as typing yes: same handler, same gate.
    const yes = isPlainYes(text) || (fromVoice && isSpokenYes(text));
    const choiceTurn = kind === "confirm" || kind === "logic_opener" || kind === "logic_result" || kind === "none";
    const asked = !(choiceTurn && yes) ? teachRequest(text) : null;
    if (asked) {
      clearSent();
      h.teachAsk?.([you(text)], asked.concept);
      return "aside";
    }
    // Over a waiting choice (Colton 11:45 PM): new ideas are discussion; a clear
    // replacement is saved only after "Want me to swap that in?" gets a yes.
    // Typed and spoken words take the same path (same gate).
    const noteTurn = choiceTurn && kind !== "none";
    const swapKey = `${section.key}:${kind}`;
    const pending = swapRef.current?.key === swapKey ? swapRef.current : null;
    if (noteTurn && pending) {
      swapRef.current = null;
      if (isSwapYes(text) || (fromVoice && isSpokenYes(text))) {
        clearSent();
        await h.probeSave(fromVoice ? [pau(SWAP_ASK), you(text)] : [you(text)], { replace: true, text: pending.text });
        return "saved";
      }
      if (isSwapNo(text)) {
        clearSent();
        if (!fromVoice) h.discuss([you(text), pau("Okay, your note stays as it is.")]);
        return "swap_declined";
      }
    }
    const replacement = noteTurn ? replacementText(text) : null;
    if (replacement) {
      swapRef.current = { key: swapKey, text: replacement };
      clearSent();
      if (!fromVoice) h.discuss([you(text), pau(SWAP_ASK)]);
      return "swap_ask";
    }
    const noteRoute = studentNoteRoute(text, props.promptText ?? "", props.relatedText ?? section.title);
    const turn: IntentTurn = choiceTurn ? "choice" : kind === "teach_card" || kind === "mirror" || kind === "probe" || kind === "name_lead" || kind === "pick_lead" ? kind : "probe";
    // A hedged vague note ("stuff about jobs") gets the one-time push before a model
    // can send it to the logic check. A request ("ask me questions") is not a hedge.
    const option = !(choiceTurn && yes) ? pickedTeachOption(text) : null;
    if (option) {
      clearSent();
      props.onAside("content", turn, [pau(ask), you(text)], "direction");
      return "aside";
    }
    if (kind === "recap") {
      clearSent();
      h.recapChoice?.(recapChoice(text), [you(text)]);
      return "saved";
    }
    if (!(choiceTurn && yes) && unsureReply(text)) {
      const warmed = transcript.some((line) => line.k === section.key && line.text.includes("a program, a change, or a result"));
      clearSent();
      if (section.leadOffer === "open") {
        props.onAside("content", turn, [pau(ask), you(text)], "job");
        return "aside";
      }
      const follow = idkFollowUp({ kind: section.kind, offerShown: Boolean(section.leadOffer), warmed });
      if (follow === "offer") {
        h.showLeadOffer?.([you(text)]);
        return "aside";
      }
      props.onAside("content", turn, [pau(ask), you(text)], follow === "unsure" ? "unsure" : "job");
      return "aside";
    }
    if (section.leadOffer === "open" && !(choiceTurn && yes)) {
      const reply = leadOfferReply(text);
      clearSent();
      if (reply === "accept") h.acceptLeads?.([you(text)]);
      else h.declineLeads?.([you(text)], reply === "idea" ? text : "");
      return "aside";
    }
    if (!(choiceTurn && yes) && explicitLeadAsk(text)) {
      clearSent();
      h.acceptLeads?.([you(text)]);
      return "aside";
    }
    if (!(choiceTurn && yes) && hedgedVagueNote(text) && !vaguePushed.current.has(section.key)) {
      vaguePushed.current.add(section.key);
      if (fromVoice) return "aside";
      clearSent();
      props.onAside("content", turn, [pau(ask), you(text)], "vague");
      return "aside";
    }
    if (choiceTurn && yes) {
      // handled below
    } else if (!looksLikeLogicClaim(text)) {
      // Content, or something said TO Pau? Requests are never saved as notes.
      // A false proof is not a request: it has to reach the logic check.
      const intent = await props.classify(text, ask);
      if (intent !== "content") {
        // On a Grok Voice call she answers it out loud; it is still never saved as a note.
        if (fromVoice) return "aside";
        props.onAside(intent, turn, [pau(ask), you(text)]);
        return "aside";
      }
    }
    // A short non-hedge vague note, once classified as their own words, still gets the push.
    if (!(choiceTurn && yes) && noteRoute === "vague" && !vaguePushed.current.has(section.key)) {
      vaguePushed.current.add(section.key);
      if (fromVoice) return "aside";
      clearSent();
      props.onAside("content", turn, [pau(ask), you(text)], "vague");
      return "aside";
    }
    // Pizza and a sports fact take the same gentle aside. A false proof does not.
    if (!(choiceTurn && yes) && noteRoute === "off_task") {
      if (fromVoice) return "aside";
      clearSent();
      props.onAside("content", turn, [pau(ask), you(text)], "off_task");
      return "aside";
    }
    switch (kind) {
      case "teach_card":
        // Typed words are their reply (never a "Something else" chip): saved as the note.
        await h.probeSave([pau(card?.ask ?? ask), you(text)], { fromTeach: true, text });
        return "saved";
      case "mirror":
        await h.mirrorSave([pau(ask), you(text)], text);
        return "saved";
      case "probe": {
        // An empty ask means the teach is still the current reply. Save the note,
        // then a read-back of their words, so lock is not offered under the teach.
        const askLine = (paras[0] ?? "").trim();
        const lines = askLine
          ? [pau(askLine), you(text)]
          : [you(text), pau(noteReadBack(text))];
        await h.probeSave(lines, { text });
        return "saved";
      }
      case "name_lead":
      case "pick_lead":
        // Typed words are the student's note, never a source to verify.
        await h.probeSave([pau(paras[0] ?? ""), you(text)], { text });
        return "saved";
      case "summarize":
        if (h.useSource) {
          h.useSource([pau(paras[0] ?? ""), you(text)], text);
          return "saved";
        }
        break;
      case "select":
        if (h.selectIdea) {
          h.selectIdea([pau(paras[0] ?? ""), you(text)], text);
          return "saved";
        }
        break;
      case "confirm":
        if (yes) {
          clearSent();
          h.confirm([pau(paras[0] ?? ""), you(text)]);
          return "saved";
        }
        if (h.notYet && /\b(not yet|not ready|go back|more leads|show me more)\b/i.test(text)) {
          clearSent();
          h.notYet([pau(paras[0] ?? ""), you(text)]);
          return "saved";
        }
        break;
      case "logic_opener":
        if (yes) {
          clearSent();
          h.logicOpener("yes", [pau(logicAsk), you(text)]);
          return "saved";
        }
        break;
      case "logic_result":
        if (r?.tier === "pass" && yes) {
          clearSent();
          h.logicResult("pass", [pau(logicPassText(paperId, active)), you(text)]);
          return "saved";
        }
        break;
    }
    // QA 7:11 AM: a new, substantive answer over the confirm is added to their note, never
    // turned away ("Your note is still the one above…"). Replacing still asks first.
    if ((kind === "confirm" || kind === "logic_opener" || kind === "logic_result") && substantiveNote(text) && !isVagueNote(text)) {
      clearSent();
      const confirmLine = kind === "confirm" ? paras[0] ?? "" : logicAsk;
      const readBack = confirmLine.startsWith("Your note:") || /comfortable moving forward/i.test(confirmLine);
      const hadAlert = r?.tier === "strong";
      const pauLine = hadAlert && readBack ? "" : confirmLine;
      await h.probeSave([...(pauLine ? [pau(pauLine)] : []), you(text)], { text, replace: true });
      return "saved";
    }
    // Other words over a choice are discussion: the saved note never changes.
    if (noteTurn) {
      clearSent();
      if (!fromVoice) h.discuss([you(text), pau(discussionLine(transcript.length))]);
      return "discussion";
    }
    // Spoken words after a lock-in never land in the box as a stale note, and no
    // tap hint covers the next turn: on a call she points to the choices herself.
    if (fromVoice) return "tap_needed";
    restore();
    setHint(TAP_HINT);
    return "tap_needed";
  }
  // eslint-disable-next-line react-hooks/refs -- latest send for her save_note tool
  sendNowRef.current = sendNow;

  const placeholder =
    kind === "mirror"
      ? "What it means to you, in your words"
      : kind === "probe"
        ? "Your idea, in your words"
        : kind === "name_lead"
          ? "A source, person, or example to verify"
          : kind === "pick_lead"
            ? "Or name your own source or example"
            : kind === "select"
              ? "Which idea and source, and why, in your words"
              : kind === "summarize"
                ? "How you'll use this, in your words"
            : kind === "teach_card"
              ? "Or tell me in your own words"
              : "Reply to Pau, or tap a choice";

  // The opener: heading, edit link, and section chips. It is the top of Pau's FIRST reply, never its own bubble.
  const introControls = (
    <div key="intro-controls" className="space-y-3">
          <p className="text-[13px] leading-[1.6] text-ds-muted">
            <a href={`/app/papers/${paperId}`} className={dsLink}>
              Edit assignment
            </a>
          </p>
          <nav aria-label="Sections">
            <ol className="flex flex-wrap gap-2">
              {sections.map((item, index) => (
                <li key={item.key}>
                  <button
                    type="button"
                    aria-current={index === active ? "step" : undefined}
                    className={`ds-focus min-h-[48px] rounded-full border px-3 text-[13px] font-semibold ${
                      index === active ? "border-ds-accent text-ds-accent" : "border-ds-border text-ds-muted"
                    }`}
                    onClick={() => h.jumpTo(index)}
                  >
                    {item.title}
                    {item.status === "confirmed" ? " ✓" : item.status === "skipped" ? " · Skipped" : ""}
                  </button>
                </li>
              ))}
            </ol>
          </nav>
    </div>
  );
  // QA 11:51: her opener is what they decided in Stage 1 ("Earlier you picked…"), then the assignment.
  const introBubbles: ReactNode[] = [
    ...(intro.earlier ? [intro.earlier] : []),
    ...(intro.fit ?? []),
    `${intro.heading}.`.replace(/([?.!])\.$/, "$1"),
    intro.body,
    ...(intro.purpose ? [intro.purpose] : []),
    introControls,
  ];

  // History as replies: consecutive Pau lines in one section are one reply;
  // a tapped choice is a "Picked" chip; only typed words are student bubbles.
  type Group = { k: string; who: LoopLine["who"]; texts: string[]; start: number };
  const allGroups: Group[] = [];
  transcript.forEach((line, i) => {
    const last = allGroups[allGroups.length - 1];
    if (last && line.who === "pau" && last.who === "pau" && last.k === line.k) last.texts.push(line.text);
    else allGroups.push({ k: line.k, who: line.who, texts: [line.text], start: i });
  });
  // Pau lines at the very end belong to the current reply.
  let trailing = allGroups.length && allGroups[allGroups.length - 1]!.who === "pau" && allGroups[allGroups.length - 1]!.k === section.key ? allGroups.pop()!.texts : [];
  // A red card is the alert, not a lock question. Pattern 9 copy is unchanged.
  if (r?.tier === "strong") {
    trailing = trailing.filter((line) => !line.startsWith("Your note:") && !/comfortable moving forward/i.test(line));
  }
  // Lock sits under the read-back of their note, never under the teach that asked for it.
  const readBackOnScreen = trailing.some((line) => line.startsWith("Your note:"));
  if (kind === "confirm" && trailing.length && !readBackOnScreen) {
    allGroups.push({ k: section.key, who: "pau", texts: trailing, start: Math.max(0, transcript.length - trailing.length) });
    trailing = [];
  }
  const recapCanonical =
    kind === "recap"
      ? recapScreenLines({
          recap: section.recap,
          concept: section.concept,
          title: section.title,
          job: section.needs,
          assignment: props.assignmentText ?? "",
          rubricRef: section.rubricRef,
          taught: section.taught,
        })
      : [];
  const turnTrailing = recapCanonical.length ? recapCanonical : trailing;
  const attachIntro = !props.afterRoadmap;
  const introInCurrent = attachIntro && allGroups.length === 0 && !focus.focused;
  // PC-28 one idea at a time: only this section's turns, and on a return only what's said since.
  // Locked sections and earlier turns live in the skeleton and "Past chat", never above the prompt.
  const focusFrom = focus.focused ? mountAt : 0;
  const groups = allGroups.filter((g) => g.k === section.key && g.start >= focusFrom);
  const backOnCard = onLogicCard ? spokenLines.filter((line) => line.startsWith("Back to ")) : [];
  const cardSpoken = onLogicCard ? spokenLines.filter((line) => !line.startsWith("Back to ")) : spokenLines;
  const confirmParas = kind === "confirm" ? (readBackOnScreen || r?.tier === "strong" ? [] : turnParas) : cardSpoken;
  const asideShown = asideParas.filter((line) => !turnTrailing.includes(line));
  const turnText = openerOpen ? withoutClosingQuestion([...turnTrailing, ...asideShown, ...confirmParas]) : [...turnTrailing, ...asideShown, ...confirmParas];
  const currentBubbles: ReactNode[] = [...(introInCurrent ? introBubbles : []), ...turnText];
  // eslint-disable-next-line react-hooks/refs -- latest screen text for her tools
  screenRef.current = [...turnTrailing, ...asideShown, ...confirmParas].join(" ");
  const speak: SpeakItem[] = rtMode ? [] : [
    { key: "s2:intro", text: `${intro.heading}. ${intro.body}`, opener: !transcript.some((l) => l.who !== "pau") },
    { key: `s2:${section.key}:${kind}:${transcript.length}`, text: [...turnTrailing, ...asideShown, ...confirmParas].join(" "), turn: true },
  ];
  const showIntro = attachIntro && allGroups.length > 0 && allGroups[0]!.k === section.key && groups[0]?.start === 0 && !focus.focused;
  // QA 6:44 PM: the focused view (#63) is one exchange: their latest message, then her reply.
  // From the stored turns, so it survives the reply and a reload (the 80-line cap made the
  // since-mount history empty on long papers).
  const lastGroup = allGroups[allGroups.length - 1];
  const latestYou = lastGroup && lastGroup.who === "you" && lastGroup.k === section.key ? lastGroup.texts[lastGroup.texts.length - 1]! : null;
  const pendingEcho = echo && (checking || props.busy) && echo.trim() !== (latestYou ?? "").trim() ? echo : null;
  const latestEcho = latestYou ? <StudentBubble key="latest-you" message={{ text: latestYou, files: [], at: 0 }} /> : null;
  const historyAll = groups.map((group, i) => {
    const head = i === 0 ? sections.find((item) => item.key === group.k)?.title : null;
    const first = i === 0 && group.who === "pau" && showIntro;
    return (
      <div key={i} className="space-y-4">
        {head && !(i === 0 && !first) ? <p className={`text-center ${dsCaption}`}>{head}</p> : null}
        {i === 0 && !first && showIntro ? <PauPauGroup showName bubbles={introBubbles} /> : null}
        {i === 0 && !first && showIntro && head ? <p className={`text-center ${dsCaption}`}>{head}</p> : null}
        {group.who === "pau" ? (
          <PauPauGroup showName={first} bubbles={first ? [...introBubbles, ...group.texts] : group.texts} />
        ) : group.who === "pick" ? (
          <PickedChip label={group.texts[0]!} fullText={group.texts[0]!} />
        ) : (
          <StudentBubble message={{ text: group.texts[0]!, files: [], at: 0 }} />
        )}
      </div>
    );
  });
  const history = focus.focused ? latestEcho : historyAll;
  const logEntries = settleLogicCards(
    mergeChatLog(props.earlierLog ?? [], [
      ...entriesFromTranscript(transcript),
      ...asideParas.map((text, index) => ({ id: `aside:${section.key}:${index}`, who: "pau" as const, text, sectionKey: section.key })),
      ...spokenLines.filter(Boolean).map((text, index) => ({ id: `now:${section.key}:${index}`, who: "pau" as const, text, sectionKey: section.key })),
      ...rt.live.filter((row) => row.text.trim() && !row.echo).map((row) => ({ id: row.id, who: row.who as "pau" | "you", text: row.text, sectionKey: section.key })),
    ]),
    sections.flatMap((item) => sectionLogicCards(item)),
  );

  if (props.lookAhead) {
    return (
      <div ref={rootRef} className="mx-auto max-w-[680px] font-ds-sans text-ds-ink" data-stage-chat="2" data-look-ahead>
        <ChatHeader eyebrow="" eyebrowClassName={dsEyebrow} hideVoice={rtFlag !== false} />
        <button type="button" className="mt-4 text-[16px] font-semibold text-ds-ink" data-go-back onClick={() => props.onGoBack?.()}>
          Go back
        </button>
        <p className="mt-4 text-[16px] font-semibold leading-[1.6]" data-look-ahead-title>{props.lookAhead.title}</p>
        <p className="mt-2 text-[16px] leading-[1.6]">{props.lookAhead.job}</p>
        {props.lookAhead.estimate ? <p className="mt-2 text-[14px] text-ds-muted">{props.lookAhead.estimate}</p> : null}
        <nav aria-label="Sections" className="mt-6">
          <ol className="flex flex-wrap gap-2">
            {sections.map((item, index) => (
              <li key={item.key}>
                <button type="button" className="ds-focus min-h-[48px] rounded-full border border-ds-border px-3 text-[13px] font-semibold" onClick={() => h.jumpTo(index)}>
                  {item.title}
                </button>
              </li>
            ))}
          </ol>
        </nav>
      </div>
    );
  }

  return (
    <div ref={rootRef} className="mx-auto max-w-[680px] font-ds-sans text-ds-ink" data-stage-chat="2">
      <SpeakNew scope={`${paperId}:stage2`} items={speak} />
      <ChatHeader eyebrow="" eyebrowClassName={dsEyebrow} hideVoice={rtFlag !== false} />
      <div className="mt-3 flex flex-wrap gap-4">
        <button type="button" className="text-[16px] font-semibold text-ds-ink" data-go-back onClick={() => (props.onGoBack ? props.onGoBack() : h.jumpTo(Math.max(0, active - 1)))}>
          Go back
        </button>
      </div>
      <div className="mt-4 space-y-4" role="log" aria-label="Conversation with Pau">
        {/* PC-28: the return's one opener comes first, then the exact turn they were on. */}
        <FocusOpener line={welcomeLine} scope={`${paperId}:stage2`} signal={`${transcript.length}:${kind}:${active}`} silent={rtMode} onProgress={openSkeleton} onOpen={setOpenerOpen} />
        {history}

        {/* Pau's current turn: ONE reply. A Ready paper keeps only the welcome. */}
        {readyPaperTurn(sections, kind) ? null : (
        <PauPauGroup
          showName={introInCurrent}
          bubbles={currentBubbles}
          headingIndex={Math.max(0, currentBubbles.length - 1)}
          headingId="stance-question"
          currentQuestion
          live
        >
          <p className={dsCaption} data-section-step data-section-key={section.key}>
            {sectionStepLabel(active, sections.length, section.title, storedSectionJob(section))}
          </p>
          {kind === "recap" ? (
            <Choices label="Recap">
              <DsButton type="button" size="sm" data-recap-deeper onClick={() => h.recapChoice?.("deeper", [])}>
                Go deeper
              </DsButton>
              <DsButton type="button" size="sm" variant="secondary" data-recap-ready onClick={() => h.recapChoice?.("next", [])}>
                I&apos;m ready
              </DsButton>
            </Choices>
          ) : null}
          {asideHere && props.aside?.offTask ? (
            <Choices label="Continue">
              <DsButton type="button" size="sm" variant="secondary" data-off-task-continue onClick={() => h.continueOffTask?.([pick(LOGIC_CONTINUE)])}>
                {LOGIC_CONTINUE}
              </DsButton>
            </Choices>
          ) : null}
          {asideHere && props.asideChips?.length ? (
            <Choices label="Options from earlier">
              {props.asideChips.map((chip) => (
                <DsButton key={chip} type="button" size="sm" variant="secondary" data-option-chip onClick={() => props.onIdea(`I'd go with ${chip} because `)}>
                  {chip}
                </DsButton>
              ))}
            </Choices>
          ) : null}

          {kind === "teach_card" && card ? (
            <>
              <Choices label="Pick one">
                {card.qualities.map((quality) => (
                  <DsButton key={quality} type="button" size="sm" variant="secondary" onClick={() => h.teachAspect(quality, [...teachRecord, pick(quality)])}>
                    {quality}
                  </DsButton>
                ))}
                <DsButton type="button" size="sm" variant="secondary" onClick={() => h.teachAspect(SOMETHING_ELSE, [...teachRecord, pick(SOMETHING_ELSE)])}>
                  {SOMETHING_ELSE}
                </DsButton>
                <DsButton type="button" size="sm" variant="ghost" onClick={() => h.teachSkip([...teachRecord, pick(KNOW_THIS_ONE)])}>
                  {KNOW_THIS_ONE}
                </DsButton>
              </Choices>
              <ul className="list-disc space-y-1 pl-5 text-[16px] text-ds-muted">
                {card.showsUpAs.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
              <p className="text-[13px] leading-[1.6] text-ds-muted">{TEACH_FOOTER}</p>
            </>
          ) : null}

          {kind === "probe" && followUpCard ? (
            <div className="space-y-2 border-t border-ds-border pt-3" data-teach-then-ask>
              {followUpCard.affirm ? <p>{followUpCard.affirm}</p> : null}
              <p>{followUpCard.definition}</p>
              <p>{followUpCard.ask}</p>
              <Choices label="Pick one">
                {followUpCard.qualities.map((quality) => (
                  <DsButton key={quality} type="button" size="sm" variant="secondary" onClick={() => h.followUpAspect(quality)}>
                    {quality}
                  </DsButton>
                ))}
                <DsButton type="button" size="sm" variant="secondary" onClick={() => h.followUpAspect(SOMETHING_ELSE)}>
                  {SOMETHING_ELSE}
                </DsButton>
                <DsButton type="button" size="sm" variant="ghost" onClick={h.followUpSkip}>
                  {KNOW_THIS_ONE}
                </DsButton>
              </Choices>
            </div>
          ) : null}

          {kind === "probe" && props.triggers ? (
            <div className="space-y-2 border-t border-ds-border pt-3">
              <p className="text-ds-muted">{MEMORY_TRIGGER_INTRO}</p>
              <ul className="space-y-2">
                {props.triggers.map((trigger) => (
                  <li key={trigger.id} className="space-y-1">
                    <p className="font-semibold">{trigger.label}</p>
                    <Choices label={trigger.label}>
                      <DsButton type="button" size="sm" variant="secondary" onClick={() => h.triggerPick(trigger)}>
                        Show this idea
                      </DsButton>
                      <DsButton type="button" size="sm" variant="ghost" onClick={() => h.triggerHide(trigger)}>
                        Not this one
                      </DsButton>
                    </Choices>
                  </li>
                ))}
              </ul>
              {props.activeTrigger ? <p>{props.activeTrigger}</p> : null}
              <DsButton type="button" size="sm" variant="ghost" onClick={h.triggersSkip}>
                Skip these
              </DsButton>
            </div>
          ) : null}
          {kind === "probe" && props.safetyNote ? <p className="border-t border-ds-border pt-3">{props.safetyNote}</p> : null}

          {kind === "pick_lead" && props.batch && props.leadsPending ? (
            <p className="flex min-h-[48px] items-center gap-2 text-[13px] leading-[1.6] text-ds-muted" role="status" data-search-pending>
              <span aria-hidden className="inline-block h-3 w-3 shrink-0 rounded-full border-2 border-ds-border border-t-ds-accent motion-safe:animate-spin" />
              Finding search ideas…
            </p>
          ) : kind === "pick_lead" && props.batch && (props.batch.ranked.length > 0 || props.batch.wildcard) ? (
            <LeadBatchView
              ranked={props.batch.ranked}
              wildcard={props.batch.wildcard}
              capReached={props.batch.capReached}
              searchPrompt={props.batch.searchPrompt}
              searchTerms={props.searchTerms}
              onPick={(lead) => h.pickLead(lead, [pau(paras[0] ?? ""), pick(lead.name)])}
              onShowMore={h.showMoreLeads ? () => h.showMoreLeads!([pau(paras[0] ?? ""), pick(SHOW_MORE_LEADS)]) : undefined}
              onNameSomeone={() => {}}
              onOwnExample={() => {}}
            />
          ) : null}

          {kind === "summarize" ? (
            <SourceSummaryCardView
              card={props.sourceCard ?? null}
              dropped={props.sourceDropped}
              voiceOn={props.voiceOn}
              studentUse={props.studentUse ?? ""}
              onStudentUse={props.onStudentUse ?? (() => {})}
              onUseSource={h.useSource ? () => h.useSource!([pau(paras[0] ?? ""), pick("Use this source")], props.studentUse ?? "") : undefined}
              onNotForMe={h.skipSource ? () => h.skipSource!([pau(paras[0] ?? ""), pick("Not for me")]) : undefined}
              onShowMore={h.showMoreLeads ? () => h.showMoreLeads!([pau(paras[0] ?? ""), pick(SHOW_MORE_LEADS)]) : undefined}
            />
          ) : null}

          {kind === "confirm" && keptIdeas(section.ideas ?? []).length ? (
            <>
              {keepLogicWarningCard({ loopStep: "confirm", continued: section.continued, logic: section.logic }) && r && !asideHere ? (
                <div data-logic-tier={r.tier} data-logic-flag={r.tier !== "pass" ? r.tier : undefined} data-logic-settled="">
                  <p className="rounded-[8px] border border-ds-border bg-ds-page px-4 py-3 text-[15px] text-ds-ink">{r.reason}</p>
                </div>
              ) : null}
              {section.mode !== "memory" ? (
                <dl className="space-y-1 text-[16px] leading-[1.6]">
                  {visibleSourceLead(section.chosenLead) ? (
                  <div>
                    <dt className="inline font-semibold">Lead: </dt>
                    <dd className="inline">{visibleSourceLead(section.chosenLead)}</dd>
                  </div>
                  ) : null}
                  {(() => {
                    // QA 1:11 AM minor: "Something else" is a button, never an angle.
                    const angle = [section.teachAspect, section.concept].find((item) => item && item !== SOMETHING_ELSE && !/^(the )?(assigned )?concept$|^something else$/i.test(item)) ?? null;
                    return angle ? (
                      <div>
                        <dt className="inline font-semibold">Angle: </dt>
                        <dd className="inline">{asHeading(angle)}</dd>
                      </div>
                    ) : null;
                  })()}
                </dl>
              ) : null}
              {(() => {
                const note = [...(section.ideas ?? [])].reverse().find((item) => item.trim());
                const offer = section.status === "confirmed" ? null : sectionConfirmPaste(section.key, note);
                if (!offer || !props.onPasteOffer) return null;
                return (
                  <Choices label="Use note">
                    <DsButton
                      type="button"
                      size="sm"
                      variant="secondary"
                      data-paste-insert
                      data-paste-section={section.key}
                      onClick={() => props.onPasteOffer?.(offer)}
                    >
                      Paste into this section
                    </DsButton>
                  </Choices>
                );
              })()}
            </>
          ) : null}

          {kind === "logic_opener" ? (
            <Choices label="Logic check">
              <DsButton type="button" size="sm" disabled={props.busy} aria-busy={props.busy || undefined} onClick={() => h.logicOpener("yes", [pau(logicAsk), pick(LOGIC_YES)])}>
                {LOGIC_YES}
              </DsButton>
              <DsButton type="button" size="sm" variant="secondary" onClick={() => h.logicOpener("tweak", [pau(logicAsk), pick(LOGIC_TWEAK)])}>
                {LOGIC_TWEAK}
              </DsButton>
            </Choices>
          ) : null}

          {kind === "logic_result" && r && !asideHere ? (
            <div data-logic-tier={r.tier} data-logic-flag={r.tier !== "pass" ? r.tier : undefined}>
              <p className="rounded-[8px] border border-ds-border bg-ds-page px-4 py-3 text-[15px] text-ds-ink">{r.reason}</p>
            </div>
          ) : null}
          {backOnCard.map((line) => (
            <p key={line} data-back-to className="text-[16px] leading-[1.6]">
              {line}
            </p>
          ))}

          {props.thinNote ? (
            <p className="border-t border-ds-border pt-3" role="status" data-thin-note>
              {props.thinNote}
            </p>
          ) : null}
          {hint ? (
            <p className="text-[13px] leading-[1.6] text-ds-muted" role="status">
              {hint}
            </p>
          ) : null}
          {props.voiceNote ? <p className="border-t border-ds-border pt-3 text-ds-muted" data-voice-note="reply">{props.voiceNote}</p> : null}
          {props.skipped.length ? (
            <div className="space-y-1 border-t border-ds-border pt-3 text-[16px]">
              {props.skipped.map((item) => (
                <p key={item.key}>
                  You skipped {item.title}. You can come back to it anytime.{" "}
                  <button
                    type="button"
                    className={`ds-focus min-h-[48px] ${dsLink}`}
                    onClick={() => h.jumpTo(sections.findIndex((s) => s.key === item.key))}
                  >
                    Go back to {item.title}
                  </button>
                </p>
              ))}
            </div>
          ) : null}
          <div className="flex flex-wrap items-center gap-1">
            <ReplayButton texts={[ask]} className="-ml-2" />
          </div>
        </PauPauGroup>
        )}
        {rtMode ? <LiveTurns rows={rt.live} /> : null}
        <ScrollToNewest signal={`${transcript.length}:${kind}:${active}:${props.thinNote ?? ""}:${hint ?? ""}:${rt.live.length}`} />
        <IntentWarm idea={isPlainYes(idea) ? "" : idea} ask={ask} classify={props.classify} />
        {pendingEcho ? <StudentBubble message={{ text: pendingEcho, files: [], at: 0 }} /> : null}
        {(props.busy && props.busyNote) || (lookupNote && (checking || props.busy)) ? (
          <p className="text-[13px] leading-[1.6] text-ds-muted" role="status" aria-live="polite" data-lookup-status>
            {props.busy && props.busyNote ? props.busyNote : lookupNote}
          </p>
        ) : null}
      </div>

      <ChatLog
        entries={logEntries}
        stage={2}
        activeSectionKey={section.status === "confirmed" ? null : section.key}
        showPaste={section.status !== "confirmed" && !sections.every((item) => item.status === "confirmed" || item.status === "skipped")}
        onInsert={(offer) => props.onPasteOffer?.(offer)}
      />

      <ComposerDock>
        <ChatComposer
          paperId={paperId}
          labelledBy="stance-question"
          value={idea}
          onChange={(next) => {
            setHint(null);
            props.onIdea(next);
          }}
          onPaste={props.onPaste}
          inputProps={{ onDrop: props.onDrop }}
          minRows={1}
          placeholder={placeholder}
          sending={checking || Boolean(props.busy)}
          onSend={() => void send()}
          realtimeSlot={rtMode ? <RealtimeControls call={rt} /> : undefined}
        />
      </ComposerDock>
    </div>
  );
}

/**
 * Pau's rotating stock lines (QA 4:42 #2): every line she says once per
 * section (the probe ask, the leads intro, the confirm, the logic-check opener,
 * the pass line, the "your call" line) comes from a per-paper pool. Section i
 * gets pool[(offset + i) % n], so no stock line repeats verbatim inside one
 * paper (up to n sections). The offset is stable per paper and slot, so a
 * reload says the same thing. Without a seed she uses the first line.
 */

export const STOCK_POOLS = {
  /** Probe ask (lesson path). The first section always gets the canonical line. */
  lesson_probe: [
    LESSON_PROBE_OPENER,
    "Where's this part headed for you? If you'd like questions first, just say so.",
    "What direction feels right for this one? If you're stuck, I'll start asking questions.",
    "What are you thinking for this part? I can ask a few questions if you'd like.",
    "What's your plan here? If you want, I'll grill you a little first. Nicely.",
    "What do you think goes here? I can point you at research with a few questions too.",
    "What's your hunch for this part? Trust it. I can ask a few questions too.",
    "What do you want to say here? If nothing clicks yet, I'll ask a few questions.",
  ],
  /** Probe ask (memory path). */
  memory_probe: [
    MEMORY_PROBE_OPENER,
    "What moment from your life fits here? I can ask a few questions to shake one loose.",
    "What memory fits this one? If none comes, I'll play detective with a few questions.",
    "Which moment fits here? I'm happy to help dig one up.",
    "What moment are you thinking of for this part? A few questions can jog it, too.",
    "What from your own life fits here? I can ask around first if you'd like.",
    "What story goes in this section? I can ask questions to help you find one.",
    "What moment comes to mind for this part? I can nudge you with a few questions.",
  ],
  /** Leads intro; {x} is the section title, {q} the optional quip. */
  pick_lead: [
    "Okay, a few directions worth checking for your {x}, built off your note.{q} Pick one to try, or tell me your own.",
    "Here's where I'd dig for your {x}, based on your note.{q} Pick one, or overrule me.",
    "Got a few leads for your {x}, straight from your note.{q} Grab one, or point me somewhere better.",
    "Your note gave me some places to dig for your {x}.{q} Take one, or pitch your own.",
    "A few paths for your {x}, built from what you wrote.{q} Choose one, or name a different one.",
    "Okay, leads for your {x} that actually fit your note.{q} Pick one to chase, or tell me yours.",
    "Your note points a few ways for your {x}.{q} Take one of these, or name your own.",
    "Some starting points for your {x}, pulled from your note.{q} Take one, or tell me what you'd rather check.",
  ],
  /** Confirm after a lesson-path pick. */
  confirm: [
    // QA 7:11 AM: no hollow praise on a pick (it fired on a question-only lead).
    "Ready to roll with it?",
    "Want to lock this one in?",
    "Lock it in?",
    "Ready to run with it?",
    "Going with it?",
    "Want to go with it?",
    "Ready to move on with this?",
    "Keep it?",
  ],
  /** Confirm after a memory-path pick. */
  memory_confirm: [
    MEMORY_CONFIRM,
    "Go with this moment?",
    "Want to use this moment?",
    "Run with this story?",
    "Keep this one as your example?",
    "Want to stick with this moment?",
    "Use this one?",
    "Lock this moment in?",
  ],
  /** Logic-check opener: [lead, ask]; a quip may sit between them. */
  logic_opener: [
    "Quick logic check.|You feel good about this?",
    "Let's pressure-test it.|Does it hold up for you?",
    "Before we lock it, a fast logic pass.|Happy with it?",
    "Time for a quick gut check.|You good with it?",
    "One more look before it's locked.|Still feel right?",
    "Let's poke at the logic real quick.|Feel solid?",
    "Fast logic pass before we move on.|Confident in this one?",
    "Let's make sure it holds together.|Feel good about it?",
  ],
  /** Logic check passed. */
  logic_pass: [
    LOGIC_PASS,
    // QA 7:11 AM: a pass says what was checked, never bare praise.
    "Logic check ✓ It stays on the prompt and doesn't contradict your thesis.",
    "Logic check ✓ I didn't find a contradiction with your thesis or inside the note.",
    "Logic check ✓ It answers the prompt, and the reason backs the claim.",
    "Logic check ✓ Your claim and its reason point the same way.",
    "Logic check ✓ No contradiction with your earlier sections.",
    "Logic check ✓ It's on the prompt and consistent with your thesis.",
    "Logic check ✓ The point and its support line up.",
  ],
  /** Moderate flag title (no end mark; the turn adds "."). */
  logic_moderate: [
    LOGIC_MODERATE_TITLE,
    "Okay, real talk before you keep going",
    "One thing worth a second look",
    "Small thing before you move on",
    "Quick thought on this one",
    "Worth a look before you lock it",
    "Here's a wrinkle",
    "One thing that caught my eye",
  ],
  /** After a moderate flag: the choice is the student's. */
  logic_writer: [
    LOGIC_WRITER,
    "Totally up to you. It's your paper.",
    "You decide. You know this paper better than I do.",
    "Your paper, your call.",
    "Up to you. I just have opinions.",
    "Keep it or change it. Either way, it's your call.",
    "You've got the final say here.",
    "Your words, your rules.",
  ],
} as const;

export type StockSlot = keyof typeof STOCK_POOLS;

/** Slots whose first section always gets the canonical first line. */
const FIXED_START: ReadonlySet<StockSlot> = new Set(["lesson_probe", "memory_probe"]);

function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  return h >>> 0;
}

/** The stock line for one slot in one section of one paper. */
export function stockLine(slot: StockSlot, seed?: string, index?: number): string {
  const pool = STOCK_POOLS[slot] as readonly string[];
  if (!seed || index === undefined || index < 0) return pool[0]!;
  const offset = FIXED_START.has(slot) ? 0 : hash(`${seed}:${slot}`) % pool.length;
  return pool[(offset + index) % pool.length]!;
}

/** Was this exact turn already said for this section and answered after? */
export function alreadyAnswered(transcript: LoopLine[], key: string, text: string): boolean {
  const t = text.replace(/\s+/g, " ").trim();
  if (!t) return false;
  for (let i = transcript.length - 1; i >= 0; i--) {
    const line = transcript[i]!;
    if (line.k !== key || line.who !== "pau") continue;
    if (line.text.replace(/\s+/g, " ").trim() !== t) continue;
    return transcript.slice(i + 1).some((l) => l.k === key && l.who !== "pau");
  }
  return false;
}

/** QA 5:51 PM: the latest line in this section is hers and already asks something. */
export function lastLineAsks(transcript: LoopLine[], key: string): boolean {
  const mine = transcript.filter((l) => l.k === key);
  const last = mine[mine.length - 1];
  return Boolean(last && last.who === "pau" && /\?["”’)]*\s*$/.test(last.text.trim()));
}

/** Her short line instead of a repeat. */
export function resumeLine(title: string, freeText: boolean): string {
  const name = sectionInSentence(title);
  return freeText
    ? `Back to ${name}. Pick up in the box whenever you're ready.`
    : `Back to ${name}. Your call is below.`;
}

/** A resume line already used in this section is silence, never another canned repeat. */
export function sectionResume(transcript: LoopLine[], key: string, title: string, freeText: boolean): string[] {
  const line = resumeLine(title, freeText);
  const mark = (s: string) => s.replace(/\s+/g, " ").trim();
  return transcript.some((l) => l.k === key && l.who === "pau" && mark(l.text) === mark(line)) ? [] : [line];
}

