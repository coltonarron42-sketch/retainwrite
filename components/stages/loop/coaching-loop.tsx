"use client";

import { PauFace } from "@/components/stages/stage1/pau-presence";
import { readScoped, writeScoped } from "@/lib/local/user-scope";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

/** Typed-send cap for the intent check; the rules answer after it (QA 8:08 PM). */
const STANCE_INTENT_CLIENT_MS = 2200;

/** Cache key for an intent check: one section, one ask, the same words. */
export function intentKey(sectionKey: string, ask: string, text: string): string {
  return `${sectionKey}|${ask.trim()}|${text.trim().replace(/\s+/g, " ")}`;
}
import { Textarea } from "@/components/ui/textarea";
import { DsButton } from "@/components/ui/ds-button";
import { clipWords } from "@/lib/copy/clip";
import { sectionInSentence } from "@/lib/copy/name-case";
import { optionsAgain, stage2Earlier, stage2IntroText } from "@/lib/stages/stage2-intro";
import type { AssignmentRequirements } from "@/lib/assignment/schema";
import { stage2StartingLine } from "@/lib/stage1/starting-point";
import { assignmentSections, coachingSectionsFromTitles, savedSectionJob, sectionPlace } from "@/lib/stage1/assignment-sections";
import { offersLeadsByDefault, rubricTextRequiresSources } from "@/lib/coaching/leadPolicy";
import { LEAD_OFFER, explicitLeadAsk, idkFollowUp, leadOfferReply, leadTrigger } from "@/lib/coaching/leadOffer";
import { isPlaceholderConcept, lockAdvance, lockSave, recapDeeperLines, recapTeachFor, sectionRecapLines, type StoredLesson } from "@/lib/coaching/sectionRecap";
import { buildConfirmSnapshot } from "@/lib/coaching/confirmSnapshot";
import { applyPaste, CHAT_LOG_KEY, parseChatLog, persistedCoachingLog, replyBoxAfterPaste, sectionLogicCards, serializeChatLog, stampLogicAlert, transcriptAnchorId, type ChatLogEntry, type LogicAlert, type PasteOffer } from "@/lib/coaching/chat-log";
import { utteranceNamesSections } from "@/lib/coaching/named-session";
import { namedSectionsAck, plansFromStudentSections, preferSessionOnReload, UNNAMED_SECTIONS_TEACH } from "@/lib/coaching/namedSections";
import { confirmedNotes } from "@/lib/coaching/locked-notes";
import { cardFromLeadResearch, type SourceSummaryCard } from "@/lib/coaching/sourceSummary";
import { Stage2Roadmap } from "@/components/stages/loop/stage2-roadmap";
import { buildStage2Roadmap, roadmapFromStoredSections, sectionsAfterJobCall, showStage2Roadmap } from "@/lib/stages/stage2-roadmap";
import { resolvePaperWelcomeStage, sectionLockTransition, type PaperWelcomeStage } from "@/lib/coach/welcome-back";
import { afterContinueAnyway, applyProbeLogic, withoutAlertReadBack } from "@/lib/coaching/probeLogic";
import { showLegacyStageBar } from "@/lib/stages/legacy-stage-bar";
import { clearPendingStage2 } from "@/lib/stage1/pendingStage2";
import { paperSectionsFromLoop } from "@/lib/skeleton/sections";
import { fitKey, fitPairForNote, fitPairFromContext, type FitPair } from "@/lib/stage2/fit-check";
import { isQuestionTopic } from "@/lib/copy/topic-phrase";
import { dsBody, dsCaption, dsCard, dsEyebrow, dsH1, dsLabel, dsTextarea } from "@/lib/ds/classes";
import { VoiceNote } from "@/components/coaching/voice-note";
import { VoiceNudge } from "@/components/coaching/voice-nudge";
import {
  coachingSubject,
  exampleLeadBatch,
  sourceSearchDirections,
  stageLessonHeader,
  assignmentPurposeLine,
  isOwnIdeaLead,
  visibleSourceLead,
} from "@/lib/coaching/exampleLeads";
import {
  assembleLeadBatch,
  buildGoogleSearchPrompt,
  type PreparedLead,
} from "@/lib/coaching/leadBatch";
import {
  assignSectionModes,
  extractLesson,
  type LessonExtraction,
  type PromptType,
  lessonKindLabel,
} from "@/lib/coaching/lesson";
import {
  finalizeLogicCheck,
  LOGIC_STRONG_HEADLINE,
  OFF_TOPIC_ASIDE,
  logicCheckFromNotes,
  looksLikeLogicClaim,
  notesOnPrompt,
  type FinalizedLogic,
} from "@/lib/coaching/logicCheck";
import { mirrorQuestion } from "@/lib/coaching/memoryPath";
import {
  safetyNoteFor,
  triggersForStudent,
  type MemoryTrigger,
} from "@/lib/coaching/memoryTriggers";
import { stage5Locked, type SectionLockState } from "@/lib/coaching/sectionLoop";
import { draftingAnchors } from "@/lib/drafting/anchors";
import { requestHiddenDraftMilestone } from "@/lib/drafting/requestMilestone";
import { DraftingStage } from "@/components/stages/drafting/drafting-stage";
import { FEATURES, STAGE_LABELS } from "@/lib/config";
import {
  advanceProductStage,
  healStuckOutlineSession,
  productStageBounce,
  progressAfterLogicContinue,
  resumeAfterStanceLock,
  sectionContinueTarget,
} from "@/lib/stages/advance";
import type { StageProgressRow } from "@/lib/stages/assert";
import { conceptTeachCard, contextTeachCard, defaultTeachCard, nextSectionOpening, openingForSection, SOMETHING_ELSE, teachRequest, teachThenAsk, type TeachStatus } from "@/lib/coaching/teach";
import {
  checklistItem5Resolved,
  VOICE_NUDGE_EVENTS,
} from "@/lib/coaching/voiceNudge";
import { usePasteMeta } from "@/lib/hooks/use-paste-meta";
import { isCleanQuery } from "@/lib/coaching/searchTerm";
import { signedOut } from "@/lib/session/signedOut";
import { computeStyleMetrics } from "@/lib/style/metrics";
import { evaluateMismatch } from "@/lib/style/mismatch";
import {
  summarizeCountedAnswers,
  voiceNoteForStage,
  type CountedAnswer,
} from "@/lib/style/voiceBaseline";
import { applyOutlineDrafts } from "@/lib/papers/outline";
import { paperDraftsFromRows } from "@/lib/papers/draft-box";
import { draftPointer } from "@/lib/papers/draft-resume";
import { persistField } from "@/lib/papers/persist";
import type { DraftSentenceRecord } from "@/lib/papers/sentence-records";
import { emptyConfirmedTitles } from "@/lib/papers/student-paper";
import { flowProgressRawFromAutosavePayload, sentenceRecordsFromAutosavePayload } from "@/lib/skeleton/living-model";
import { useDraftSave } from "@/lib/papers/use-draft-save";
import { clearLocalDraft, newerDraftText, readLocalDraft } from "@/lib/papers/local-draft";
import { SaveStatus } from "@/components/stages/save-status";
import { refreshStoredLogic, revisionPrefill } from "@/lib/coaching/logicRevision";
import { keptIdeas, probeForThinNote, THIN_NOTE } from "@/lib/coaching/thin";
import { wordCount } from "@/lib/utils";
import { StanceChat, type LogicChoice } from "@/components/stages/loop/stance-chat";
import type { SkeletonWords } from "@/components/stages/focus-panels";
import { useSkeleton } from "@/lib/skeleton/use-skeleton";
import { pendingSectionStorageKey, skeletonWordsFromSession, withoutSectionQuery } from "@/lib/skeleton/sections";
import { openMyPapers } from "@/lib/stages/open-papers";
import { startRoadmapRevise } from "@/lib/stages/roadmap-revise";
import { resumeCoachingIndex } from "@/lib/stages/resume-section";
import { revealSection, usePublishSkeleton, useSectionRequests } from "@/lib/skeleton/live";
import { useSkeletonPauHandoff } from "@/lib/skeleton/pau-handoff";
import { SkeletonPauHandoffChat } from "@/components/stages/loop/skeleton-pau-handoff-chat";
import {
  afterMirror,
  afterProbe,
  appendLines,
  applySectionPatch,
  nextOutlineIndex,
  outlineSectionsForContinue,
  stanceTurnFor,
  type LoopLine,
} from "@/lib/stages/stance-turn";
import { directionAsk, finalStanceIntent, intentReply, isWriteRequest, jobTeachAsk, needsModel, pickedTeachOption, rulesStanceIntent, unsureReply, unsureTeachAsk, type IntentTurn, type StanceIntent } from "@/lib/stages/stance-intent";
import { RESEARCH as RESEARCH_ASK, SUMMARY as SUMMARY_ASK, wantsMaterialContext } from "@/lib/coach/effort";
import { sourcesLine } from "@/lib/coach/sources-line";
import { fetchPauAnswer, statusKindFor } from "@/lib/coach/pau-stream-client";
import type { PauTextMode as CoachMode } from "@/lib/coach/pau-prompt";
import { dropInventedClaims } from "@/lib/coach/answer";
import { oneQuip } from "@/lib/coach/quips";
import { pickPhrase, pickedLeader, isLostSaying, isOptionsRequest, STAGE_PURPOSE, summaryLabel, type MaterialSummary, type PaperContext, type ReadbackPlain } from "@/lib/stage1/paper-context";
import { useStage1Past, withEarlier } from "@/components/stages/focus-panels";
import { pastLines } from "@/components/stages/loop/stance-chat";
import { assignmentQuestion } from "@/lib/copy/sentences";

/** Key points from the material, labeled by where they came from (shown under a disclosure). */
function materialList(b: { summary: MaterialSummary | null; summaries?: MaterialSummary[] } | null): { label: string; points: string[] }[] {
  const list = b?.summaries?.length ? b.summaries : b?.summary ? [b.summary] : [];
  return list.map((m) => ({ label: summaryLabel(m), points: m.points }));
}

/** The Stage 1 brief, as Stages 2-3 read it (north star D). */
type PaperBrief = {
  summary: MaterialSummary | null;
  summaries?: MaterialSummary[];
  options: PaperContext["options"] | null;
  decision: PaperContext["decision"] | null;
  leader?: PaperContext["leader"] | null;
  readback?: ReadbackPlain | null;
  missingAsk?: string | null;
  northstar?: boolean;
  /** PC-32: where they start after the short Stage 1 (has ideas / read the material / no clue). */
  startingPoint?: PaperContext["startingPoint"] | null;
  requirements?: AssignmentRequirements | null;
};

type RuntimeSection = {
  key: string;
  title: string;
  needs: string;
  kind: string;
  mode: "lesson" | "memory";
  concept: string | null;
  rubricRef: string;
  teachStatus: TeachStatus | null;
  teachAspect: string | null;
  ideas: string[];
  /** Confirmed at lock. Replaced notes stay in ideas for the chat. */
  lockedNotes?: string[];
  loopStep: SectionLockState["loopStep"];
  status: SectionLockState["status"];
  searchStatus: "required" | "not_needed";
  chosenLead: string | null;
  leadTier?: "safe" | "wildcard";
  sourceCard?: SourceSummaryCard | null;
  studentUse?: string;
  confirmSnapshot?: ReturnType<typeof buildConfirmSnapshot> | null;
  skeletonTitle?: string;
  skeletonSummary?: string;
  logic: FinalizedLogic | null;
  logicRevealed: boolean;
  continued: boolean;
  /** The red alert, anchored to the student line that earned it. Never moved. */
  logicAlert?: LogicAlert | null;
  /** One-time research-lead offer for this section. */
  leadOffer?: "open" | "accepted" | "declined" | null;
  /** After the lock: ask, a deeper beat, or done. */
  recap?: "ask" | "deeper" | "done" | null;
  /** The lesson Pau taught for this section. Saved on the session so a reload can recap it. */
  taught?: StoredLesson | null;
};

type Session = {
  assignmentText: string;
  extraction: LessonExtraction;
  sections: RuntimeSection[];
  hiddenTriggers: string[];
  triggerRefresh: number;
  activeTrigger: string | null;
  safetyNote: string;
  activeIndex: number;
  answers: CountedAnswer[];
  draft: string;
  nudgeKept: boolean;
  nudgeRework: boolean;
  events: string[];
  /** Stage 2 conversation, rebuilt after a reload (PLAN.md 9). */
  transcript?: LoopLine[];
  /** Stage 3: sections the student has outlined, one at a time. */
  outlineDone?: string[];
  outlineTranscript?: LoopLine[];
  /**
   * Pau's answer to a request or question ("ask me questions", "what do
   * you mean?"). It shows inside her current turn while nothing new has been
   * said (transcript length === at), so it never becomes its own bubble.
   */
  aside?: { k: string; at: number; paras: string[]; intent?: StanceIntent; offTask?: boolean } | null;
  outlineAside?: { k: string; at: number; paras: string[]; intent?: StanceIntent } | null;
  /** AI leads already shown, counting toward the 20-lead cap (spec §3.3). */
  shownAiLeads?: string[];
  /** t294u: the roadmap was confirmed. Stored on loop_session. */
  roadmapConfirmed?: boolean;
  /** A later section being looked at. Null while they work the open section. -1 is the roadmap. */
  lookAheadIndex?: number | null;
};

type Props = {
  paperId: string;
  stage: number;
  /** The paper's real stage (server). The URL stage never decides a gate. */
  paperStage?: number;
  assignmentPrompt: string | null;
  confirmedTopic?: string | null;
  confirmedPrompt?: string | null;
  storyAnswer?: string | null;
  savedBeat?: unknown;
  persist?: boolean;
  stageProgress?: StageProgressRow[];
  onStageProgress?: (
    progress: StageProgressRow[],
    currentStage: number,
  ) => void | boolean | Promise<void | boolean>;
  onNorthstar?: (northstar: boolean) => void;
};


/** Scoped per user (see lib/local/user-scope). */
function storageName(paperId: string) {
  return `loop:${paperId}`;
}

/** Pre-scoping key, read once and moved. */
function storageKey(paperId: string) {
  return `rw_loop_${paperId}`;
}

function buildSections(extraction: LessonExtraction, assignmentText = "", sectionTitles?: string[] | null, forceTitles = false): RuntimeSection[] {
  const concept = extraction.lesson.concepts[0]?.term ?? null;
  const plan = forceTitles && sectionTitles?.length
    ? coachingSectionsFromTitles(sectionTitles, { exact: true })
    : assignmentSections({ sheetText: assignmentText, namedByStudent: sectionTitles ?? [] });
  const seeds = plan.map((s) => ({
    key: s.key,
    title: s.title,
    needs:
      s.kind === "body" && extraction.promptType === "mixed"
        ? "A time you used the idea"
        : s.needs,
    kind: s.kind,
    concept: s.kind === "intro" || s.kind === "conclusion" ? null : concept,
  }));
  return assignSectionModes(extraction.promptType, seeds).map((section) => {
    const opening = openingForSection({ title: section.title, job: section.needs, mode: section.mode });
    const concept = opening.concept ?? section.concept;
    const memory = section.mode === "memory";
    const teachStatus: TeachStatus | null =
      opening.loopStep === "teach" ? null : !memory && !concept ? "not_applicable" : null;
    return {
      ...section,
      concept,
      rubricRef: "lesson_concept",
      teachStatus,
      teachAspect: null,
      ideas: [],
      loopStep: opening.loopStep,
      status: "open",
      searchStatus: offersLeadsByDefault({
        kind: section.kind,
        mode: section.mode,
        rubricRequiresSources: rubricTextRequiresSources(assignmentText),
      })
        ? "required"
        : "not_needed",
      chosenLead: null,
      logic: null,
      logicRevealed: false,
      continued: false,
    };
  });
}

function freshSession(assignmentText: string): Session {
  const extraction = extractLesson(assignmentText);
  return {
    assignmentText,
    extraction,
    sections: buildSections(extraction, assignmentText),
    activeIndex: 0,
    hiddenTriggers: [],
    triggerRefresh: 0,
    activeTrigger: null,
    safetyNote: "",
    answers: [],
    draft: "",
    nudgeKept: false,
    nudgeRework: false,
    events: [`prompt_type_classified:${extraction.promptType}`],
    shownAiLeads: [],
    roadmapConfirmed: false,
    lookAheadIndex: null,
  };
}

function roadmapIsOpen(session: Session): boolean {
  if (session.roadmapConfirmed) return false;
  const worked = (session.transcript ?? []).some((line) => line.who === "you" && line.k !== "roadmap" && line.k !== "plan");
  return !worked;
}

function roadmapPlanFor(
  session: Session,
  facts: { structural?: string[] | null; graded?: string[] | null; wordsMin?: number | null; wordsMax?: number | null; ghostBodies?: { title?: string | null; job?: string | null }[] | null },
) {
  if (session.sections.length) return roadmapFromStoredSections(session.sections);
  return buildStage2Roadmap({
    assignmentText: session.assignmentText,
    structural: facts.structural ?? null,
    graded: facts.graded ?? null,
    wordsMin: facts.wordsMin ?? null,
    wordsMax: facts.wordsMax ?? null,
    ghostBodies: facts.ghostBodies ?? null,
  });
}

/** How long leads wait for the model search terms before the keyword fallback. */
const TERMS_WAIT_MS = 15000;

export function CoachingLoop({
  paperId,
  stage,
  paperStage,
  assignmentPrompt,
  confirmedTopic = null,
  confirmedPrompt = null,
  storyAnswer = null,
  savedBeat = null,
  persist = true,
  stageProgress = [],
  onStageProgress,
  onNorthstar,
}: Props) {
  const router = useRouter();
  const [session, setSession] = useState<Session | null>(null);
  // Keep the latest session synchronously, so a lock-in click right after a
  // second Body note is saved doesn't close over the first-note snapshot.
  const sessionRef = useRef<Session | null>(null);
  sessionRef.current = session;
  // False until the saved session (or the Stage 1 assignment) has been read.
  // Before that, show a loading line, not the paste box: the confirmed
  // assignment is on its way and must not be asked for again.
  const [sessionLoaded, setSessionLoaded] = useState(false);
  const [liveDrafts, setLiveDrafts] = useState<Record<string, string>>({});
  const [liveSentenceRecords, setLiveSentenceRecords] = useState<Record<string, DraftSentenceRecord[]>>({});
  const [liveResumeScreen, setLiveResumeScreen] = useState<string | null>(null);
  const [liveFlowProgress, setLiveFlowProgress] = useState<string | null>(null);
  const [paperWelcomeStage, setPaperWelcomeStage] = useState<PaperWelcomeStage>("ready");
  const [entryRoadmap, setEntryRoadmap] = useState(true);
  const [roadmapJobsPending, setRoadmapJobsPending] = useState(false);
  // North star D: what Stage 1 learned (read-back, material key points, decision), for Stages 2-3.
  const [pctx, setPctx] = useState<PaperBrief | null>(null);
  const pctxRef = useRef<PaperBrief | null>(null);
  pctxRef.current = pctx;
  // PC-29 QA round 3: the Stage 2 opener (the plain-words assignment, "Earlier you picked …") waits
  // for the paper context instead of showing (and saying) the parsed-topic fallback first.
  const [pctxSettled, setPctxSettled] = useState(false);
  /** QA 4:57 PM: the entry fit check's lines, shown with the Stage 2 opener. */
  const [entryFit, setEntryFit] = useState<string[]>([]);
  /** The style + leader known so far (entry, then each checked note), so a note can change one half. */
  const fitPair = useRef<FitPair | null>(null);
  const [asideChips, setAsideChips] = useState<string[]>([]);
  useEffect(() => {
    clearPendingStage2(paperId);
  }, [paperId]);
  useEffect(() => {
    if (!persist || stage < 2 || stage > 3) return;
    let live = true;
    const cap = setTimeout(() => live && setPctxSettled(true), 5_000);
    void fetch(`/api/papers/${paperId}/intake/brief`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "context" }),
    })
      .then((r) => (r.ok ? (r.json() as Promise<PaperBrief & { ok?: boolean }>) : null))
      .then(async (d) => {
        if (live && d?.ok) setPctx(d);
        // QA 4:57 PM: the style + leader they already gave (Stage 1 ideas, an older pick) gets its
        // fit check once, on Stage 2 entry, shown inline with the opener before the Intro.
        // Fit-check is not a Stage 2 turn. Their idea is not rewritten or blocked.
      })
      .catch(() => undefined)
      .finally(() => {
        clearTimeout(cap);
        if (live) setPctxSettled(true);
      });
    return () => {
      live = false;
      clearTimeout(cap);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paperId, persist, stage]);
  useEffect(() => {
    if (!persist) {
      onNorthstar?.(false);
      return;
    }
    if (pctx?.northstar) onNorthstar?.(true);
    else if (pctx && pctx.northstar === false) onNorthstar?.(false);
  }, [persist, pctx?.northstar, pctx, onNorthstar]);
  const introReady = !persist || pctxSettled;
  const legacyStageBar = showLegacyStageBar({ demoMode: !persist, northstar: pctx?.northstar ?? (persist ? true : false) });
  // PC-28: the skeleton (ghost paper #1 shape, ghost #2 body titles) plus the student's own words.
  const skelSections = session?.sections ?? [];
  const skelWords: SkeletonWords = skeletonWordsFromSession(skelSections, session?.outlineDone ?? [], keptIdeas);
  const skeletonView = useSkeleton(paperId, {
    enabled: stage >= 2 && stage <= 3,
    fallbackText: session?.assignmentText ?? "",
    refreshKey: skelSections.map((item) => `${item.key}:${item.status}:${item.ideas.length}`).join("|"),
    outline:
      persist && skelWords.body?.locked
        ? { choices: [pctx?.decision?.answer ?? "", pctx?.leader?.answer ?? ""].filter(Boolean), bodyNotes: skelWords.body.notes }
        : null,
  });
  const skeleton = { view: skeletonView, words: skelWords, direction: pctx?.decision?.answer ?? null };
  // PC-30: The Skeleton (one per page, outside the chat) shows exactly this.
  usePublishSkeleton(
    paperId,
    sessionLoaded
      ? {
          view: skeletonView,
          words: skelWords,
          direction: skeleton.direction,
          sessionKeys: skelSections.map((item) => item.key),
          rows: paperSectionsFromLoop(skelSections),
          drafts: liveDrafts,
          sentenceRecords: liveSentenceRecords,
          resumeScreen: liveResumeScreen,
          flowProgressRaw: liveFlowProgress,
          waiting: skelSections.length ? null : "The assignment didn't name sections yet.",
        }
      : null,
  );
  // QA 1:11 AM #6/#8: Past chat reaches back to Stage 1 (and Stage 2 from Stage 3).
  const stage1Past = useStage1Past(paperId, persist);
  const stage2Past = withEarlier(stage1Past, pastLines(session?.transcript ?? [], session?.sections ?? []), "Earlier");
  const [idea, setIdea] = useState("");
  const [earlierLog, setEarlierLog] = useState<ChatLogEntry[]>([]);
  // Clear only the text that was sent: words typed while a reply was loading
  // stay in the box (QA 12:25 #4: a send was silently lost).
  const justSent = useRef("");
  const clearSent = (sent: string) => {
    justSent.current = sent.trim();
    const key = stanceDraftKey(sessionRef.current?.sections[active]?.key);
    if (key) {
      delete unsentDrafts.current[key];
      clearLocalDraft(paperId, key);
      if (persist) void persistField(paperId, { fieldKey: key, text: "", submitted: false, resume: draftPointer({ stage: 2, sectionKey: sessionRef.current?.sections[active]?.key ?? null }) });
    }
    setIdea((cur) => (cur.trim() === sent.trim() ? "" : cur));
  };
  // The box empties on send; a note that wasn't saved goes back unless they typed something new.
  const restore = (sent: string) => setIdea((cur) => (cur.trim() ? cur : sent));
  const replacingClaim = useRef(false);
  const outlineDrafts = useRef<Record<string, string>>({});
  // A thin-note hint belongs to the turn it was shown on (QA 10:38 #6).
  const [thinState, setThinState] = useState<{ text: string; turn: string } | null>(null);
  const [active, setActive] = useState(0);
  const [moving, setMoving] = useState(false);
  const [openingPapers, setOpeningPapers] = useState(false);
  const [outlineSaving, setOutlineSaving] = useState(false);
  // Server copies of each section's unsent Stage 2 note, from the last load.
  const unsentDrafts = useRef<Record<string, { text: string; updatedAt: string | null }>>({});
  const unsentFor = (sectionKey: string | null | undefined): string => {
    const draftKey = stanceDraftKey(sectionKey);
    return draftKey ? newerDraftText(readLocalDraft(paperId, draftKey), unsentDrafts.current[draftKey] ?? null) : "";
  };
  const noteStatus = useDraftSave({
    paperId,
    fieldKey: stanceDraftKey(session?.sections[active]?.key) ?? "stance:note:draft",
    text: idea,
    enabled: persist && stage === 2 && Boolean(session),
    localCopy: true,
    resume: draftPointer({ stage: 2, sectionKey: session?.sections[active]?.key ?? null }),
  });
  // Moving to another section brings back that section's unsent note (if the box is empty).
  const activeKey = session?.sections[active]?.key ?? null;
  useEffect(() => {
    if (stage !== 2 || !sessionLoaded || !activeKey) return;
    const unsent = unsentFor(activeKey);
    if (unsent.trim() && unsent.trim() !== justSent.current) setIdea((cur) => (cur.trim() ? cur : unsent));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- per section, not per keystroke
  }, [stage, sessionLoaded, activeKey, paperId]);
  const paste = usePasteMeta();
  // The shell passes a fresh stageProgress array on every render. Read it from
  // a ref so a parent re-render does not reload the saved session over the
  // student's live progress (it reset Stance to the first section's leads).
  const relevance = useRef<{ key: string; verdict: Promise<boolean | null> } | null>(null);
  const [checkingLogic, setCheckingLogic] = useState(false);
  const [answering, setAnswering] = useState(false);
  /** PC-31 t213u: her live "thinking" line while an answer streams in. */
  const [answerStatus, setAnswerStatus] = useState<string | null>(null);
  const syncChain = useRef<Promise<unknown>>(Promise.resolve());
  /** Intent checks by section|ask|text; a pause in typing starts one, the send reuses it. */
  const intentCache = useRef(new Map<string, Promise<StanceIntent>>());
  /** Fit checks already started this visit (the session events keep them across reloads). */
  const fitAsked = useRef(new Set<string>());
  const stageProgressRef = useRef(stageProgress);
  useEffect(() => {
    stageProgressRef.current = stageProgress;
  }, [stageProgress]);
  // PC-30: a section picked in The Skeleton. From another page it arrives as ?section=key (read
  // once, then dropped from the URL); on this page as a request. Stage 2 opens that section (the
  // same as the section buttons); both stages then scroll to it and put the cursor in the box.
  const skeletonAsk = useRef<string | null>(null);
  // Clear ?section as soon as it appears (including a Stage 2 → 3 jump). Persist the key in
  // sessionStorage so a remount after the URL is already clean still opens that section.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const storeKey = pendingSectionStorageKey(paperId);
    const fromUrl = new URLSearchParams(window.location.search).get("section");
    const key = fromUrl || skeletonAsk.current || sessionStorage.getItem(storeKey);
    if (!key) return;
    skeletonAsk.current = key;
    sessionStorage.setItem(storeKey, key);
    if (fromUrl) window.history.replaceState(window.history.state, "", withoutSectionQuery(window.location.href));
  }, [stage, paperId]);
  useEffect(() => {
    if (!sessionLoaded) return;
    const storeKey = pendingSectionStorageKey(paperId);
    const key = skeletonAsk.current || (typeof window !== "undefined" ? sessionStorage.getItem(storeKey) : null);
    if (!key) return;
    skeletonAsk.current = null;
    if (typeof window !== "undefined") {
      sessionStorage.removeItem(storeKey);
      if (new URLSearchParams(window.location.search).has("section")) {
        window.history.replaceState(window.history.state, "", withoutSectionQuery(window.location.href));
      }
    }
    revealSection(stage, key);
  }, [sessionLoaded, stage, paperId]);
  useSectionRequests(stage, (req) => {
    if (!session || stage !== 2) return;
    const index = session.sections.findIndex((item) => item.key === req.section);
    if (index < 0 || index === active) return;
    setActive(index);
    commit({ ...session, activeIndex: index });
  });

  useEffect(() => {
    let cancelled = false;
    const savedRaw = readScoped(storageName(paperId), storageKey(paperId));
    const saved = savedRaw ? (JSON.parse(savedRaw) as Session) : null;
    const finish = (
      base: Session | null,
      drafts: { fieldKey: string; text: string; updatedAt?: string | null }[],
      sectionKey?: string | null,
      resume?: { stage?: number; screen?: string | null } | null,
      sentenceRecords?: Record<string, DraftSentenceRecord[]> | null,
    ) => {
      if (cancelled) return;
      const draftMap = paperDraftsFromRows(drafts);
      const recordsMap = sentenceRecordsFromAutosavePayload({ sentenceRecords, drafts });
      const flowRaw = flowProgressRawFromAutosavePayload({ drafts });
      const screen = resume?.screen ?? null;
      setLiveDrafts(draftMap);
      setLiveSentenceRecords(recordsMap);
      setLiveResumeScreen(screen);
      setLiveFlowProgress(flowRaw);
      setPaperWelcomeStage(
        resolvePaperWelcomeStage({
          resumeScreen: screen,
          flowProgressRaw: flowRaw,
          hasDraft: Object.keys(draftMap).length > 0,
          emptySection: base?.sections ? emptyConfirmedTitles(base.sections, draftMap).length > 0 : false,
        }),
      );
      setSessionLoaded(true);
      if (!base?.sections) {
        const text = assignmentPrompt?.trim() || "";
        setSession(text ? freshSession(text) : null);
        return;
      }
      const incoming = assignmentPrompt?.trim() || "";
      if (incoming && !base.assignmentText?.trim()) {
        const extraction = extractLesson(incoming);
        base.assignmentText = incoming;
        base.extraction = extraction;
      }
      // QA #95: if Stance was built from the old Intro/Body/Conclusion trio and
      // no section is locked, rebuild from the sheet's section list.
      if (incoming) {
        const planned = assignmentSections({ sheetText: incoming });
        const untouched = base.sections.every((s) => s.status === "open" && !(s.ideas ?? []).length && s.loopStep !== "confirmed");
        const keys = base.sections.map((s) => s.key).join(",");
        const want = planned.map((s) => s.key).join(",");
        // Keep a saved named list. If the sheet named none and the student has
        // not named any (planned empty / sections empty), do not invent a default outline.
        if (untouched && planned.length && keys !== want) {
          const extraction = base.extraction ?? extractLesson(incoming);
          base.sections = buildSections(extraction, incoming);
          base.extraction = extraction;
          base.activeIndex = 0;
        }
      }
      base.sections = applyOutlineDrafts(base.sections, drafts).map((section) => {
        if (section.loopStep !== "logic_check" || section.ideas.length === 0) return section;
        const refreshed = refreshStoredLogic(section, {
          assignmentText: base.assignmentText,
          rubricRef: section.rubricRef,
          mode: section.mode,
        });
        return { ...section, ideas: refreshed.ideas, logic: refreshed.logic };
      });
      const healed = healStuckOutlineSession({
        // The paper's own stage, never the URL's: opening /stage/N must not confirm sections.
        currentStage: Math.min(stage, paperStage ?? stage),
        progress: stageProgressRef.current,
        sections: base.sections,
        resume,
        // North-star Stance does not get repaired into Outline. Legacy and demo still do.
        stayInStance: persist && pctxRef.current?.northstar !== false,
      });
      if (healed.healed && healed.resume) {
        base.sections = healed.sections;
        if (persist) {
          void persistField(paperId, {
            fieldKey: "loop_session",
            text: JSON.stringify(base),
            submitted: true,
            resume: healed.resume,
            session: base,
          });
        }
      }
      for (const section of base.sections) {
        outlineDrafts.current[section.key] = keptIdeas(section.ideas).join("\n");
      }
      setSession(base);
      // Stage 2: unsent notes come back in the box, per paper, section and
      // device (the newer of this browser's copy and the server's), never over
      // anything typed already (QA 6:53 PM #1). The server copies are kept so
      // switching sections restores each one.
      unsentDrafts.current = {};
      for (const d of drafts) if (/^stance:.+:draft$/.test(d.fieldKey)) unsentDrafts.current[d.fieldKey] = { text: d.text, updatedAt: d.updatedAt ?? null };
      setEarlierLog(parseChatLog(drafts.find((d) => d.fieldKey === CHAT_LOG_KEY)?.text));
      // PC-30: The Skeleton sent them here for one section (?section=key): that one opens.
      const asked = skeletonAsk.current ?? (typeof window !== "undefined" ? sessionStorage.getItem(pendingSectionStorageKey(paperId)) : null);
      if (asked && !skeletonAsk.current) skeletonAsk.current = asked;
      if (asked && stage === 2 && base.sections.some((item) => item.key === asked)) sectionKey = asked;
      let index = sectionKey ? base.sections.findIndex((item) => item.key === sectionKey) : base.activeIndex ?? 0;
      // The resume pointer belongs to another stage (e.g. Stage 3 after a trip
      // there): open the section the student left an unsent note in.
      if (stage === 2 && resume?.stage !== 2 && !(asked && sectionKey === asked)) {
        const waiting = unsentSection(base.sections.map((item) => item.key), (key) => unsentFor(key));
        if (waiting >= 0) index = waiting;
      }
      // A locked section has no choices. Pick up the first section that still needs attention.
      if (stage === 2) index = resumeCoachingIndex(base.sections, index);
      setActive(index >= 0 ? index : 0);
      const unsent = stage === 2 ? unsentFor(base.sections[index >= 0 ? index : 0]?.key) : "";
      if (unsent.trim() && unsent.trim() !== justSent.current) setIdea((cur) => (cur.trim() ? cur : unsent));
    };
    if (!persist) {
      finish(saved, []);
      return;
    }
    void fetch(`/api/papers/${paperId}/autosave`)
      .then(async (res) => (res.ok ? res.json() : null))
      .then((data: { session?: Session; drafts?: { fieldKey: string; text: string }[]; resume?: { stage?: number; screen?: string | null; sectionKey?: string }; sentenceRecords?: Record<string, DraftSentenceRecord[]> } | null) => {
        const remote = data?.session?.sections ? data.session : data?.session ?? null;
        finish(preferSessionOnReload(remote, saved), data?.drafts ?? [], data?.resume?.sectionKey, data?.resume, data?.sentenceRecords ?? null);
      })
      .catch(() => finish(saved, []));
    return () => {
      cancelled = true;
    };
  }, [paperId, assignmentPrompt, persist, stage]);

  useEffect(() => {
    if (!session) return;
    writeScoped(storageName(paperId), JSON.stringify(session));
  }, [paperId, session]);

  // A resolved style opens on the teach card. A section already teaching stays there after reload.
  useEffect(() => {
    const base = sessionRef.current;
    if (!base) return;
    const pick = pctx?.decision?.pick ?? null;
    const topic = pctx?.decision?.answer ?? pctx?.startingPoint?.ideas ?? null;
    const real = pick ? conceptTeachCard({ decision: { pick, answer: pctx?.decision?.answer ?? "" } }, "lesson_concept") : null;
    const parts = real?.qualities.slice(0, 3) ?? [];
    let changed = false;
    const sections = base.sections.map((item) => {
      const nextOpen = nextSectionOpening(item, { pick, topic });
      let updated = item;
      if (nextOpen.loopStep === "teach" && nextOpen.concept && (item.loopStep !== "teach" || item.concept !== nextOpen.concept)) {
        changed = true;
        updated = { ...updated, concept: nextOpen.concept, loopStep: "teach", teachStatus: updated.teachStatus === "not_applicable" ? null : updated.teachStatus };
      }
      if (!real || isPlaceholderConcept(real.concept) || updated.mode !== "lesson" || !updated.concept || !isPlaceholderConcept(updated.concept)) return updated;
      if (updated.taught?.concept === real.concept && (updated.taught.parts ?? []).join("|") === parts.join("|")) return updated;
      changed = true;
      return { ...updated, taught: { concept: real.concept, parts, definition: real.definition } };
    });
    if (!changed) return;
    const next = { ...base, sections };
    commit(next);
    if (!persist) return;
    void persistField(paperId, { fieldKey: "loop_session", text: JSON.stringify(next), submitted: true, session: next });
  }, [paperId, persist, pctx?.decision?.pick, pctx?.decision?.answer, pctx?.startingPoint?.ideas, session]);

  useEffect(() => {
    if (!persist || !session) return;
    const cards = session.sections.flatMap((item) => sectionLogicCards(item));
    const merged = persistedCoachingLog({
      earlier: earlierLog,
      transcript: session.transcript ?? [],
      asideParas: session.aside?.paras,
      asideSectionKey: session.aside?.k,
      cards,
    });
    const json = serializeChatLog(merged);
    if (!merged.length || json.length > 49_000) return;
    const t = window.setTimeout(() => {
      void persistField(paperId, { fieldKey: CHAT_LOG_KEY, text: json });
    }, 400);
    return () => window.clearTimeout(t);
  }, [persist, session, earlierLog, paperId]);

  useEffect(() => {
    if (!session) return;
    const bounce = productStageBounce({
      stage,
      progress: stageProgress,
      sections: session.sections,
    });
    if (bounce === "stance") {
      router.replace(`/app/papers/${paperId}/stage/2`);
    }
  }, [paperId, router, session, stage, stageProgress]);

  const section = session?.sections[active];
  const turnKey =
    stage === 2 && section
      ? `${section.key}:${section.loopStep}:${section.logicRevealed ? 1 : 0}:${section.status}`
      : `stage${stage}:${(session?.outlineDone ?? []).length}`;
  const thinNote = thinState && thinState.turn === turnKey ? thinState.text : null;
  function setThinNote(text: string | null) {
    setThinState(text ? { text, turn: turnKey } : null);
  }
  const totals = useMemo(
    () => summarizeCountedAnswers(session?.answers ?? []),
    [session?.answers],
  );
  // A natural library query per section from the model (QA 2:31 #3c), fetched
  // for ALL sections in one call as soon as Stage 2 loads and cached per paper
  // (QA 3:35 C), so the leads show their final terms with no visible swap. The
  // keyword builder fills in only if the model can't answer in time.
  // QA 3:26 AM #1: the assignment's real question for every prompt check (never a stored sources line).
  const realQuestion = assignmentQuestion({ prompt: confirmedPrompt, raw: session?.assignmentText ?? "", topic: confirmedTopic });
  const termTopic = realQuestion || confirmedTopic?.trim() || "";
  const termSections = useMemo(
    () => (session?.sections ?? []).map((s) => ({ key: s.key, title: s.title, needs: s.needs })),
    [session?.sections],
  );
  const termCacheKey = termTopic && termSections.length ? `${termTopic}\u0001${termSections.map((s) => s.key).join(",")}` : "";
  const [searchTerms, setSearchTerms] = useState<{ key: string; map: Record<string, string> }>({ key: "", map: {} });
  const termsAsked = useRef("");
  // While the model's search terms are on the way (up to ~15s), leads wait
  // behind a quiet placeholder instead of showing keyword terms that swap
  // later (QA 4:42 #3). After that, the keyword fallback shows.
  const [termsWait, setTermsWait] = useState("");
  useEffect(() => {
    if (stage < 2 || !termCacheKey || termsAsked.current === termCacheKey || signedOut()) return;
    termsAsked.current = termCacheKey;
    const cacheName = `searchTerms:${paperId}`;
    try {
      const cached = JSON.parse(readScoped(cacheName) ?? "null") as { key?: string; map?: Record<string, string> } | null;
      if (cached?.key === termCacheKey && cached.map && Object.keys(cached.map).length) {
        setSearchTerms({ key: termCacheKey, map: cached.map });
        return;
      }
    } catch {
      /* ignore a bad cache */
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 22000);
    setTermsWait(termCacheKey);
    const giveUp = setTimeout(() => setTermsWait((k) => (k === termCacheKey ? "" : k)), TERMS_WAIT_MS);
    void fetch(`/api/papers/${paperId}/stance/search-term`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ topic: termTopic.slice(0, 500), sections: termSections.slice(0, 12) }),
      signal: controller.signal,
    })
      .then((res) => (res.ok ? (res.json() as Promise<{ queries?: Record<string, unknown> }>) : null))
      .then((data) => {
        const map: Record<string, string> = {};
        for (const [k, v] of Object.entries(data?.queries ?? {})) if (typeof v === "string" && isCleanQuery(v)) map[k] = v;
        if (!Object.keys(map).length) return;
        setSearchTerms({ key: termCacheKey, map });
        writeScoped(cacheName, JSON.stringify({ key: termCacheKey, map }));
      })
      .catch(() => undefined)
      .finally(() => {
        clearTimeout(timer);
        clearTimeout(giveUp);
        setTermsWait((k) => (k === termCacheKey ? "" : k));
      });
  }, [stage, termCacheKey, termTopic, termSections, paperId]);
  const voice = voiceNoteForStage(stage, {
    naturalWords: totals.naturalWords,
    pastedShare: totals.pastedShare,
    hasBaseline: totals.hasBaseline,
  });
  const pauHandoff = useSkeletonPauHandoff(paperId);

  if (!session) {
    if (pauHandoff) {
      return (
        <div className="mx-auto max-w-3xl pb-24">
          <SkeletonPauHandoffChat paperId={paperId} stage={stage} handoff={pauHandoff} />
        </div>
      );
    }
    if (!sessionLoaded) {
      return (
        <p className="text-sm text-rw-ink/70" role="status">
          Pau is pulling up your confirmed assignment…
        </p>
      );
    }
    return (
      <AssignmentSeed
        paperId={paperId}
        onUse={(text) => {
          setSession(freshSession(text));
          setActive(0);
        }}
      />
    );
  }

  const lesson = session.extraction.lesson;
  const subject = coachingSubject({
    confirmedTopic,
    confirmedPrompt: realQuestion || confirmedPrompt,
    concept: lesson.concepts[0]?.term,
    assignmentText: session.assignmentText,
  });
  const locks = stage5Locked(session.sections);
  const skipped = session.sections.filter((item) => item.status === "skipped");

  function commit(next: Session) {
    sessionRef.current = next;
    writeScoped(storageName(paperId), JSON.stringify(next));
    setSession(next);
  }

  // Taps in Stance (teach pick, lead pick, lock-in, logic check) used to live only
  // on this device, so a reload fell back to the last typed note. Each one now
  // saves the session too, in order, so the server copy is never older.
  function syncSession(next: Session, sectionKey: string) {
    if (!persist || stage !== 2) return;
    syncChain.current = syncChain.current.then(() =>
      persistField(paperId, {
        fieldKey: "stance:step",
        text: sectionKey,
        resume: { stage: 2, sectionKey, screen: "stance" },
        session: next,
      }),
    );
  }

  function updateSection(key: string, patch: Partial<RuntimeSection>, extra?: Partial<Session>, replacingIdeas = false) {
    const base = sessionRef.current ?? session;
    if (!base) return;
    const next = applySectionPatch(base, key, patch, extra, replacingIdeas);
    commit(next);
    syncSession(next, key);
  }

  function log(event: string) {
    const raw = readScoped(storageName(paperId), storageKey(paperId));
    const current = raw ? (JSON.parse(raw) as Session) : sessionRef.current ?? session;
    if (!current) return;
    commit({ ...current, events: [...current.events, event] });
  }

  function onPasteOffer(offer: PasteOffer) {
    const base = sessionRef.current ?? session;
    if (!base || !offer.text.trim()) return;
    if (offer.field === "assignment") {
      const nextText = applyPaste(base.assignmentText ?? "", offer.text);
      const next = { ...base, assignmentText: nextText };
      commit(next);
      void saveLoop(next, "loop_session", nextText, { stage: 2, sectionKey: section?.key });
      return;
    }
    const key = offer.sectionKey;
    const draftKey = stanceDraftKey(key);
    // The visible box is this section's Reply to Pau field. A leftover offer for
    // another section must not write a hidden draft or a no-op paste.
    const visible = replyBoxAfterPaste(offer, section?.key);
    if (!visible || !key || !draftKey) return;
    unsentDrafts.current[draftKey] = { text: visible, updatedAt: new Date().toISOString() };
    setIdea(() => applyPaste("", offer.text));
    if (persist) {
      void persistField(paperId, {
        fieldKey: draftKey,
        text: visible,
        submitted: false,
        resume: draftPointer({ stage: 2, sectionKey: key }),
      });
    }
  }

  function rememberVoice(who: "you" | "pau", text: string) {
    const base = sessionRef.current ?? session;
    if (!base) return;
    const clean = text.replace(/\s+/g, " ").trim();
    if (!clean) return;
    const prev = base.transcript ?? [];
    if (prev.some((line) => line.who === who && line.text.replace(/\s+/g, " ").trim() === clean)) return;
    const key = section?.key ?? "voice";
    const next: Session = { ...base, transcript: appendLines(prev, [{ k: key, who, text: clean }]) };
    commit(next);
    void saveLoop(next, "loop_session", clean, { stage: 2, sectionKey: section?.key });
  }

  async function saveLoop(next: Session, fieldKey: string, text: string, resume: { stage: number; sectionKey?: string }) {
    if (!persist) return true;
    await syncChain.current;
    const sessionRow = fieldKey === "loop_session";
    const ok = await persistField(paperId, {
      fieldKey,
      text: sessionRow ? JSON.stringify(next) : text,
      submitted: true,
      resume: { ...resume, screen: "stance" },
      session: next,
    });
    if (!ok) setThinNote("Couldn't save. Your note is still here.");
    return ok;
  }

  async function persistAndGo(progress: StageProgressRow[], nextStage: number) {
    setMoving(true);
    const saved = await onStageProgress?.(progress, nextStage);
    if (saved === false) {
      setMoving(false);
      return;
    }
    if (nextStage !== stage) {
      router.push(`/app/papers/${paperId}/stage/${nextStage}`);
    } else {
      setMoving(false);
    }
  }

  async function continueAfterLogic(choice: "pass" | "keep" | "continued", more: LoopLine[] = []) {
    const base = sessionRef.current ?? session;
    if (!base || !section) return;
    let transcript = appendLines(base.transcript, more);
    const sections = base.sections.map((item, index) =>
      index === active
        ? {
            ...item,
            status: "confirmed" as const,
            loopStep: "confirmed" as const,
            continued: choice === "continued",
          }
        : item,
    );
    const target = sectionContinueTarget(sections, active);
    const legacyOutline = showLegacyStageBar({
      demoMode: !persist,
      northstar: pctxRef.current?.northstar ?? null,
    });
    let exit = resumeAfterStanceLock({
      legacyOutline,
      target: target.kind,
      sectionKey: target.kind === "section" ? sections[target.index]?.key ?? null : section.key,
    });
    const result = exit.leaveToPapers
      ? { blocked: false as const, nextStage: 2, progress: stageProgress }
      : progressAfterLogicContinue(stageProgress, target.kind === "section" ? "section" : "outline");
    const nextIndex = target.kind === "section" ? target.index : active;
    const hadLesson = Boolean(section.concept) || Boolean(section.taught?.concept);
    const recapTeach = recapTeachFor({
      concept: section.concept,
      title: section.title,
      job: section.needs,
      assignment: base.assignmentText,
      rubricRef: section.rubricRef,
      taught: section.taught,
      decision: hadLesson ? pctxRef.current?.decision ?? null : null,
    });
    const recapLines = recapTeach ? sectionRecapLines(recapTeach) : [];
    const step = lockAdvance({ hasRecap: recapLines.length > 0, target: target.kind, active, nextIndex });
    if (recapLines.length && recapTeach) {
      transcript = appendLines(transcript, recapLines.map((text) => ({ k: section.key, who: "pau" as const, text })));
      sections[active] = {
        ...sections[active]!,
        recap: "ask",
        taught: { concept: recapTeach.concept, parts: recapTeach.parts, definition: recapTeach.definition },
      };
      // Reload opens this recap, not the next section. Chips stay with the ask.
      exit = { ...exit, resume: { ...exit.resume, sectionKey: section.key } };
    } else if (step.announceNext && target.kind === "section") {
      const next = sections[nextIndex];
      if (next) transcript = appendLines(transcript, [{ k: next.key, who: "pau", text: sectionLockTransition(next.title) }]);
    }
    // "Continue anyway" after a flag: a short acknowledgement in her next turn.
    const ack =
      choice === "continued" && target.kind === "section"
        ? `Okay, we'll keep going. I flagged your ${section.title.toLowerCase()} so you can come back to it before you draft.`
        : null;
    if (ack) transcript = appendLines(transcript, [{ k: sections[nextIndex]!.key, who: "pau", text: ack }]);
    const aside = ack ? null : base.aside ?? null;
    commit({
      ...base,
      sections,
      transcript,
      aside,
      activeIndex: step.activeIndex,
      events: [
        ...base.events,
        choice === "continued" ? "logic_strong_continued" : "section_confirmed",
        ...(recapLines.length ? ["section_recap_shown"] : []),
      ],
    });
    setActive(step.activeIndex);
    const save = lockSave(step, section.key);
    const savedSession = { ...base, sections, transcript, aside, activeIndex: save.activeIndex };
    if (sections[active]?.recap === "ask") {
      if (persist) {
        await syncChain.current;
        await persistField(paperId, {
          fieldKey: "loop_session",
          text: JSON.stringify(savedSession),
          submitted: true,
          resume: exit.resume,
          session: savedSession,
        });
      }
      return;
    }
    if (target.kind === "section" && sections[active]?.recap === "done") {
      const next = sections[nextIndex];
      if (next) transcript = appendLines(transcript, [{ k: next.key, who: "pau", text: sectionLockTransition(next.title) }]);
    }
    if (save.openPapers || exit.leaveToPapers) {
      const readyResume = save.resume ?? exit.resume;
      openMyPapers({
        opening: () => setOpeningPapers(true),
        push: () => router.push("/app"),
        beforePush:
          persist && readyResume
            ? async () => {
                await syncChain.current;
                await persistField(paperId, {
                  fieldKey: "loop_session",
                  text: JSON.stringify(savedSession),
                  submitted: true,
                  resume: readyResume,
                  session: savedSession,
                });
              }
            : undefined,
        save: () => {
          if (!persist) return Promise.resolve(true);
          const run = () =>
            persistField(paperId, {
              fieldKey: "loop_session",
              text: JSON.stringify(savedSession),
              submitted: true,
              session: savedSession,
              resume: readyResume,
            });
          const next = syncChain.current.then(run);
          syncChain.current = next.then(() => undefined);
          return next;
        },
      });
      return;
    }
    if (persist) {
      await syncChain.current;
      await persistField(paperId, {
        fieldKey: "loop_session",
        text: JSON.stringify(savedSession),
        submitted: true,
        resume: exit.resume,
        session: savedSession,
      });
    }
    persistAndGo(result.progress, result.nextStage);
    if (stage >= 2 && stage <= 4 && session) {
      requestHiddenDraftMilestone(paperId, {
        trigger: "section_complete",
        stage,
        promptType: session.extraction.promptType,
        storyAngle: lesson.statement,
        thesis: session.answers.map((answer) => answer.text).slice(-1)[0] ?? "",
        sections: sections.map((item) => ({
          key: item.key,
          title: item.title,
          kind: item.kind,
          ideas: item.ideas,
        })),
      });
    }
  }

  function continueProductStage() {
    const result = advanceProductStage(stageProgress, stage);
    persistAndGo(result.progress, result.nextStage);
    if (stage === 3 && session) {
      requestHiddenDraftMilestone(paperId, {
        trigger: "outline_approved",
        stage: 3,
        promptType: session.extraction.promptType,
        storyAngle: lesson.statement,
        thesis: session.answers.map((answer) => answer.text).slice(-1)[0] ?? "",
        sections: session.sections.map((item) => ({
          key: item.key,
          title: item.title,
          kind: item.kind,
          ideas: item.ideas,
        })),
      });
    }
  }


  // ── Stage 2 turns (PLAN.md 9). Same transitions as the old panels; each
  // also records the exchange so the chat rebuilds after a reload.
  const withLines = (more: LoopLine[]) => appendLines(sessionRef.current?.transcript ?? session?.transcript, more);

  /**
   * Content, or a request/question to Pau? Model first, rules if it fails.
   * Same words + same ask reuse the check already started while typing (QA 8:08 PM).
   */
  function classifyIntent(text: string, ask: string): Promise<StanceIntent> {
    const rules = rulesStanceIntent(text);
    // Explicit help/questions already have a safe deterministic intent. Don't
    // make the student wait for a model to repeat that decision.
    if (rules !== "content" || !needsModel(text)) return Promise.resolve(rules);
    const key = intentKey(section?.key ?? "", ask, text);
    const hit = intentCache.current.get(key);
    if (hit) return hit;
    if (intentCache.current.size > 24) intentCache.current.clear();
    const run = fetchIntent(text, ask, rules);
    intentCache.current.set(key, run);
    return run;
  }

  async function fetchIntent(text: string, ask: string, rules: StanceIntent): Promise<StanceIntent> {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), STANCE_INTENT_CLIENT_MS);
      const res = await fetch(`/api/papers/${paperId}/stance/intent`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text.slice(0, 4000), ask: ask.slice(0, 1000), section: section?.title ?? "" }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!res.ok) return rules;
      const data = (await res.json()) as { intent?: StanceIntent };
      return finalStanceIntent(data.intent ?? null, rules);
    } catch {
      return rules;
    }
  }

  /** A request or question is answered in her next turn and never saved as a note. */
  /** Her real answer (content question, "idk", a vague note), from the paper context; null = fall back. */
  /** Their own words so far (notes and answers): never counted as ghost overlap. */
  function studentNotes(): string {
    const cur = sessionRef.current ?? session;
    if (!cur) return "";
    return [...cur.answers.map((x) => x.text), ...cur.sections.flatMap((x) => keptIdeas(x.ideas))].join("\n");
  }

  async function coachAnswer(mode: CoachMode, message: string, sectionTitle: string, ask: string): Promise<string[] | null> {
    try {
      // PC-31 t213u: streamed, with her live steps as the busy line ("Searching for …", "Reading …").
      const d = await fetchPauAnswer(
        `/api/papers/${paperId}/coach/answer`,
        { mode, message: message.slice(0, 2000), stage: stage === 3 ? 3 : 2, section: sectionTitle, ask: ask.slice(0, 1000), notes: studentNotes().slice(0, 8000) },
        { kind: statusKindFor(mode), idleMs: 22_000, maxMs: 55_000, onStatus: (line) => setAnswerStatus(line) },
      );
      setAnswerStatus(null);
      if (!d?.paras?.length) return null;
      const raw = d.paras.map((p) => oneQuip(p));
      const kept = raw.map((p) => dropInventedClaims(p)).filter((p) => p.length > 0);
      const spoken = kept.length ? kept : unsureTeachAsk(sectionTitle);
      const src = !kept.length ? null : sourcesLine(d.sources);
      return [...spoken, ...(src ? [src] : [])];
    } catch {
      return null;
    }
  }

  /**
   * PC-32 FIT CHECK (Colton t227u): a note that names a style and a leader gets a quick fit check,
   * once per pair. Solid: one affirming line. Weak: kind feedback, the concept in plain words,
   * 1-2 better fits, theirs to keep (their note is never changed). Runs after the save, so the
   * flow never waits on it; the lines join the chat above the next ask.
   */
  /** POST /coach/fit for one pair (the server keeps each result: once per pair, reload-safe). */
  async function fetchFit(pair: FitPair, source: "entry" | "note", note?: string): Promise<{ verdict?: string | null; paras?: string[] } | null> {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 9000);
      const res = await fetch(`/api/papers/${paperId}/coach/fit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pair, source, ...(note ? { note: note.slice(0, 4000) } : {}) }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      return res.ok ? ((await res.json()) as { verdict?: string | null; paras?: string[] }) : null;
    } catch {
      return null;
    }
  }

  /** Stage 2 entry: the pair from Stage 1 (or an older pick), checked once and shown with the opener. */
  async function entryFitCheck(ctx: PaperBrief, alive: () => boolean) {
    const pair = fitPairFromContext(ctx, sessionRef.current?.assignmentText ?? "");
    if (!pair) return;
    fitPair.current = pair;
    fitAsked.current.add(fitKey(pair));
    const d = await fetchFit(pair, "entry");
    if (alive() && d?.paras?.length) setEntryFit(d.paras);
  }

  /**
   * A later Stage 2 note that introduces or changes the pair gets its own fit check, once per pair.
   * Their note is never changed; the lines join the chat above the next ask.
   */
  async function fitCheck(note: string, sectionKey: string) {
    if (stage !== 2) return;
    const pair = fitPairForNote(note, fitPair.current, sessionRef.current?.assignmentText ?? "");
    if (!pair) return;
    const key = fitKey(pair);
    const base0 = sessionRef.current ?? session;
    if (!base0 || base0.events.includes(key) || fitAsked.current.has(key)) return;
    fitAsked.current.add(key);
    fitPair.current = pair;
    const d = await fetchFit(pair, "note", note);
    const base = sessionRef.current;
    if (!d?.paras?.length || !base) return;
    const next: Session = {
      ...base,
      transcript: appendLines(base.transcript, d.paras.map((text): LoopLine => ({ k: sectionKey, who: "pau", text }))),
      events: [...base.events, key, `stance_fit_${d.verdict ?? "none"}`],
    };
    commit(next);
    syncSession(next, sectionKey);
  }

  /** Which answer mode a non-content message gets (QA 11/23: answer content, turn "idk" into points/options). */
  function answerModeFor(intent: StanceIntent, text: string): CoachMode | null {
    // PC-31: "write my intro" gets her reframe (a question about their point); "find me examples" gets real research.
    if (isWriteRequest(text)) return "reframe";
    if (RESEARCH_ASK.test(text)) return "research";
    if (SUMMARY_ASK.test(text) || wantsMaterialContext(text)) return "summary";
    if (intent === "content_question") return "answer";
    if (intent === "request_help" || isLostSaying(text)) return "lost";
    return null;
  }

  async function onAside(intent: StanceIntent, turn: IntentTurn, more: LoopLine[], forced?: "vague" | "off_task" | "unsure" | "direction" | "job") {
    if (!session || !section) return;
    const said = more.filter((l) => l.who === "you").map((l) => l.text).join(" ");
    const ask = more.find((l) => l.who === "pau")?.text ?? "";
    const jobTurn = forced === "job";
    const unsure = !jobTurn && (forced === "unsure" || unsureReply(said));
    // "Ask me questions" stays in the chat. It does not open lead cards.
    // An unsure reply never reaches the model: that path invented their note.
    const mode = jobTurn || forced === "vague" || forced === "off_task" || forced === "direction" || unsure ? null : (forced ?? answerModeFor(intent, said));
    // "just tell me some options": the Stage 1 options again, as chips (QA 6:03 AM).
    const again = isOptionsRequest(said) ? optionsAgain(pctx?.options?.options, pctx?.options?.people) : null;
    setAnswering(true);
    let answered: string[] | null = null;
    try {
      answered = again ? again.paras : mode ? await coachAnswer(mode, said, section.title, ask) : null;
    } finally {
      setAnswering(false);
    }
    setAsideChips(again ? again.chips : []);
    const paras = jobTurn
      ? jobTeachAsk(section.title, section.needs)
      : forced === "vague"
      ? [THIN_NOTE]
      : unsure
        ? unsureTeachAsk(section.title)
      : forced === "direction"
        ? [directionAsk(pickedTeachOption(said) ?? "that")]
      : forced === "off_task"
        ? [OFF_TOPIC_ASIDE]
        : (answered ?? intentReply(intent === "content" ? "request_help" : intent, { turn, section, text: said }));
    const back = forced === "off_task" ? `Back to ${sectionInSentence(section.title)}. Your call is below.` : null;
    const spoken = back ? [...paras, back] : paras;
    // Never the same answer twice in a row for the same words (QA 2:08 #4).
    const prior = session.transcript ?? [];
    const tail = prior.slice(-(more.length + spoken.length));
    const same =
      tail.length === more.length + spoken.length &&
      [...more.filter((l) => l.who !== "pau"), ...spoken.map((text) => ({ who: "pau" as const, text, k: section.key }))]
        .map((l) => `${l.who}:${l.text}`)
        .every((sig) => tail.some((l) => `${l.who}:${l.text}` === sig));
    if (same) {
      clearSent(idea);
      return;
    }
    // Append-only history: her answer is saved in the transcript (it survives
    // the next turn and a reload); the aside marker only shapes her next ask.
    const transcript = withLines([...more, ...paras.map((text): LoopLine => ({ k: section.key, who: "pau", text })), ...(back ? [{ k: section.key, who: "pau" as const, text: back }] : [])]);
    const moveToProbe = intent === "request_probe" && (turn === "teach_card" || turn === "mirror");
    const askedForSources = RESEARCH_ASK.test(said) || SUMMARY_ASK.test(said);
    const next: Session = {
      ...session,
      transcript,
      aside: { k: section.key, at: transcript.length, paras, intent, offTask: forced === "off_task" },
      sections: session.sections.map((item) => {
        if (item.key !== section.key) return item;
        if (askedForSources) return { ...item, loopStep: "search" as const, searchStatus: "required" as const };
        if (moveToProbe) return { ...item, loopStep: "probe" as const, teachStatus: turn === "mirror" ? item.teachStatus : "explored" };
        return item;
      }),
      events: [...session.events, `stance_${intent}`],
    };
    commit(next);
    syncSession(next, section.key);
    paste.reset();
    clearSent(idea);
    setThinNote(null);
  }

  /** Continue anyway on an off-task aside. The section stays open. */
  function onOffTaskContinue(more: LoopLine[]) {
    if (!session || !section) return;
    const next: Session = {
      ...session,
      transcript: withLines(more),
      aside: null,
      events: [...session.events, "off_task_continued"],
    };
    commit(next);
    syncSession(next, section.key);
    paste.reset();
    clearSent(idea);
  }

  /** Discussion over a waiting choice: lines join the chat, nothing is saved as the note. */
  function onDiscuss(more: LoopLine[]) {
    if (!session || !section) return;
    const next: Session = { ...session, transcript: withLines(more), events: [...session.events, "stance_discussion"] };
    commit(next);
    syncSession(next, section.key);
    paste.reset();
    clearSent(idea);
    setThinNote(null);
  }

  function onTeachAsk(more: LoopLine[], concept: string | null) {
    if (!section) return;
    if (concept) {
      updateSection(
        section.key,
        { concept, loopStep: "teach", teachStatus: section.teachStatus === "not_applicable" ? null : section.teachStatus },
        { transcript: withLines(more) },
      );
      return;
    }
    void onAside("request_help", "probe", more, "job");
  }

  function onTeachAspect(aspect: string, more: LoopLine[]) {
    if (!section) return;
    updateSection(
      section.key,
      { teachStatus: "explored", teachAspect: aspect, loopStep: "probe" },
      { transcript: withLines(more) },
    );
    log("teach_aspect_picked");
  }

  function onTeachSkip(more: LoopLine[]) {
    if (!section) return;
    updateSection(section.key, { teachStatus: "skipped_known", loopStep: "probe" }, { transcript: withLines(more) });
    log("teach_skipped_known");
  }

  async function onMirrorSave(more: LoopLine[], text?: string) {
    const note = text ?? idea;
    if (!session || !section || !note.trim()) return;
    const mirrorProbe = probeForThinNote(note);
    setThinNote(mirrorProbe);
    const step = afterMirror(section, note);
    const transcript = withLines(more);
    const nextSession: Session = {
      ...session,
      transcript,
      sections: session.sections.map((item) =>
        item.key === section.key ? { ...item, ideas: step.ideas, loopStep: step.loopStep } : item,
      ),
    };
    if (!(await saveLoop(nextSession, `stance:${section.key}`, note, { stage: 2, sectionKey: section.key }))) {
      restore(note);
      return;
    }
    const safety = safetyNoteFor(note);
    const ratio = paste.meta.pastedChars + paste.meta.typedChars > 0 ? paste.meta.pasteRatio : 0;
    updateSection(
      section.key,
      {
        teachStatus: "mirrored",
        ideas: step.ideas,
        loopStep: "probe",
      },
      {
        transcript,
        safetyNote: safety.show ? safety.note : "",
        events: [...(sessionRef.current ?? session).events, safety.show ? safety.event : "mirror_answered"],
        answers: [
          ...(sessionRef.current ?? session).answers,
          {
            kind: "mirror",
            text: note,
            pasteRatio: ratio,
            pastedChars: paste.meta.pastedChars,
            typedChars: paste.meta.typedChars,
          },
        ],
      },
    );
    paste.reset();
    clearSent(note);
  }

  async function onProbeSave(more: LoopLine[], opts?: { fromTeach?: boolean; replace?: boolean; text?: string; append?: boolean }) {
    // A Grok Voice note arrives as text (the box is empty): same checks and gates.
    const note = opts?.text ?? idea;
    if (!session || !section) return;
    if (!note.trim() || (teachRequest(note) && !looksLikeLogicClaim(note))) return;
    const probe = probeForThinNote(note);
    setThinNote(probe);
    if (opts?.replace) replacingClaim.current = true;
    // A new reply over the confirm is added to their note, never swapped in silently (QA 8:31 AM).
    if (opts?.append) replacingClaim.current = false;
    const teach: Partial<RuntimeSection> = opts?.fromTeach ? { teachStatus: "explored", teachAspect: SOMETHING_ELSE } : {};
    const live = (sessionRef.current ?? session)?.sections.find((item) => item.key === section.key) ?? section;
    const probed = afterProbe(live, note, replacingClaim.current);
    // An added reply over the confirm goes back to the confirm with both notes, not to new directions.
    const probedStep = opts?.append ? { ...probed, loopStep: "confirm" as const } : probed;
    const logic = checkNotes({ ...live, ...teach }, note, null);
    const step = applyProbeLogic(probedStep, logic);
    const hadAlert =
      logic.result.tier === "strong" ||
      live.logic?.result.tier === "strong" ||
      Boolean(live.logicAlert) ||
      ((sessionRef.current ?? session).transcript ?? []).some((line) => line.k === section.key && line.text.includes(LOGIC_STRONG_HEADLINE));
    replacingClaim.current = false;
    const transcript = withLines(withoutAlertReadBack(more, hadAlert));
    const logicAlert = stampLogicAlert(live.logicAlert, logic?.result, transcriptAnchorId(transcript, section.key));
    const logicPatch = step.showWarning
      ? { logic, logicRevealed: true as const, continued: false, logicAlert }
      : { logic: null, logicRevealed: false as const, continued: false, logicAlert };
    const loopStep = step.loopStep;
    const nextSession: Session = {
      ...session,
      transcript,
      sections: session.sections.map((item) =>
        item.key === section.key ? { ...item, ...teach, ideas: step.ideas, loopStep, ...logicPatch } : item,
      ),
    };
    if (!(await saveLoop(nextSession, `stance:${section.key}`, note, { stage: 2, sectionKey: section.key }))) {
      restore(note);
      return;
    }
    const ratio = paste.meta.pastedChars + paste.meta.typedChars > 0 ? paste.meta.pasteRatio : 0;
    updateSection(
      section.key,
      {
        ...teach,
        ideas: step.ideas,
        chosenLead: live.chosenLead && !isOwnIdeaLead(live.chosenLead, [note, ...live.ideas]) ? live.chosenLead : null,
        loopStep,
        logicAlert,
        ...(step.showWarning
          ? { logic, logicRevealed: true, continued: false }
          : { logic: null, logicRevealed: false, continued: false }),
      },
      {
        transcript,
        answers: [
          ...(sessionRef.current ?? session).answers,
          {
            kind: "probe",
            text: note,
            pasteRatio: ratio,
            pastedChars: paste.meta.pastedChars,
            typedChars: paste.meta.typedChars,
          },
        ],
      },
      Boolean(opts?.replace),
    );
    paste.reset();
    clearSent(note);
  }

  function rememberShownLeads(names: string[], extra?: Partial<Session>): string[] {
    const prev = sessionRef.current?.shownAiLeads ?? session?.shownAiLeads ?? [];
    const next = [...prev];
    for (const name of names) {
      const n = name.trim();
      if (n && !next.includes(n)) next.push(n);
    }
    return next;
  }

  function onNameLead(text: string, more: LoopLine[]) {
    if (!section || !text.trim()) return;
    // A typed idea is a note. It is never a source card, even on the lead turn.
    void onProbeSave(more, { text });
  }

  function onPickLead(lead: PreparedLead, more: LoopLine[]) {
    if (!section) return;
    if (isOwnIdeaLead(lead.name, section.ideas)) {
      updateSection(section.key, { loopStep: "confirm", sourceCard: null }, { transcript: withLines(more) });
      return;
    }
    updateSection(
      section.key,
      {
        chosenLead: lead.name,
        leadTier: lead.isWildcard ? "wildcard" : "safe",
        loopStep: "summarize",
        sourceCard: cardFromLeadResearch({ name: lead.name, idea: keptIdeas(section.ideas).join(" "), concept: section.concept, rubricRef: section.rubricRef, research: lead.whyFits }),
        studentUse: "",
      },
      { transcript: withLines(more), shownAiLeads: rememberShownLeads([lead.name]) },
    );
    log(lead.isWildcard ? "lead_wildcard_picked" : "section_lead_picked");
  }

  function onShowMoreLeads(more: LoopLine[]) {
    if (!session || !section) return;
    const visible = [
      ...(examples?.candidates ?? []).map((c) => c.name),
    ];
    updateSection(section.key, { loopStep: "search" }, { transcript: withLines(more), shownAiLeads: rememberShownLeads(visible) });
    log("lead_batch_shown");
  }

  function onUseSource(more: LoopLine[], studentUse: string) {
    if (!section) return;
    updateSection(section.key, { loopStep: "select", studentUse }, { transcript: withLines(more) });
  }

  function onSkipSource(more: LoopLine[]) {
    if (!section) return;
    updateSection(section.key, { loopStep: "search", sourceCard: null, studentUse: "" }, { transcript: withLines(more) });
  }

  function onSelectIdea(more: LoopLine[], text: string) {
    if (!section) return;
    const ideas = text.trim() ? [...keptIdeas(section.ideas), text.trim()] : section.ideas;
    updateSection(section.key, { ideas, loopStep: "confirm", studentUse: text.trim() || section.studentUse }, { transcript: withLines(more) });
  }

  function onNotYet(more: LoopLine[]) {
    if (!section) return;
    updateSection(section.key, { loopStep: "probe" }, { transcript: withLines(more) });
    log("section_not_yet");
  }

  function onShowLeadOffer(more: LoopLine[]) {
    if (!section) return;
    updateSection(section.key, { leadOffer: "open" }, { transcript: withLines([...more, { k: section.key, who: "pau", text: LEAD_OFFER }]) });
    log("lead_offer_shown");
  }

  function storedLeadCandidates(item: RuntimeSection) {
    const base = sessionRef.current ?? session;
    return exampleLeadBatch({
      concept: item.concept,
      assignmentText: base?.assignmentText ?? "",
      studentIdea: keptIdeas(item.ideas).join(" "),
      rubricRef: item.rubricRef,
      section: { key: item.key, title: item.title },
      materials: (pctxRef.current?.summaries ?? []).map((row) => ({
        title: row.title,
        points: row.points,
        url: row.sources?.[0]?.url ?? null,
        fromStudent: row.kind === "reading" || row.kind === "assignment",
      })),
    }).candidates;
  }

  function onAcceptLeads(more: LoopLine[]) {
    if (!section) return;
    // No stored pages: stay on the idea turn. Search terms alone are not a lead.
    if (!storedLeadCandidates(section).length) {
      updateSection(section.key, { leadOffer: "accepted" }, { transcript: withLines(more) });
      log("lead_offer_accepted");
      return;
    }
    updateSection(section.key, { leadOffer: "accepted", loopStep: "search", searchStatus: "required" }, { transcript: withLines(more) });
    log("lead_offer_accepted");
  }

  function onDeclineLeads(more: LoopLine[], ideaText: string) {
    if (!section) return;
    const usable = ideaText.trim() && !unsureReply(ideaText) && !probeForThinNote(ideaText) ? ideaText.trim() : "";
    const ideas = usable ? [...keptIdeas(section.ideas), usable] : keptIdeas(section.ideas);
    updateSection(
      section.key,
      { leadOffer: "declined", ideas, loopStep: ideas.length ? "confirm" : "probe" },
      { transcript: withLines(more) },
    );
    log("lead_offer_declined");
  }

  async function onRecapChoice(choice: "next" | "deeper" | "teach", more: LoopLine[] = []) {
    const base = sessionRef.current ?? session;
    if (!base || !section) return;
    if (choice === "deeper" || choice === "teach") {
      const hadLesson = Boolean(section.concept) || Boolean(section.taught?.concept);
      const taught = recapTeachFor({
        concept: section.concept,
        title: section.title,
        job: section.needs,
        assignment: base.assignmentText,
        rubricRef: section.rubricRef,
        taught: section.taught,
        decision: hadLesson ? pctxRef.current?.decision ?? null : null,
      });
      const lines = taught ? recapDeeperLines(taught) : [];
      if (!lines.length) return;
      updateSection(
        section.key,
        { recap: "deeper" },
        { transcript: withLines([...more, ...lines.map((text): LoopLine => ({ k: section.key, who: "pau", text }))]) },
      );
      log("section_recap_deeper");
      return;
    }
    const sections = base.sections.map((item) => (item.key === section.key ? { ...item, recap: "done" as const } : item));
    const target = sectionContinueTarget(sections, active);
    let transcript = appendLines(base.transcript ?? [], more);
    if (target.kind === "section") {
      const next = sections[target.index];
      if (next) transcript = appendLines(transcript, [{ k: next.key, who: "pau", text: sectionLockTransition(next.title) }]);
      commit({ ...base, sections, transcript, activeIndex: target.index, events: [...base.events, "section_recap_next"] });
      setActive(target.index);
      return;
    }
    const done = { ...base, sections, transcript, events: [...base.events, "section_recap_next"] };
    commit(done);
    log("section_recap_next");
    if (persist) {
      await syncChain.current;
      await persistField(paperId, {
        fieldKey: "loop_session",
        text: JSON.stringify(done),
        submitted: true,
        session: done,
        resume: { stage: 2, sectionKey: section.key, screen: "ready" },
      });
    }
    router.push("/app");
  }

  async function onNamedSections(text: string): Promise<{ ok: true } | { ok: false }> {
    if (!session) return { ok: false };
    const plans = plansFromStudentSections(text);
    if (!plans.length) return { ok: false };
    const built = buildSections(session.extraction, session.assignmentText, plans.map((p) => p.title));
    const sections = await jobsFromModel(built, session.sections);
    const next: Session = {
      ...session,
      sections,
      activeIndex: 0,
      transcript: withLines([
        { k: "plan", who: "pau", text: UNNAMED_SECTIONS_TEACH },
        { k: "plan", who: "you", text },
        // Tag the ack with section 1 so it appears before that section's teach + probe (QA #107).
        { k: sections[0]?.key ?? "plan", who: "pau", text: namedSectionsAck(plans.map((p) => p.title)) },
      ]),
    };
    // Persist and confirm the write before the ack + Section 1 teach/probe (QA #110).
    if (!(await saveLoop(next, "loop_session", text, { stage: 2, sectionKey: sections[0]?.key }))) {
      return { ok: false };
    }
    commit(next);
    setActive(0);
    return { ok: true };
  }

  async function jobsFromModel(sections: RuntimeSection[], previous: RuntimeSection[] = []): Promise<RuntimeSection[]> {
    const saved = sections.map((section, index) => {
      const prior = previous.find(
        (item) => item.title.replace(/\s+/g, " ").trim().toLowerCase() === section.title.replace(/\s+/g, " ").trim().toLowerCase(),
      );
      return savedSectionJob(prior?.needs || section.needs, section.title, sectionPlace(index, sections.length));
    });
    if (saved.length > 0 && saved.every((line) => line)) {
      return sections.map((section, index) => ({ ...section, needs: saved[index]! }));
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 35_000);
    try {
      const res = await fetch(`/api/papers/${paperId}/section-job`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          assignmentText: (sessionRef.current ?? session)?.assignmentText ?? "",
          thesis: pctx?.decision?.answer ?? "",
          sections: sections.map((section) => {
            const prior = previous.find(
              (item) => item.title.replace(/\s+/g, " ").trim().toLowerCase() === section.title.replace(/\s+/g, " ").trim().toLowerCase(),
            );
            return {
              key: section.key,
              title: section.title,
              previousTitle: prior?.title,
              previousJob: prior?.needs || section.needs,
            };
          }),
        }),
      });
      if (!res.ok) return sections;
      const data = (await res.json()) as { jobs?: { key: string; job: string }[] };
      return sectionsAfterJobCall(sections, data.jobs ?? null, false);
    } catch {
      return sections;
    } finally {
      clearTimeout(timer);
    }
  }

  function onRoadmapRevise(rows: { title: string; job?: string }[]) {
    const base = sessionRef.current ?? session;
    if (!base || !rows.length || base.roadmapConfirmed) return;
    const built = buildSections(base.extraction, base.assignmentText, rows.map((row) => row.title), true).map(
      (section, index) => ({ ...section, needs: rows[index]?.job?.trim() || section.needs }),
    );
    const optimistic: Session = { ...base, sections: built, activeIndex: 0, roadmapConfirmed: false, lookAheadIndex: null };
    startRoadmapRevise(optimistic, built, base.sections, {
      persist: Boolean(persist),
      jobsFromModel,
      commit: (next) => {
        commit(next);
        setActive(0);
      },
      save: (next) => saveLoop(next, "loop_session", "roadmap", { stage: 2, sectionKey: next.sections[0]?.key }),
      onPending: setRoadmapJobsPending,
    });
  }

  async function onRoadmapConfirm(rows: { title: string; job?: string }[]) {
    const base = sessionRef.current ?? session;
    if (!base || !rows.length) return;
    const built = buildSections(base.extraction, base.assignmentText, rows.map((row) => row.title), true).map(
      (section, index) => ({ ...section, needs: rows[index]?.job?.trim() || section.needs }),
    );
    const sections = await jobsFromModel(built, base.sections);
    const next: Session = {
      ...base,
      sections,
      activeIndex: 0,
      roadmapConfirmed: true,
      lookAheadIndex: null,
      transcript: withLines([
        { k: "roadmap", who: "pau", text: "Here's the paper, section by section." },
        { k: "roadmap", who: "you", text: "This looks right" },
      ]),
    };
    if (persist && !(await saveLoop(next, "loop_session", "roadmap", { stage: 2, sectionKey: sections[0]?.key }))) return;
    commit(next);
    setActive(0);
  }

  /** The model's relevance verdict for a note (null: it didn't answer, rules decide). */
  function fetchRelevance(notes: string, title: string): Promise<boolean | null> {
    const prompt = realQuestion;
    if (!prompt || !notes.trim()) return Promise.resolve(null);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    return fetch(`/api/papers/${paperId}/stance/relevance`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ notes: notes.slice(0, 4000), prompt: prompt.slice(0, 1000), section: title }),
      signal: controller.signal,
    })
      .then((res) => (res.ok ? (res.json() as Promise<{ onTopic?: boolean | null }>) : null))
      .then((data) => (typeof data?.onTopic === "boolean" ? data.onTopic : null))
      .catch(() => null)
      .finally(() => clearTimeout(timer));
  }

  function checkNotes(target: RuntimeSection, notes: string, onPrompt: boolean | null) {
    // Their own thesis: the Stage 1 decision (and leader) plus their thesis/intro notes (QA 7:11 AM).
    const thesis = [
      pctx?.decision?.answer ?? "",
      pctx?.leader?.answer && pctx.leader.answer !== pctx?.decision?.answer ? pctx.leader.answer : "",
      ...(session?.sections ?? [])
        .filter((item) => item.key !== target.key && /thesis|intro/i.test(`${item.key} ${item.title}`))
        .map((item) => keptIdeas(item.ideas).join(" ")),
    ]
      .filter(Boolean)
      .join(". ");
    const earlierNotes = (session?.sections ?? [])
      .filter((item) => item.key !== target.key)
      .flatMap((item) => [item.title, ...keptIdeas(item.ideas)])
      .join(" ");
    const readings = [
      ...(pctx?.summary ? [pctx.summary.title, ...pctx.summary.points] : []),
      ...(pctx?.summaries ?? []).flatMap((item) => [item.title, ...item.points]),
      ...(session?.sections ?? []).flatMap((item) => [
        item.chosenLead ?? "",
        item.sourceCard?.claim ?? "",
        item.sourceCard?.excerpt ?? "",
      ]),
    ].join(" ");
    const graded = pctx?.readback?.graded ?? [];
    const structural = pctx?.requirements?.structuralRequirements?.value;
    const rubricText = [...(Array.isArray(structural) ? structural : []), ...graded].join(" ");
    const raw = logicCheckFromNotes({
      notes,
      thesis,
      assignmentText: session?.assignmentText ?? "",
      rubricRef: target.rubricRef,
      mode: target.mode,
      confirmedPrompt: realQuestion || confirmedPrompt,
      confirmedTopic,
      onPrompt,
      rubricText,
      sectionTitle: target.title,
      earlierNotes,
      readings,
    });
    return finalizeLogicCheck(raw, {
      assignmentText: session?.assignmentText ?? "",
      studentNotes: notes,
      mode: target.mode,
      rubricRequiresCounterargument: false,
      validRubricRefs: [target.rubricRef, "ethics", "prompt"],
    });
  }

  function onConfirm(more: LoopLine[]) {
    const base = sessionRef.current ?? session;
    if (!base || !section) return;
    // Every kept note stays at lock-in; an added reply never silently replaces the thesis (QA 8:31 AM).
    const current = base.sections.find((item) => item.key === section.key) ?? section;
    const kept = keptIdeas(current.ideas);
    if (!kept.length) return;
    const lockedNotes = confirmedNotes(kept);
    // Check the sentence being locked. An earlier note they already replaced must not fail this lock.
    const notes = lockedNotes.join(" ") || kept.join(" ");
    relevance.current = { key: `${section.key}:${notes}`, verdict: fetchRelevance(notes, section.title) };
    const logic = checkNotes(current, notes, null);
    const transcript = withLines(more);
    const logicAlert = stampLogicAlert(current.logicAlert, logic.result, transcriptAnchorId(transcript, section.key));
    const snap = buildConfirmSnapshot({
      sectionTitle: current.title,
      ideas: kept,
      leaderName: current.chosenLead,
      leaderTier: current.leadTier,
      style: [current.teachAspect, current.concept].find((item) => item && item !== SOMETHING_ELSE) ?? null,
      verifiedSources: current.sourceCard?.isCitable ? 1 : 0,
    });
    // QA #103: Yes, lock it in locks a clean idea, or an idea they already continued anyway.
    // A warning still never hard-stops, and does not replace the lock choices.
    if (logic.result.tier === "pass" || current.continued) {
      updateSection(
        section.key,
        {
          logic,
          logicAlert,
          logicRevealed: true,
          ideas: kept,
          lockedNotes,
          confirmSnapshot: snap,
          skeletonTitle: snap.skeletonTitle,
          skeletonSummary: snap.skeletonSummary,
        },
        { transcript: withLines(more) },
      );
      void continueAfterLogic("pass", []);
      return;
    }
    updateSection(
      section.key,
      {
        loopStep: "logic_check",
        logic,
        logicAlert,
        logicRevealed: true,
        ideas: kept,
        lockedNotes,
        confirmSnapshot: snap,
        skeletonTitle: snap.skeletonTitle,
        skeletonSummary: snap.skeletonSummary,
      },
      { transcript: withLines(more) },
    );
    log("logic_check_run");
  }

  async function onLogicOpener(choice: "yes" | "tweak", more: LoopLine[]) {
    if (!section) return;
    if (choice === "yes") {
      const notes = keptIdeas(section.ideas).join(" ");
      const pending = relevance.current?.key === `${section.key}:${notes}` ? relevance.current.verdict : fetchRelevance(notes, section.title);
      setCheckingLogic(true);
      // Never left busy: the check gives up after 9 s and uses the rule-based verdict (suite r16/r17).
      let verdict: boolean | null = null;
      try {
        verdict = await Promise.race([pending, new Promise<null>((r) => setTimeout(() => r(null), 9000))]);
      } finally {
        setCheckingLogic(false);
      }
      if (verdict !== null) {
        const logic = checkNotes(section, notes, verdict);
        const passed = logic.result.tier === "pass";
        updateSection(
          section.key,
          { logic, logicRevealed: true, ...(passed ? { status: "confirmed" as const } : {}) },
          { transcript: withLines(more) },
        );
        log("logic_check_run");
        return;
      }
    }
    if (choice === "tweak") {
      updateSection(section.key, { loopStep: "probe", logicRevealed: false }, { transcript: withLines(more) });
      setIdea(keptIdeas(section.ideas).at(-1) ?? "");
      log("logic_opener_tweak");
      return;
    }
    const passed = section.logic?.result.tier === "pass";
    updateSection(
      section.key,
      {
        logicRevealed: true,
        ...(passed ? { status: "confirmed" as const } : {}),
      },
      { transcript: withLines(more) },
    );
    log("logic_check_run");
  }

  function onLogicResult(choice: LogicChoice | "pass", more: LoopLine[]) {
    if (!section) return;
    if (choice === "pass") {
      void continueAfterLogic("pass", more);
      return;
    }
    if (choice === "continued") {
      // Continue anyway is the warning's secondary, not a lock. They can still Yes, lock it in / Not yet.
      updateSection(section.key, afterContinueAnyway(), { transcript: withLines(more) });
      log("logic_strong_continued");
      return;
    }
    if (choice === "keep") {
      void continueAfterLogic("keep", more);
      return;
    }
    if (choice === "tweak") {
      updateSection(section.key, { loopStep: "probe" }, { transcript: withLines(more) });
      log("logic_opener_tweak");
      router.push(`/app/papers/${paperId}/stage/2`);
      return;
    }
    if (choice === "adjust" || choice === "revise" || choice === "reframe" || choice === "new_angle") {
      replacingClaim.current = true;
      setIdea(revisionPrefill(section.ideas));
      updateSection(section.key, { loopStep: "probe", logicRevealed: false, logic: null }, { transcript: withLines(more) });
      log("logic_check_revise");
    }
  }

  function onSkipSection(more: LoopLine[]) {
    if (!session || !section) return;
    updateSection(section.key, { status: "skipped" }, { transcript: withLines(more) });
    log("section_skipped");
    setActive(Math.min(session.sections.length - 1, active + 1));
  }

  function onPromptType(promptType: PromptType) {
    if (!session) return;
    const extraction = extractLesson(session.assignmentText, { studentPromptType: promptType });
    commit({
      ...session,
      extraction: { ...extraction, promptType, source: "ai" },
      sections: buildSections({ ...extraction, promptType }, session.assignmentText),
      events: [...session.events, "prompt_type_changed"],
      activeIndex: 0,
    });
    setActive(0);
  }

  async function onOutlineSend(key: string, text: string, more: LoopLine[]) {
    if (!session) return;
    setThinNote(null);
    outlineDrafts.current[key] = text;
    // A blank answer is not a decision to delete the Stance notes.
    const sections = text.trim()
      ? session.sections.map((item) => (item.key === key ? { ...item, ideas: [text.trim()] } : item))
      : session.sections;
    const outlineDone = [...(session.outlineDone ?? []).filter((k) => k !== key), key];
    const next: Session = {
      ...session,
      sections,
      outlineDone,
      outlineTranscript: appendLines(session.outlineTranscript, more),
    };
    commit(next);
    const nextIndex = nextOutlineIndex(sections, outlineDone);
    const saved = sections.find((item) => item.key === key);
    const outlineText = saved ? keptIdeas(saved.ideas).join("\n") : "";
    if (persist && outlineText.trim()) {
      setOutlineSaving(true);
      const ok = await persistField(paperId, {
        fieldKey: `outline:${key}`,
        text: outlineText,
        submitted: true,
        resume: { stage: 3, sectionKey: sections[nextIndex]?.key ?? key, screen: "outline" },
        session: next,
      });
      setOutlineSaving(false);
      if (!ok) {
        setThinNote("Couldn't save the outline.");
        return;
      }
    }
    // The last section never jumps straight to Sources: she always asks
    // "Ready to move on to sources?" first (QA 10:38 #9).
  }

  async function onOutlineAside(intent: StanceIntent, key: string, more: LoopLine[]) {
    if (!session) return;
    const item = session.sections.find((sectionItem) => sectionItem.key === key);
    if (!item) return;
    const said = more.filter((l) => l.who === "you").map((l) => l.text).join(" ");
    const mode = answerModeFor(intent, said);
    setAnswering(true);
    let answered: string[] | null = null;
    try {
      answered = mode ? await coachAnswer(mode, said, item.title, more.find((l) => l.who === "pau")?.text ?? "") : null;
    } finally {
      setAnswering(false);
    }
    const paras = answered ?? intentReply(intent, { turn: "outline", section: item, text: said });
    const outlineTranscript = appendLines(session.outlineTranscript, [...more, ...paras.map((text): LoopLine => ({ k: key, who: "pau", text }))]);
    commit({
      ...session,
      outlineTranscript,
      outlineAside: { k: key, at: outlineTranscript.length, paras: [], intent },
    });
  }

  function onOutlineReopen(key: string) {
    if (!session) return;
    commit({ ...session, outlineDone: (session.outlineDone ?? []).filter((k) => k !== key) });
  }

  const card =
    section?.mode === "lesson" && section.concept
      ? conceptTeachCard({ decision: { pick: section.concept, answer: pctx?.decision?.answer ?? "" } }, section.rubricRef) ??
        conceptTeachCard(pctx, section.rubricRef) ??
        // QA 10:21: before the paper context loads (or when it lost the pick), the lesson still
        // comes from THEIR words (thesis and notes), never the assignment's clause read back.
        conceptTeachCard({ decision: { pick: "", answer: [...session.answers.map((x) => x.text), ...session.sections.flatMap((x) => keptIdeas(x.ideas))].join(" ") }, leader: pctx?.leader ?? null }, section.rubricRef) ??
        contextTeachCard(pctx, section.rubricRef) ??
        defaultTeachCard(subject === "your topic" ? clipWords(section.concept, 60) : subject, section.rubricRef)
      : null;
  const followUp = section?.mode === "lesson" && idea.trim() ? teachThenAsk(idea) : null;
  const wantsSources = section?.loopStep === "search";
  const examples =
    section && wantsSources
      ? exampleLeadBatch({
          concept: subject === "your topic" ? section.concept : subject,
          assignmentText: subject === "your topic" ? session.assignmentText : subject,
          studentIdea:
            section.logic && section.logic.result.tier !== "pass"
              ? ""
              : keptIdeas(section.ideas).join(" "),
          rubricRef: section.rubricRef,
          section: { key: section.key, title: section.title },
          searchTerm: searchTerms.key === termCacheKey ? searchTerms.map[section.key] ?? null : null,
          materials: (pctx?.summaries ?? []).map((item) => ({
            title: item.title,
            points: item.points,
            url: item.sources?.[0]?.url ?? null,
            fromStudent: item.kind === "reading" || item.kind === "assignment",
          })),
        })
      : null;
  const shownNames = new Set(session.shownAiLeads ?? []);
  const batch =
    examples?.personalized
      ? assembleLeadBatch({
          candidates: examples.candidates.filter((c) => !shownNames.has(c.name)),
          wildcard: examples.wildcard && !shownNames.has(examples.wildcard.name) ? examples.wildcard : null,
          aiSuggestedSoFar: (session.shownAiLeads ?? []).length,
          under18: false,
        })
      : null;

  const draftMetrics = session.draft.trim() ? computeStyleMetrics(session.draft) : null;
  const sampleText = session.answers.map((answer) => answer.text).join("\n");
  const sampleMetrics = sampleText.trim() ? computeStyleMetrics(sampleText) : null;
  const mismatch =
    draftMetrics && sampleMetrics
      ? evaluateMismatch(draftMetrics, sampleMetrics, [], session.draft, {
          naturalWords: totals.naturalWords,
        })
      : null;

  const sheetNamedCount = assignmentSections({
    sheetText: session.assignmentText,
    structuralRequirements: pctx?.requirements?.structuralRequirements?.value ?? null,
  }).length;
  const namesAreSaved = session.sections.length > 0 && Boolean(session.roadmapConfirmed);
  const stanceReady = sheetNamedCount > 0 || namesAreSaved;

  return (
    <div className="mx-auto max-w-3xl pb-24">
      {pauHandoff ? (
        <SkeletonPauHandoffChat paperId={paperId} stage={stage} handoff={pauHandoff} />
      ) : (
        <>
      {openingPapers ? (
        <p className="mb-4 text-sm font-medium text-rw-ink" role="status" data-opening-papers>
          Opening My Papers
        </p>
      ) : null}
      {moving ? (
        <p className="mb-4 text-sm font-medium text-rw-ink" role="status">
          Opening the next stage…
        </p>
      ) : null}
      {stage === 2 && session && introReady && showStage2Roadmap({
        roadmapConfirmed: Boolean(session.roadmapConfirmed),
        sectionCount: session.sections.length,
        roadmapOpen: roadmapIsOpen(session),
        entry: entryRoadmap,
      }) ? (
        <Stage2Roadmap
          jobsPending={roadmapJobsPending}
          doneTitles={session.sections.filter((item) => item.status === "confirmed" || item.status === "skipped").map((item) => item.title)}
          {...roadmapPlanFor(session, {
            structural: pctx?.requirements?.structuralRequirements?.value ?? null,
            graded: pctx?.readback?.graded ?? null,
            wordsMin: pctx?.requirements?.length?.value && typeof pctx.requirements.length.value === "object" ? pctx.requirements.length.value.wordsMin ?? null : null,
            wordsMax: pctx?.requirements?.length?.value && typeof pctx.requirements.length.value === "object" ? pctx.requirements.length.value.wordsMax ?? null : null,
            ghostBodies: (skeletonView?.blocks ?? []).filter((block) => block.group === "body").map((block) => ({ title: block.title || block.sub, job: block.sub })),
          })}
          onRevise={(rows) => {
            void onRoadmapRevise(rows);
          }}
          onConfirm={async (rows) => {
            if (!rows.length) return;
            await onRoadmapConfirm(rows);
            const saved = sessionRef.current;
            if (saved?.roadmapConfirmed && saved.sections.length > 0) setEntryRoadmap(false);
          }}
        />
      ) : null}
      {stage === 2 && !session?.sections.length && !introReady ? (
        <p className="text-sm text-rw-ink" role="status">
          Opening Stance…
        </p>
      ) : null}
      {stage === 2 && section && !introReady ? (
        <p className="text-sm text-rw-ink" role="status">
          Opening Stance…
        </p>
      ) : null}
      {stage === 2 && section && introReady && stanceReady && (Boolean(session.roadmapConfirmed) || (!roadmapIsOpen(session) && !entryRoadmap)) ? (
        <StanceChat
          afterRoadmap
          onGoBack={() => {
            const base = sessionRef.current;
            if (!base) return;
            if (base.lookAheadIndex != null) {
              commit({ ...base, lookAheadIndex: null });
              return;
            }
            if (base.activeIndex > 0) {
              const index = base.activeIndex - 1;
              const next = { ...base, activeIndex: index, lookAheadIndex: null };
              setActive(index);
              commit(next);
              return;
            }
            commit({ ...base, lookAheadIndex: -1 });
          }}
          lookAhead={(() => {
            if (session.lookAheadIndex == null) return null;
            if (session.lookAheadIndex < 0) {
              const plan = roadmapPlanFor(session, {
                structural: pctx?.requirements?.structuralRequirements?.value ?? null,
                graded: pctx?.readback?.graded ?? null,
                wordsMin: pctx?.requirements?.length?.value && typeof pctx.requirements.length.value === "object" ? pctx.requirements.length.value.wordsMin ?? null : null,
                wordsMax: pctx?.requirements?.length?.value && typeof pctx.requirements.length.value === "object" ? pctx.requirements.length.value.wordsMax ?? null : null,
                ghostBodies: (skeletonView?.blocks ?? []).filter((block) => block.group === "body").map((block) => ({ title: block.title || block.sub, job: block.sub })),
              });
              return { title: "The roadmap", job: plan.lines.join(" ") };
            }
            const ahead = session.sections[session.lookAheadIndex];
            return { title: ahead?.title ?? "This section", job: ahead?.needs ?? "This section's job." };
          })()}
          legacyStageBar={legacyStageBar}
          sources={pctx?.summaries ?? (pctx?.summary ? [pctx.summary] : [])}
          skeleton={skeleton}
          earlier={stage1Past}
          paperWelcomeStage={paperWelcomeStage}
          paperId={paperId}
          intro={{
            ...stage2IntroText(pctx?.readback ? { ...pctx.readback, sections: pctx.readback.sections?.length ? pctx.readback.sections : assignmentSections({ sheetText: session.assignmentText }).map((s) => s.title) } : pctx?.readback, {
              heading: stageLessonHeader(subject, lesson.statement),
              body:
                session.extraction.promptType === "personal_experience"
                  ? "This looks like a personal-story assignment. We'll help you remember and tell it."
                  : subject === "your topic"
                    ? "The assignment topic is still missing. Add it on the checklist before this lesson."
                    : isQuestionTopic(subject)
                      ? "This is the question your paper answers. We'll work through it one section at a time."
                      : assignmentPurposeLine(subject),
            }, { requirements: pctx?.requirements ?? null, sheetText: session.assignmentText }),
            purpose: STAGE_PURPOSE[2],
            earlier: stage2Earlier(pctx?.decision, pctx?.leader, pctx?.options?.options ?? [], pctx ? (fitPairFromContext(pctx, sessionRef.current?.assignmentText ?? "")?.leader ?? null) : null) ?? (pctx?.northstar ? null : stage2StartingLine(pctx?.startingPoint)),
            fit: entryFit,
            material: materialList(pctx),
          }}
          promptType={session.extraction.promptType}
          lessonLabel={lessonKindLabel(session.assignmentText)}
          sections={session.sections}
          active={active}
          kind={stanceTurnFor(
            {
              mode: section.mode,
              loopStep: section.loopStep,
              status: section.status,
              hasLogic: Boolean(section.logic),
              logicRevealed: section.logicRevealed,
              recap: section.recap,
            },
            { hasCard: Boolean(card), personalized: Boolean(examples?.personalized), hasBatch: Boolean(batch) && (examples?.candidates.length ?? 0) > 0 },
          )}
          card={card}
          followUpCard={followUp?.kind === "teach_then_ask" ? followUp.card : null}
          mirrorAsk={mirrorQuestion(lesson.emotionalTerms, session.assignmentText)}
          triggers={
            section.mode === "memory"
              ? triggersForStudent({
                  under18: false,
                  hiddenIds: session.hiddenTriggers,
                  refresh: session.triggerRefresh,
                  theme: "general",
                })
              : null
          }
          activeTrigger={session.activeTrigger}
          safetyNote={session.safetyNote}
          leadsPending={Boolean(termCacheKey) && termsWait === termCacheKey && !(searchTerms.key === termCacheKey && searchTerms.map[section.key])}
          batch={
            batch
              ? {
                  ranked: batch.ranked,
                  wildcard: batch.wildcard,
                  capReached: batch.capReached,
                  searchPrompt: batch.capReached
                    ? buildGoogleSearchPrompt({
                        section: section.title,
                        rubricTerms: [section.concept ?? "assignment"],
                        storyAngle: lesson.statement,
                      })
                    : null,
                }
              : null
          }
          searchTerms={
            searchTerms.key === termCacheKey && searchTerms.map[section.key]
              ? [{ term: searchTerms.map[section.key]!, why: "Built from your note and the assignment." }]
              : undefined
          }
          sourceCard={section.sourceCard ?? null}
          studentUse={section.studentUse ?? ""}
          onStudentUse={(text) => updateSection(section.key, { studentUse: text })}
          voiceOn={false}
          transcript={session.transcript ?? []}
          aside={session.aside ?? null}
          asideChips={asideChips}
          classify={classifyIntent}
          onNameSections={async (text) => {
            const base = sessionRef.current;
            if (!base || base.roadmapConfirmed) return false;
            if (base.sections.some((item) => item.status === "confirmed" || item.status === "skipped")) return false;
            if (
              assignmentSections({
                sheetText: base.assignmentText,
                structuralRequirements: pctx?.requirements?.structuralRequirements?.value ?? null,
              }).length
            ) {
              return false;
            }
            const plans = plansFromStudentSections(text);
            if (!utteranceNamesSections(text, plans.map((plan) => plan.title))) return false;
            const saved = await onNamedSections(text);
            return saved.ok;
          }}
          onAside={onAside}
          promptText={realQuestion}
          assignmentText={session.assignmentText}
          relatedText={[session.assignmentText, section?.title ?? ""].filter(Boolean).join(" ")}
          onVoiceLine={rememberVoice}
          earlierLog={earlierLog}
          onPasteOffer={onPasteOffer}
          busy={checkingLogic || answering}
          busyNote={answering ? answerStatus : null}
          idea={idea}
          onIdea={(value) => {
            paste.onChange(idea, value);
            // Sent (or cleared): the saved draft goes too, here and on the server.
            const key = stanceDraftKey(section?.key);
            if (!value.trim() && idea.trim() && key) {
              delete unsentDrafts.current[key];
              clearLocalDraft(paperId, key);
              if (persist) void persistField(paperId, { fieldKey: key, text: "", submitted: false, resume: draftPointer({ stage: 2, sectionKey: section?.key ?? null }) });
            }
            setIdea(value);
          }}
          onPaste={paste.onPaste}
          onDrop={paste.onDrop}
          thinNote={thinNote}
          noteStatus={noteStatus}
          skipped={skipped.map((item) => ({ key: item.key, title: item.title }))}
          voiceNote={voice.note}
          handlers={{
            teachAspect: onTeachAspect,
            teachAsk: onTeachAsk,
            teachSkip: onTeachSkip,
            mirrorSave: (more, text) => onMirrorSave(more, text),
            probeSave: (more, opts) => onProbeSave(more, opts),
            continueOffTask: (more) => onOffTaskContinue(more),
            followUpAspect: (aspect) => {
              if (!section) return;
              updateSection(section.key, { teachAspect: aspect, teachStatus: "explored" });
              log("teach_then_ask_shown");
            },
            followUpSkip: () => section && updateSection(section.key, { teachStatus: "skipped_known" }),
            triggerPick: (trigger: MemoryTrigger) =>
              setSession({ ...session, activeTrigger: trigger.line, events: [...session.events, "memory_trigger_picked"] }),
            triggerHide: (trigger) => setSession({ ...session, hiddenTriggers: [...session.hiddenTriggers, trigger.id] }),
            triggersSkip: () => log("memory_triggers_skipped"),
            nameLead: onNameLead,
            pickLead: onPickLead,
            showMoreLeads: (more) => {
              const names = [...(batch?.ranked ?? []).map((l) => l.name), batch?.wildcard?.name ?? ""];
              if (!session || !section) return;
              updateSection(section.key, { loopStep: "search" }, { transcript: withLines(more), shownAiLeads: rememberShownLeads(names) });
              log("lead_batch_shown");
            },
            useSource: onUseSource,
            skipSource: onSkipSource,
            selectIdea: onSelectIdea,
            confirm: onConfirm,
            notYet: onNotYet,
            showLeadOffer: onShowLeadOffer,
            acceptLeads: onAcceptLeads,
            declineLeads: onDeclineLeads,
            recapChoice: (choice, lines) => onRecapChoice(choice, lines),
            logicOpener: onLogicOpener,
            logicResult: onLogicResult,
            skipSection: onSkipSection,
            discuss: onDiscuss,
            jumpTo: (index) => {
              const base = sessionRef.current ?? session;
              if (!base) return;
              if (index < 0) {
                const legacy = showLegacyStageBar({
                  demoMode: !persist,
                  northstar: pctxRef.current?.northstar ?? null,
                });
                if (!legacy) router.push("/app");
                return;
              }
              const next = {
                ...base,
                activeIndex: index,
                lookAheadIndex: null,
                events: [...base.events, "section_skip_reminder_clicked"],
              };
              setActive(index);
              commit(next);
              syncSession(next, base.sections[index]?.key ?? "");
            },
            promptType: onPromptType,
          }}
        />
      ) : null}

      {stage === 3 ? (
        <p className="mx-auto max-w-xl px-4 py-6 text-sm text-ds-ink-soft" data-stage3-skeleton>
          This paper&apos;s sections are on the skeleton. Open one to draft from the ideas you locked.
          {" "}
          <a className="underline" href={`/app/papers/${paperId}`}>Open your paper</a>
        </p>
      ) : null}

      {stage === 4 &&
      productStageBounce({ stage, progress: stageProgress, sections: session.sections }) === "stay" &&
      section?.loopStep !== "logic_check" ? (
        <ProductNotes
          title="Sources"
          intro="Directions to verify yourself. The app does not write the citations or the sentences."
          direction={sourceSearchDirections(
            subject,
            session.sections.map((item) => keptIdeas(item.ideas).join(" ")).join(" "),
          )}
          sections={session.sections}
          showLeads
          onContinue={continueProductStage}
        />
      ) : null}

      {stage === 5 && FEATURES.draftingMuscle && !locks ? (
        <DraftingStage
          persist={persist}
          paperId={paperId}
          promptType={session.extraction.promptType}
          storyAngle={
            draftingAnchors({
              introNote: keptIdeas(session.sections.find((item) => item.kind === "intro")?.ideas ?? [])[0],
              storyAnswer,
            }).story
          }
          thesis={
            draftingAnchors({
              introNote: keptIdeas(session.sections.find((item) => item.kind === "intro")?.ideas ?? [])[0],
              storyAnswer,
            }).mainPoint
          }
          lessonConcept={lesson.concepts[0]?.term ?? null}
          savedBeat={savedBeat}
          sections={session.sections.map((item) => ({
            key: item.key,
            title: item.title,
            kind: item.kind,
            mode: item.mode,
            ideas: item.ideas,
            lockedNotes: item.lockedNotes,
            chosenLead: item.chosenLead,
            teachAspect: item.teachAspect,
          }))}
        />
      ) : null}

      {stage === 5 && (!FEATURES.draftingMuscle || locks) ? (
        <StageFive
          locked={locks}
          skipped={skipped.map((item) => item.title)}
          sections={session.sections}
          onJump={(title) => {
            const index = session.sections.findIndex((item) => item.title === title);
            if (index >= 0) {
              setActive(index);
              router.push(`/app/papers/${paperId}/stage/2`);
            }
          }}
        />
      ) : null}
      {stage === 5 && !FEATURES.draftingMuscle && !locks ? (
        <Button type="button" className="mt-4" onClick={continueProductStage}>
          Continue
        </Button>
      ) : null}

      {stage === 6 ? (
        <section className="mt-8 space-y-4">
          <h2 className="font-display text-2xl text-rw-ink">Revise</h2>
          {FEATURES.draftingMuscle ? (
            <div className="rounded-xl bg-white p-4 text-sm">
              <p className="font-medium">Look again at your introduction.</p>
              <p className="mt-2">Does your intro promise what your body paragraphs deliver?</p>
              <p>Is your main point in the intro still the point you ended on?</p>
              <p>Is there a term your intro uses that your body defines differently?</p>
            </div>
          ) : null}
          <Textarea
            value={session.draft}
            onChange={(event) => setSession({ ...session, draft: event.target.value })}
            placeholder="Your draft stays in your words."
          />
          <p className="text-sm text-rw-ink/75">{wordCount(session.draft)} words</p>
          {mismatch?.triggered && !session.nudgeKept ? (
            <VoiceNudge
              result={mismatch}
              section={section?.title ?? "draft"}
              part={session.draft}
              onRework={() => {
                setSession({ ...session, nudgeRework: true, events: [...session.events, VOICE_NUDGE_EVENTS.reworkOpened] });
              }}
              onKeep={() => {
                setSession({ ...session, nudgeKept: true, events: [...session.events, VOICE_NUDGE_EVENTS.kept] });
              }}
            />
          ) : null}
          <p className="text-sm text-rw-ink/70">
            Sounds like you:{" "}
            {checklistItem5Resolved({
              triggered: Boolean(mismatch?.triggered),
              kept: session.nudgeKept,
              revisionSavedAfterRework: session.nudgeRework,
            })
              ? "resolved for this part"
              : "still open"}
          </p>
          <VoiceNote note={voice.note} />
        </section>
      ) : null}

      {skipped.length > 0 && stage >= 4 && stage <= 5 ? (
        <div className="fixed inset-x-0 bottom-0 border-t border-rw-ink/10 bg-white px-4 py-3 text-sm">
          {skipped.map((item) => (
            <p key={item.key}>
              You skipped {item.title}. You can come back to it anytime.{" "}
              <button
                type="button"
                className="font-semibold text-rw-teal"
                onClick={() => {
                  setActive(session.sections.findIndex((sectionItem) => sectionItem.key === item.key));
                  log("section_skip_reminder_clicked");
                  router.push(`/app/papers/${paperId}/stage/2`);
                }}
              >
                Go back to {item.title}
              </button>
            </p>
          ))}
        </div>
      ) : null}
        </>
      )}
    </div>
  );
}

/** Only shown when no Stage 1 assignment text exists for this paper. */
function AssignmentSeed({ paperId, onUse }: { paperId: string; onUse: (text: string) => void }) {
  const [text, setText] = useState("");
  return (
    <div className="mx-auto max-w-xl">
      <h1 className="font-display text-3xl text-rw-ink">Your assignment</h1>
      <p className="mt-2 text-sm text-rw-ink/70">
        We couldn&apos;t find the assignment text from Stage 1. Paste it here and coaching starts
        from that text, or{" "}
        <a href={`/app/papers/${paperId}/stage/1`} className="font-semibold text-rw-teal">
          go back to Stage 1
        </a>
        .
      </p>
      <Textarea className="mt-4" value={text} onChange={(event) => setText(event.target.value)} />
      <Button type="button" className="mt-4" disabled={!text.trim()} onClick={() => onUse(text.trim())}>
        Use this assignment
      </Button>
    </div>
  );
}

function OutlineDraft({
  paperId,
  sectionKey,
  label,
  value,
  enabled,
  onChange,
}: {
  paperId: string;
  sectionKey: string;
  label: string;
  value: string;
  enabled: boolean;
  onChange: (text: string) => void;
}) {
  // Keep the raw text the student typed. The parent stores a trimmed, filtered
  // note, and feeding that back on every keystroke ate spaces ("later.EDIT").
  const [text, setText] = useState(value);
  const [lastValue, setLastValue] = useState(value);
  if (value !== lastValue) {
    setLastValue(value);
    if (value.trim() && value.trim() !== text.trim()) setText(value);
  }
  const status = useDraftSave({
    paperId,
    fieldKey: `outline:${sectionKey}`,
    text,
    enabled,
    resume: draftPointer({ stage: 3, sectionKey }),
  });
  return (
    <>
      <Textarea
        className={`mt-3 min-h-[160px] w-full ${dsTextarea}`}
        rows={6}
        aria-label={`Outline notes for ${label}`}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          onChange(event.target.value);
        }}
      />
      <SaveStatus status={status} />
    </>
  );
}

function ProductNotes({
  title,
  intro,
  direction,
  sections,
  showLeads = false,
  editable = false,
  paperId,
  persist = false,
  onEdit,
  onContinue,
}: {
  title: string;
  intro: string;
  direction?: string;
  sections: RuntimeSection[];
  showLeads?: boolean;
  editable?: boolean;
  paperId?: string;
  persist?: boolean;
  onEdit?: (key: string, text: string) => void;
  onContinue: () => void;
}) {
  return (
    <section className="mt-2 space-y-4">
      <h1 className={dsH1}>{title}</h1>
      <p className={dsBody}>{intro}</p>
      {direction ? <p className="text-[16px] leading-[1.6] text-ds-ink">{direction}</p> : null}
      {sections.map((item) => (
        <article key={item.key} className={`${dsCard} p-6`}>
          <h2 className={dsLabel}>{item.title}</h2>
          <p className={`mt-1 ${dsCaption}`}>{item.needs}</p>
          {editable ? (
            <OutlineDraft
              paperId={paperId ?? ""}
              sectionKey={item.key}
              label={item.title}
              value={keptIdeas(item.ideas).join("\n")}
              enabled={Boolean(persist && paperId)}
              onChange={(text) => onEdit?.(item.key, text)}
            />
          ) : (
            keptIdeas(item.ideas).map((note) => (
              <p key={note} className="mt-2 text-[16px] leading-[1.6] text-ds-ink">Your note: {note}</p>
            ))
          )}
          {showLeads && visibleSourceLead(item.chosenLead) ? (
            <p className={`mt-2 ${dsBody}`}>Look up: {visibleSourceLead(item.chosenLead)}</p>
          ) : null}
        </article>
      ))}
      <DsButton onClick={onContinue}>Continue</DsButton>
    </section>
  );
}

function StageFive({
  locked,
  skipped,
  sections,
  onJump,
}: {
  locked: boolean;
  skipped: string[];
  sections: RuntimeSection[];
  onJump: (title: string) => void;
}) {
  if (locked) {
    return (
      <div className="mt-8 rounded-xl bg-white p-4">
        <h2 className="font-display text-2xl">Write in your words</h2>
        <p className="mt-2 text-sm text-rw-ink/75">
          You can write any section, or go back to one you skipped.
        </p>
        {skipped.map((title) => (
          <button key={title} type="button" className="mt-2 block text-sm font-semibold text-rw-teal" onClick={() => onJump(title)}>
            Go back to {title}
          </button>
        ))}
      </div>
    );
  }
  return (
    <div className="mt-8 space-y-3">
      <h2 className="font-display text-2xl">Write in your words</h2>
      {sections.map((section) => (
        <article key={section.key} className="rounded-xl bg-white p-4 text-sm">
          <h3 className="font-medium">{section.title}</h3>
          {section.concept ? <p>You&apos;re showing {section.concept}.</p> : null}
          {section.ideas.map((item) => (
            <p key={item}>Idea: {item}</p>
          ))}
          <p className="mt-2 text-rw-ink/70">Write those ideas in your own words.</p>
        </article>
      ))}
    </div>
  );
}

/** Where a Stage 2 section's unsent note is saved (server field and device copy). */
export function stanceDraftKey(sectionKey: string | null | undefined): string | null {
  return sectionKey ? `stance:${sectionKey}:draft` : null;
}

/** The first section with an unsent Stage 2 note, or -1. */
export function unsentSection(keys: string[], unsent: (key: string) => string): number {
  return keys.findIndex((key) => unsent(key).trim().length > 0);
}
