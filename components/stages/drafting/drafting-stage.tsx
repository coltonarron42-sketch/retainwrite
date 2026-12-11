"use client";

import { readScoped, writeScoped } from "@/lib/local/user-scope";
import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { connectorChips, type ConnectorRelation } from "@/lib/coaching/connectors";
import {
  FIRST_SUMMARY,
  INTRO_FOOTER,
  INTRO_FORMATS,
  OPENER,
  SHOT_SUMMARY,
  type IntroVariant,
} from "@/lib/coaching/introFormats";
import { CONCLUSION_PROMPTS, PARAGRAPH_SHAPES, ROUGH_INTRO_COPY, WRITE_FOR_ME_DECLINE } from "@/lib/coaching/paragraphShapes";
import { confirmedNotes } from "@/lib/coaching/locked-notes";
import { LOGIC_CONTINUE, LOGIC_MODERATE_TITLE, LOGIC_STRONG_HEADLINE, logicCheckFromNotes } from "@/lib/coaching/logicCheck";
import { labeledExample, wantsLabeledExample, wantsPaperWritten, type LabeledExample } from "@/lib/drafting/example-language";
import { buildFramework, type FrameworkParagraph } from "@/lib/drafting/framework";
import { buildLedger, type LedgerInput } from "@/lib/drafting/ledger";
import {
  CLOSING_OFFER_MESSAGE,
  CLOSING_SECONDARY_LABEL,
  addSomethingChoice,
  showConclusionClosingOffer,
  showFlowChecksLink,
  CLOSING_PRIMARY_LABEL,
} from "@/lib/drafting/closing-offer";
import { sourceIdeaIdsForCoachingCommit } from "@/lib/drafting/coaching-sentence-meta";
import { ghostDraftFromLocked, promptIntentIndex } from "@/lib/drafting/ghost-structure";
import { showDraftingFlowRecheck } from "@/lib/drafting/flow-recheck";
import {
  draftingSectionAllowed,
  FLOW_CHECKS_SCREEN,
  ideaIntentsForSection,
  resumeAfterDraftSave,
  studentDraftText,
  type DraftSectionRow,
} from "@/lib/drafting/write-order";
import { flagsForSection, shapeReadback, type ReadbackFlag } from "@/lib/drafting/readback";
import { readyForNextSectionLabel } from "@/lib/drafting/section-label";
import { draftBeatFromProgress, nextDraftScreen, type DraftScreen } from "@/lib/drafting/screen";
import { splitCitationCoachHelpOffer } from "@/lib/drafting/citation-coach-nudge";
import { fetchDraftCitationCoach } from "@/lib/drafting/draft-citation-coach-fetch";
import {
  createSerialSentenceSaveQueue,
  draftTextAfterSentenceCommit,
} from "@/lib/drafting/serial-section-sentence-save";
import { sentencesFromStoredProse } from "@/lib/drafting/sentences";
import { variantFromPromptType } from "@/lib/drafting/variants";
import { requestHiddenDraftMilestone } from "@/lib/drafting/requestMilestone";
import { COACHING_PASTE_SAVE_ERROR } from "@/lib/papers/coaching-draft-save-block";
import { isCoachingPastePersistError, persistField, persistFieldResult } from "@/lib/papers/persist";
import { draftBoxText, draftWipKey, sectionContentKey } from "@/lib/papers/draft-box";
import { resumeScreenAfterEdit, savedSectionText } from "@/lib/papers/student-paper";
import { draftProgressLabel } from "@/lib/drafting/progress-label";
import { useDraftSave } from "@/lib/papers/use-draft-save";
import { SaveStatus } from "@/components/stages/save-status";
import { DraftingMainChat } from "@/components/stages/chat/drafting-main-chat";
import { useRealtimeCall, useRealtimeFlag } from "@/components/stages/loop/realtime-voice";
import {
  appendVoiceArchive,
  voiceThreadAfterCall,
  type VoiceThreadLine,
} from "@/lib/voice/drafting-voice-transcript";
import { showSectionFlowCheckButton } from "@/lib/drafting/section-flow-check";
import { flattenPaperSentences } from "@/lib/flow-checks/paper-sentences";
import { paperHasSavedStudentSentence } from "@/lib/pau-grade/grade-eligibility";
import type { PauGradeImproveBridge } from "@/components/stages/chat/pau-grade-in-chat";
import { emptyConfirmedTitles } from "@/lib/papers/student-paper";
import { buildSkeleton } from "@/lib/skeleton/build";
import { textMatchesCoachingExample } from "@/lib/flow-checks/example-paste-guard";
import { sentenceHasParentheticalCitation } from "@/lib/flow-checks/formatting";
import { wordCount } from "@/lib/utils";

type Props = {
  paperId: string;
  promptType: "lesson" | "personal_experience" | "mixed";
  storyAngle: string;
  thesis: string;
  lessonConcept: string | null;
  sections: {
    key: string;
    title: string;
    kind: string;
    mode: "lesson" | "memory";
    ideas: string[];
    lockedNotes?: string[];
    chosenLead: string | null;
    teachAspect: string | null;
  }[];
  savedBeat?: unknown;
  /** Locked Stage 2 sections, in order. When set, this replaces the generic intro/body/conclusion plan. */
  paragraphs?: FrameworkParagraph[] | null;
  /** Open this section's writing box. Exact key from the skeleton. */
  focusSection?: string | null;
  /** The paper's real stage. Autosave may only point the resume at this stage. */
  paperStage?: number;
  /** Where the last section sends the student. My Papers, never a revision stage. */
  exitHref?: string;
  /** Legacy stage 5 still records progress. The skeleton path must not move current_stage. */
  persistProgress?: boolean;
  /** A finished paper stays Ready until the student saves a new sentence. */
  keepReady?: boolean;
  /** Matches the paper's real status. Ready is never shown as Drafting. */
  stageLabel?: string;
  /** Shown when a locked tab redirected the student to another section. */
  lockedTabNote?: string | null;
  /** Saved section text. Absent until this section has been saved. An empty string is a cleared section. */
  savedContent?: string | null;
  /** Confirmed sections, so a save can put the paper back to Ready when every one has text. */
  sectionFacts?: { key: string; status?: string | null; ideas?: string[] | null }[];
  savedDrafts?: Record<string, string | null | undefined>;
  /** Pau grade examples that must not be pasted into this section's draft. */
  blockedCoachingExamples?: string[];
  /** Prior flow-check analysis exists (re-check after edits). */
  hasStoredFlowAnalysis?: boolean;
  /** Server-loaded grade so the card shows on first paint (checker claim). */
  initialPauGrade?: import("@/lib/pau-grade/seed-from-autosaves").PauGradeSeed | null;
  /** Pinned assignment card in main chat (draft path). */
  assignmentCard?: { title: string; subtitle: string } | null;
};

type Saved = Record<string, string[]>;

const ORDINALS = ["one", "two", "three", "four", "five", "six", "seven", "eight"];
const INTRO_LOCKED_TAB_HINT = "Introduction unlocks once every body section has your words.";

/** Scoped per user (see lib/local/user-scope). */
function storageName(paperId: string) {
  return `drafting:${paperId}`;
}

/** Pre-scoping key, read once and moved. */
function storageKey(paperId: string) {
  return `rw_draft_${paperId}`;
}

function voiceArchiveKey(paperId: string, sectionKey: string) {
  return `drafting:voice:${paperId}:${sectionKey}`;
}

function readVoiceArchive(paperId: string, sectionKey: string): VoiceThreadLine[] {
  try {
    const raw = readScoped(voiceArchiveKey(paperId, sectionKey));
    const parsed = JSON.parse(raw ?? "null") as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (row): row is VoiceThreadLine =>
        Boolean(row && typeof row === "object" && (row as VoiceThreadLine).who && typeof (row as VoiceThreadLine).text === "string"),
    );
  } catch {
    return [];
  }
}

function writeVoiceArchive(paperId: string, sectionKey: string, lines: VoiceThreadLine[]) {
  writeScoped(voiceArchiveKey(paperId, sectionKey), JSON.stringify(lines));
}

export function DraftingStage({
  paperId,
  promptType,
  storyAngle,
  thesis,
  lessonConcept,
  sections,
  savedBeat = null,
  persist = true,
  paragraphs = null,
  focusSection = null,
  paperStage = 5,
  exitHref = "/app",
  persistProgress = true,
  keepReady = false,
  stageLabel = "Drafting",
  lockedTabNote = null,
  savedContent,
  sectionFacts = [],
  savedDrafts = {},
  blockedCoachingExamples = [],
  hasStoredFlowAnalysis = false,
  initialPauGrade = null,
  assignmentCard = null,
}: Props & { persist?: boolean }) {
  const router = useRouter();
  const ledger = useMemo(
    () =>
      buildLedger({
        paperId,
        promptType,
        storyAngle,
        thesis,
        lessonConcept,
        sections,
      } satisfies LedgerInput),
    [paperId, promptType, storyAngle, thesis, lessonConcept, sections],
  );
  const built = useMemo(() => buildFramework(ledger), [ledger]);
  const plan = paragraphs?.length ? paragraphs : built;
  const variant = variantFromPromptType(promptType, sections[0]?.mode);
  const [index, setIndex] = useState(() => {
    if (!focusSection || !paragraphs?.length) return 0;
    const found = paragraphs.findIndex((row) => row.key === focusSection || row.sectionKey === focusSection);
    return found >= 0 ? found : 0;
  });
  const [step, setStep] = useState<"opener" | "read" | "draft" | "tighten">(focusSection ? "read" : "opener");
  const [choice, setChoice] = useState<"shot" | "breakdown" | null>(null);
  const [showShape, setShowShape] = useState(false);
  const lockedSeed = (() => {
    if (!focusSection) return "";
    const row = (paragraphs ?? []).find((item) => item.key === focusSection || item.sectionKey === focusSection);
    return confirmedNotes(row?.notes)[0] ?? "";
  })();
  const initialSectionSaved = focusSection
    ? savedSectionText(typeof savedContent === "string" ? savedContent : savedDrafts[focusSection])
    : "";
  const boxSeed = draftBoxText(lockedSeed, savedContent);
  const [draft, setDraft] = useState(() => (focusSection ? "" : lockedSeed ? "" : boxSeed));
  const boxTouched = useRef(false);
  const boxSection = focusSection || plan[index]?.key || "section";
  const contentKey = sectionContentKey(focusSection ?? boxSection);
  const wipKey = draftWipKey(focusSection ?? boxSection);
  const editScreen =
    focusSection && sectionFacts.length
      ? resumeScreenAfterEdit(sectionFacts, savedDrafts, { key: boxSection, text: draft })
      : null;
  const showReady = focusSection ? false : editScreen ? editScreen === "ready" : keepReady;
  const statusEyebrow = focusSection ? "Drafting" : showReady ? "Ready" : stageLabel;
  const [orientation, setOrientation] = useState<string[]>([]);
  const [committedSectionText, setCommittedSectionText] = useState(() => initialSectionSaved);
  const committedSectionRef = useRef(initialSectionSaved);
  useEffect(() => {
    committedSectionRef.current = committedSectionText;
  }, [committedSectionText]);
  const [localSectionDrafts, setLocalSectionDrafts] = useState(savedDrafts);
  const [closingOffer, setClosingOffer] = useState(false);
  const [suppressPrompts, setSuppressPrompts] = useState(false);
  const [draftRevision, setDraftRevision] = useState(0);
  const [pasteBlocklist, setPasteBlocklist] = useState(blockedCoachingExamples);
  const [walkPasteExamples, setWalkPasteExamples] = useState<string[]>([]);
  useEffect(() => {
    setPasteBlocklist(blockedCoachingExamples);
  }, [blockedCoachingExamples]);
  useEffect(() => {
    void fetch(`/api/papers/${paperId}/coaching-examples`)
      .then(async (res) => (res.ok ? res.json() : null))
      .then((data: { examples?: string[] } | null) => {
        if (data?.examples?.length) setPasteBlocklist(data.examples);
      })
      .catch(() => undefined);
  }, [paperId]);
  const coachingPasteBlocklist = useMemo(
    () => [...new Set([...pasteBlocklist, ...walkPasteExamples])],
    [pasteBlocklist, walkPasteExamples],
  );
  const coachingPasteBlocked = useCallback(
    (text: string) => textMatchesCoachingExample(text, coachingPasteBlocklist),
    [coachingPasteBlocklist],
  );
  const draftStatus = useDraftSave({
    paperId,
    fieldKey: focusSection ? wipKey : draftWipKey(boxSection),
    text: draft,
    enabled: persist,
    resume: { stage: paperStage, sectionKey: plan[index]?.key ?? null, screen: showReady ? "ready" : "drafting" },
    allowPersist: (text) => !coachingPasteBlocked(text),
    onPersistBlocked: () => setCoachingPasteError(COACHING_PASTE_SAVE_ERROR),
  });
  const [saved, setSaved] = useState<Saved>({});
  const savedRef = useRef<Saved>({});
  savedRef.current = saved;
  const [sentenceCommitPending, setSentenceCommitPending] = useState(0);
  type SentencePersistCtx = {
    paperId: string;
    persist: boolean;
    paperStage: number;
    focusSection: string | null;
    keepReady: boolean;
    plan: FrameworkParagraph[];
    paragraphs: FrameworkParagraph[] | null;
    coachingPasteBlocked: (text: string) => boolean;
    draftRowsFromFacts: () => DraftSectionRow[];
    localSectionDrafts: Record<string, string | null | undefined>;
    setCoachingPasteError: (msg: string | null) => void;
    setError: (msg: string | null) => void;
    setLocalSectionDrafts: Dispatch<SetStateAction<Record<string, string | null | undefined>>>;
    setCitationNudge: (msg: string | null) => void;
    setCitationCoachTarget: (target: { sectionKey: string; sentence: string } | null) => void;
    setCitationArticleResults: Dispatch<SetStateAction<{ title: string; url: string; why: string; citeHint: string }[]>>;
    setCitationArticleMessage: Dispatch<SetStateAction<string | null>>;
    currentKind: string;
    suppressPrompts: boolean;
    setClosingOffer: (v: boolean) => void;
  };
  const sentencePersistCtx = useRef<SentencePersistCtx>({} as SentencePersistCtx);
  const sentenceSaveQueueRef = useRef<ReturnType<typeof createSerialSentenceSaveQueue> | null>(null);
  const [screen, setScreen] = useState<DraftScreen>("zoomed_in");
  const [checked, setChecked] = useState(false);
  const [promptCursor, setPromptCursor] = useState(0);
  const [coachingPasteError, setCoachingPasteError] = useState<string | null>(null);
  const [reduceMotion, setReduceMotion] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [jumpBack, setJumpBack] = useState<number | null>(null);
  const [decline, setDecline] = useState(false);
  const [example, setExample] = useState<LabeledExample | null>(null);
  const [ideaCursor, setIdeaCursor] = useState(0);
  const [lightNote, setLightNote] = useState<string | null>(null);
  const [citationNudge, setCitationNudge] = useState<string | null>(null);
  const [citationCoachTarget, setCitationCoachTarget] = useState<{ sectionKey: string; sentence: string } | null>(null);
  const [citationArticleLoading, setCitationArticleLoading] = useState(false);
  const [citationArticleMessage, setCitationArticleMessage] = useState<string | null>(null);
  const [citationArticleResults, setCitationArticleResults] = useState<
    { title: string; url: string; why: string; citeHint: string }[]
  >([]);
  const [logicTier, setLogicTier] = useState<"pass" | "moderate" | "strong" | null>(null);
  const [logicContinued, setLogicContinued] = useState(false);
  const [serverFlags, setServerFlags] = useState<ReadbackFlag[]>([]);
  const [serverIdeas, setServerIdeas] = useState<{ id: string; text: string; sectionKey: string }[] | null>(null);
  const milestoneHeading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    setLocalSectionDrafts(savedDrafts);
  }, [savedDrafts]);

  useEffect(() => {
    if (!citationNudge || !draft.trim()) return;
    setCitationNudge(null);
    setCitationCoachTarget(null);
    setCitationArticleResults([]);
    setCitationArticleMessage(null);
  }, [draft, citationNudge]);

  useEffect(() => {
    if (!focusSection) return;
    boxTouched.current = false;
    const saved = savedSectionText(typeof savedContent === "string" ? savedContent : savedDrafts[focusSection]);
    setCommittedSectionText(saved);
    setDraft("");
    setClosingOffer(false);
    setSuppressPrompts(false);
    setOrientation([]);
    const found = plan.findIndex((row) => row.key === focusSection || row.sectionKey === focusSection);
    if (found >= 0) setIndex(found);
  }, [focusSection, savedContent, savedDrafts, plan]);

  useEffect(() => {
    setReduceMotion(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    if (persist) {
      void fetch(`/api/papers/${paperId}/autosave`)
        .then(async (res) => (res.ok ? res.json() : null))
        .then((data: { drafts?: { fieldKey: string; text: string }[] } | null) => {
          const drafts = data?.drafts ?? [];
          if (!drafts.length) return;
          setSaved((prev) => {
            const next = { ...prev };
            for (const row of drafts) {
              if (!row.fieldKey.startsWith("draft:") || row.fieldKey.endsWith(":wip")) continue;
              const key = row.fieldKey.slice("draft:".length);
              if (focusSection && key === focusSection) continue;
              if (!next[key]?.length && row.text.trim()) next[key] = sentencesFromStoredProse(row.text);
            }
            return next;
          });
          if (focusSection && !boxTouched.current) {
            const wip = drafts.find((row) => row.fieldKey === draftWipKey(focusSection));
            if (wip) setDraft(savedSectionText(wip.text));
            const content = drafts.find((row) => row.fieldKey === sectionContentKey(focusSection));
            if (content) setCommittedSectionText(savedSectionText(content.text));
          }
        })
        .catch(() => undefined);
    }
    const raw = readScoped(storageName(paperId), storageKey(paperId));
    const focusAt = focusSection
      ? plan.findIndex((row) => row.key === focusSection || row.sectionKey === focusSection)
      : -1;
    if (!raw) {
      if (focusAt >= 0) {
        setIndex(focusAt);
        setStep("read");
        setScreen("zoomed_in");
        return;
      }
      const beat = draftBeatFromProgress(savedBeat);
      if (!beat) return;
      const found = plan.findIndex((row) => row.key === beat.sectionKey || row.sectionKey === beat.sectionKey);
      if (found >= 0) setIndex(found);
      setStep(beat.step);
      setScreen(beat.screen);
      return;
    }
    try {
      const parsed = JSON.parse(raw) as {
        index?: number;
        step?: typeof step;
        choice?: typeof choice;
        saved?: Saved;
        screen?: DraftScreen;
      };
      if (parsed.choice) setChoice(parsed.choice);
      if (parsed.saved) setSaved(parsed.saved);
      if (focusAt >= 0) {
        setIndex(focusAt);
        setStep("read");
        setScreen("zoomed_in");
      } else {
        if (parsed.index != null) setIndex(parsed.index);
        if (parsed.step) setStep(parsed.step);
        if (parsed.screen) setScreen(parsed.screen);
      }
    } catch {
      /* resume at the opener */
    }
  }, [paperId, plan, savedBeat, focusSection]);

  useEffect(() => {
    writeScoped(storageName(paperId),
      JSON.stringify({ index, step, choice, saved, screen, draftingMode: "muscle" }),
    );
    if (!persist || !persistProgress || keepReady) return;
    void fetch(`/api/papers/${paperId}/progress`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        currentStage: 5,
        progress: [{ stage: 5, status: "in_progress" }],
        data: {
          draftingMode: "muscle",
          resumeBeat: { stage: 5, sectionKey: plan[index]?.key ?? "intro", step, paragraphKey: plan[index]?.key },
          screen,
        },
      }),
    });
  }, [paperId, index, step, choice, saved, screen, plan, persist, persistProgress, keepReady]);

  useEffect(() => {
    if (screen !== "review_all") return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setScreen("milestone");
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [screen]);

  useEffect(() => {
    if (screen === "milestone") milestoneHeading.current?.focus();
  }, [screen]);

  function draftRowsFromFacts(): DraftSectionRow[] {
    if (!sectionFacts.length) {
      return sections.map((meta) => ({
        key: meta.key,
        title: meta.title,
        kind: meta.kind,
        status: "confirmed",
        ideas: meta.ideas,
        lockedNotes: meta.lockedNotes?.length ? meta.lockedNotes : confirmedNotes(meta.ideas),
      }));
    }
    return sectionFacts.map((s) => {
      const meta = sections.find((row) => row.key === s.key);
      return {
        key: s.key,
        title: meta?.title ?? s.key,
        kind: meta?.kind ?? "body",
        status: s.status ?? "confirmed",
        ideas: s.ideas,
        lockedNotes:
          meta?.lockedNotes?.length
            ? meta.lockedNotes
            : meta
              ? confirmedNotes(meta.ideas)
              : confirmedNotes(s.ideas ?? []),
      };
    });
  }

  if (!sentenceSaveQueueRef.current) {
    sentenceSaveQueueRef.current = createSerialSentenceSaveQueue({
      getSentences: (sectionKey) => {
        const ctx = sentencePersistCtx.current;
        if (ctx.focusSection === sectionKey) {
          const prose = committedSectionRef.current;
          return prose.trim() ? sentencesFromStoredProse(prose) : [];
        }
        return savedRef.current[sectionKey] ?? [];
      },
      setSentences: (sectionKey, sentences) => {
        const ctx = sentencePersistCtx.current;
        if (ctx.focusSection === sectionKey) {
          const merged = sentences.join(" ");
          committedSectionRef.current = merged;
          setCommittedSectionText(merged);
          setLocalSectionDrafts((prev) => ({ ...prev, [sectionKey]: merged }));
          return;
        }
        savedRef.current = { ...savedRef.current, [sectionKey]: sentences };
        setSaved(savedRef.current);
      },
      persist: async (request) => {
        const ctx = sentencePersistCtx.current;
        const rows = ctx.draftRowsFromFacts();
        const sourceIdeaIds = request.sourceIdeaIds.length
          ? request.sourceIdeaIds
          : sourceIdeaIdsForCoachingCommit(rows, request.sectionKey, request.proseBefore);
        const editingFocus = ctx.focusSection === request.sectionKey;
        const sectionText = editingFocus ? request.nextSentences.join(" ") : request.committed;
        if (ctx.coachingPasteBlocked(sectionText) || ctx.coachingPasteBlocked(request.sentence)) {
          ctx.setCoachingPasteError(COACHING_PASTE_SAVE_ERROR);
          return false;
        }
        if (!editingFocus) {
          const editingLocked = Boolean(ctx.paragraphs?.length);
          const statuses = ctx.plan.map((row) => ({
            key: row.key,
            sectionKey: row.sectionKey,
            status: (savedRef.current[row.key]?.length ? "saved" : row.key === request.sectionKey ? "open" : "locked") as
              | "locked"
              | "open"
              | "saved",
            confirmed: editingLocked ? true : undefined,
          }));
          const writeRes = await fetch(`/api/papers/${ctx.paperId}/draft/write`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ paragraphs: statuses, targetKey: request.sectionKey, text: request.sentence }),
          });
          if (!writeRes.ok) {
            ctx.setError("Couldn't save this sentence. It is still in the box.");
            return false;
          }
        }
        if (!ctx.persist) return true;
        const screenAfter = editingFocus
          ? resumeAfterDraftSave({
              sections: rows,
              drafts: { ...ctx.localSectionDrafts, [request.sectionKey]: sectionText },
              editing: { key: request.sectionKey, text: sectionText },
            })
          : null;
        const savedResult = await persistFieldResult(ctx.paperId, {
          fieldKey: editingFocus ? sectionContentKey(request.sectionKey) : `draft:${request.sectionKey}`,
          text: sectionText,
          submitted: true,
          sentenceCommit: { text: request.sentence, sourceIdeaIds },
          resume: {
            stage: ctx.paperStage,
            sectionKey: request.sectionKey,
            screen: editingFocus ? (screenAfter === "ready" ? "ready" : "drafting") : ctx.keepReady ? "ready" : "drafting",
          },
        });
        if (!savedResult.ok) {
          if (isCoachingPastePersistError(savedResult.error)) {
            ctx.setCoachingPasteError(COACHING_PASTE_SAVE_ERROR);
            return false;
          }
          ctx.setError(
            editingFocus ? "Couldn't save this section. It is still in the box." : "Couldn't save this sentence. It is still in the box.",
          );
          return false;
        }
        await persistField(ctx.paperId, {
          fieldKey: draftWipKey(editingFocus ? request.sectionKey : ctx.focusSection || request.sectionKey),
          text: "",
          submitted: false,
          resume: {
            stage: ctx.paperStage,
            sectionKey: request.sectionKey,
            screen: editingFocus ? (screenAfter === "ready" ? "ready" : "drafting") : ctx.keepReady ? "ready" : "drafting",
          },
        });
        if (editingFocus) {
          const structure = ghostDraftFromLocked(rows);
          const kind = ctx.plan.find((row) => row.key === request.sectionKey)?.kind ?? ctx.currentKind;
          if (
            showConclusionClosingOffer({
              sectionKey: request.sectionKey,
              kind,
              structure,
              sectionText,
              suppressPrompts: ctx.suppressPrompts,
            })
          ) {
            ctx.setClosingOffer(true);
          }
        }
        if (ctx.persist) {
          const commitSentence = request.sentence.replace(/\s+/g, " ").trim();
          if (sentenceHasParentheticalCitation(commitSentence)) {
            ctx.setCitationNudge(null);
            ctx.setCitationCoachTarget(null);
            ctx.setCitationArticleResults([]);
            ctx.setCitationArticleMessage(null);
          } else {
            ctx.setCitationCoachTarget({ sectionKey: request.sectionKey, sentence: request.sentence });
            fetchDraftCitationCoach({
              paperId: ctx.paperId,
              sectionKey: request.sectionKey,
              sentence: request.sentence,
              onMessage: ctx.setCitationNudge,
            });
          }
        }
        return true;
      },
    });
  }
  sentencePersistCtx.current = {
    paperId,
    persist,
    paperStage,
    focusSection,
    keepReady,
    plan,
    paragraphs,
    coachingPasteBlocked,
    draftRowsFromFacts,
    localSectionDrafts,
    setCoachingPasteError,
    setError,
    setLocalSectionDrafts,
    setCitationNudge,
    setCitationCoachTarget,
    setCitationArticleResults,
    setCitationArticleMessage,
    currentKind: plan[index]?.kind ?? "",
    suppressPrompts,
    setClosingOffer,
  };

  useEffect(() => {
    const queue = sentenceSaveQueueRef.current;
    if (!queue) return;
    return queue.subscribePending(setSentenceCommitPending);
  }, []);

  function rowDraftProse(sectionKey: string): string {
    if (focusSection) {
      if (sectionKey === focusSection) return sectionProse(sectionKey);
      return studentDraftText(localSectionDrafts, sectionKey);
    }
    return (saved[sectionKey] ?? []).join(" ");
  }

  function sectionProse(sectionKey: string): string {
    if (focusSection === sectionKey) {
      const base = committedSectionText;
      const extra = draft.trim();
      return extra ? (base ? `${base} ${extra}` : extra) : base;
    }
    return savedSectionText(localSectionDrafts[sectionKey]);
  }

  const confirmedSectionCount = sectionFacts.filter((s) => (s.status ?? "confirmed") === "confirmed").length;

  useEffect(() => {
    const beatSection = plan[index];
    if (!focusSection || !beatSection || !sectionFacts.length || suppressPrompts || closingOffer) return;
    const intents = ideaIntentsForSection({
      key: beatSection.key,
      title: beatSection.title,
      kind: beatSection.kind,
      lockedNotes: beatSection.notes,
    });
    const rows = draftRowsFromFacts();
    const structure = ghostDraftFromLocked(rows);
    const sectionText = sectionProse(beatSection.key);
    const intentIndex = promptIntentIndex(structure, beatSection.key, sectionText);
    const planIndex = plan.findIndex((row) => row.key === beatSection.key);
    void fetch(`/api/papers/${paperId}/draft/orientation`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sectionKey: beatSection.key,
        sectionTitle: beatSection.title,
        kind: beatSection.kind,
        sectionIndex: planIndex >= 0 ? planIndex : index,
        totalSections: confirmedSectionCount || plan.length,
        lockedIdea: intents[intentIndex] ?? intents[0] ?? "",
        intentIndex,
        sections: draftRowsFromFacts().map((row) => ({
          key: row.key,
          title: row.title,
          kind: row.kind,
          status: row.status ?? "confirmed",
          ideas: row.ideas ?? [],
        })),
      }),
    })
      .then(async (res) => (res.ok ? res.json() : null))
      .then((data: { lines?: string[] } | null) => {
        if (data?.lines?.length) setOrientation(data.lines);
      })
      .catch(() => undefined);
  }, [
    focusSection,
    paperId,
    index,
    plan,
    saved,
    sectionFacts,
    sections,
    suppressPrompts,
    closingOffer,
    committedSectionText,
    draft,
    localSectionDrafts,
    confirmedSectionCount,
  ]);

  async function goToFlowChecks(sectionKey: string) {
    const text = sectionProse(sectionKey);
    if (persist) {
      await persistField(paperId, {
        fieldKey: sectionContentKey(sectionKey),
        text,
        submitted: true,
        resume: { stage: paperStage, sectionKey, screen: FLOW_CHECKS_SCREEN },
      });
    }
    router.push(`/app/papers/${paperId}/flow-checks`);
  }

  const current = plan[index];
  const flowChecksLinkVisible = useMemo(() => {
    if (!focusSection || !current || !suppressPrompts) return false;
    const structure = ghostDraftFromLocked(draftRowsFromFacts());
    return showFlowChecksLink({
      sectionKey: focusSection,
      kind: current.kind,
      structure,
      sectionText: sectionProse(focusSection),
      suppressPrompts,
    });
  }, [focusSection, current, suppressPrompts, committedSectionText, draft, localSectionDrafts, sectionFacts, sections]);
  const flowRecheckVisible = useMemo(() => {
    if (!focusSection) return false;
    const rows = draftRowsFromFacts();
    const mergedDrafts = { ...localSectionDrafts, [focusSection]: sectionProse(focusSection) };
    return showDraftingFlowRecheck({
      focusSection,
      sections: rows,
      drafts: mergedDrafts,
      hasStoredAnalysis: hasStoredFlowAnalysis,
      sectionHasText: sectionProse(focusSection).trim().length > 0,
    });
  }, [
    focusSection,
    hasStoredFlowAnalysis,
    committedSectionText,
    draft,
    localSectionDrafts,
    sectionFacts,
    sections,
  ]);
  const savedSectionSentences = useMemo(
    () => sentencesFromStoredProse(committedSectionText).filter((s) => s.trim().length > 0),
    [committedSectionText],
  );
  const sentences = current ? saved[current.key] ?? [] : [];
  const localIdeas = (current?.notes ?? []).map((text, ideaIndex) => ({
    id: `${current?.key ?? "p"}-${ideaIndex}`,
    text,
    sectionKey: current?.sectionKey ?? "",
  }));
  const noteKey = localIdeas.map((idea) => idea.text).join("|");
  const readback = shapeReadback({ ideas: localIdeas });
  const flags = flagsForSection(serverFlags.length ? serverFlags : readback.flags, {
    key: current?.key ?? "",
    sectionKey: current?.sectionKey,
    title: current?.title ?? "",
  }).filter((flag) => !(lockedSeed && flag.kind === "gap"));
  useEffect(() => {
    if (!current || localIdeas.length === 0) {
      setServerFlags([]);
      setServerIdeas(null);
      return;
    }
    let cancelled = false;
    void fetch(`/api/papers/${paperId}/draft/readback`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ideas: localIdeas,
        labels: sections.map((section) => ({ key: section.key, title: section.title })),
      }),
    })
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json()) as {
          ideas?: { id: string; text: string; sectionKey: string }[];
          flags?: ReadbackFlag[];
        };
        if (cancelled) return;
        if (data.ideas) setServerIdeas(data.ideas);
        if (data.flags) setServerFlags(data.flags.slice(0, 2));
      })
      .catch(() => {
        if (!cancelled) {
          setServerFlags([]);
          setServerIdeas(null);
        }
      });
    return () => {
      cancelled = true;
    };
    // noteKey is the stable content of localIdeas for this paragraph.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paperId, current?.key, noteKey]);
  const skeleton = buildSkeleton(
    plan.map((row) => {
      const prose = rowDraftProse(row.key);
      return {
        key: row.key,
        title: row.title,
        notes: row.notes,
        sentences: prose.trim() ? prose.split(/\n/).filter(Boolean) : [],
      };
    }),
  );

  function sectionTabAllowed(sectionKey: string, kind: string): boolean {
    const rows: DraftSectionRow[] = draftRowsFromFacts();
    return draftingSectionAllowed({ key: sectionKey, kind }, rows, localSectionDrafts);
  }

  const draftRef = useRef(draft);
  const saveSentenceRef = useRef<() => Promise<void>>(async () => {});
  const currentPauPromptRef = useRef("");
  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);

  const voiceSectionKey = focusSection ?? plan[index]?.key ?? "";
  const voiceMainChatEnabled =
    Boolean(focusSection) && !closingOffer && (step === "read" || step === "draft" || step === "tighten");
  const rtFlag = useRealtimeFlag(paperId);
  const rtMode = rtFlag === true && voiceMainChatEnabled;
  const [voiceArchive, setVoiceArchive] = useState<VoiceThreadLine[]>([]);
  useEffect(() => {
    if (!voiceSectionKey) {
      setVoiceArchive([]);
      return;
    }
    setVoiceArchive(readVoiceArchive(paperId, voiceSectionKey));
  }, [paperId, voiceSectionKey]);

  const voiceShapeLine = current
    ? current.kind === "conclusion"
      ? PARAGRAPH_SHAPES.conclusion.line
      : current.kind === "intro"
        ? SHOT_SUMMARY.intro
        : current.kind === "counter"
          ? PARAGRAPH_SHAPES.counter.line
          : PARAGRAPH_SHAPES.body.line
    : "";
  const voicePauPrompt = (orientation.length ? orientation[orientation.length - 1] : null) ?? voiceShapeLine;
  const progressIndexEarly =
    focusSection != null
      ? plan.findIndex((row) => row.key === focusSection || row.sectionKey === focusSection)
      : index;
  useEffect(() => {
    currentPauPromptRef.current = voicePauPrompt;
  }, [voicePauPrompt]);

  const rt = useRealtimeCall({
    paperId,
    stage: 3,
    saveNote: async (spoken, kind) => {
      const t = spoken.trim();
      if (kind === "submit") {
        if (!draftRef.current.trim()) return { ok: false, result: "empty" };
        await saveSentenceRef.current();
        return { ok: true, result: "saved", screen: currentPauPromptRef.current };
      }
      if (!t) return { ok: false, result: "empty" };
      setDraft((prev) => {
        boxTouched.current = true;
        const trimmed = prev.trim();
        return trimmed ? `${trimmed} ${t}` : t;
      });
      return { ok: true, result: "in_box", screen: currentPauPromptRef.current };
    },
    welcome: () => ({
      welcome: false,
      index: progressIndexEarly >= 0 ? progressIndexEarly : index,
    }),
  });

  const archiveVoiceCall = useCallback(() => {
    const snap = [...rt.live];
    const savedNow = sentencesFromStoredProse(committedSectionRef.current).filter((line) => line.trim().length > 0);
    const block = voiceThreadAfterCall(snap, savedNow);
    rt.stop();
    if (!voiceSectionKey || !block.length) return;
    setVoiceArchive((prev) => {
      const next = appendVoiceArchive(prev, block);
      writeVoiceArchive(paperId, voiceSectionKey, next);
      return next;
    });
  }, [paperId, rt, voiceSectionKey]);

  const voiceScreenText = [assignmentCard?.title ?? current?.title, ...orientation, voicePauPrompt]
    .filter((line): line is string => Boolean(line && String(line).trim()))
    .join(" ");
  const rtScreenKey = `${voiceSectionKey}:${savedSectionSentences.length}:${voicePauPrompt}:${rt.on ? 1 : 0}`;
  useEffect(() => {
    if (!rt.on || !rtMode) return;
    rt.setScreen(voiceScreenText, [], false, voicePauPrompt);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- screen sync per Pau prompt
  }, [rtScreenKey, rtMode, voiceScreenText, voicePauPrompt]);

  const improveEmptyTitles = useMemo(
    () =>
      emptyConfirmedTitles(
        sectionFacts.length
          ? sectionFacts.map((row) => ({
              key: row.key,
              status: row.status ?? "confirmed",
            }))
          : sections.map((row) => ({ key: row.key, status: "confirmed" as const })),
        { ...savedDrafts, ...localSectionDrafts },
      ),
    [sectionFacts, sections, savedDrafts, localSectionDrafts],
  );

  const pauGradeImproveBridge = useMemo((): PauGradeImproveBridge | null => {
    if (!focusSection) return null;
    const sectionRows = sectionFacts.length
      ? sectionFacts.map((row) => ({
          key: row.key,
          title: sections.find((s) => s.key === row.key)?.title ?? row.key,
          kind: sections.find((s) => s.key === row.key)?.kind ?? "body",
        }))
      : sections.map((row) => ({ key: row.key, title: row.title, kind: row.kind }));
    const sentences = flattenPaperSentences({
      sections: sectionRows.map((row) => ({ ...row, ideas: [], status: "confirmed" })),
      drafts: { ...savedDrafts, ...localSectionDrafts, [focusSection]: committedSectionText },
    });
    return {
      sections: sectionRows,
      thesis,
      sentences,
      emptySectionTitles: improveEmptyTitles,
      onFocusSection: (sectionKey: string) => {
        if (sectionKey === focusSection) return;
        router.push(`/app/papers/${paperId}/draft?section=${encodeURIComponent(sectionKey)}`);
      },
      onWalkExamples: (examples: string[]) => setWalkPasteExamples(examples),
    };
  }, [
    focusSection,
    sectionFacts,
    sections,
    savedDrafts,
    localSectionDrafts,
    committedSectionText,
    thesis,
    improveEmptyTitles,
    paperId,
    router,
  ]);

  const pauGradeEligible = useMemo(() => {
    const mergedDrafts: Record<string, string | null | undefined> = { ...savedDrafts, ...localSectionDrafts };
    if (focusSection) {
      const live = committedSectionText.trim() ? committedSectionText : mergedDrafts[focusSection];
      if (typeof live === "string" && live.trim()) mergedDrafts[focusSection] = live;
    }
    const rows =
      sectionFacts.length > 0
        ? sectionFacts.map((row) => ({ key: row.key, status: row.status }))
        : sections.map((row) => ({ key: row.key, status: "confirmed" as const }));
    return paperHasSavedStudentSentence(rows, mergedDrafts);
  }, [savedDrafts, localSectionDrafts, focusSection, committedSectionText, sectionFacts, sections]);

  if (!current) return null;

  const readyNextLabel = readyForNextSectionLabel(plan, index);

  async function openDraftCitationHelp() {
    if (!citationCoachTarget) return;
    setCitationArticleLoading(true);
    setCitationArticleMessage(null);
    setCitationArticleResults([]);
    try {
      const res = await fetch(`/api/papers/${paperId}/flow-checks/citation-articles`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sentence: citationCoachTarget.sentence }),
      });
      const data = (await res.json()) as {
        message?: string | null;
        articles?: { title: string; url: string; why: string; citeHint: string }[];
        error?: string;
      };
      if (!res.ok) {
        setError(data.error ?? "Couldn't search for articles right now.");
        return;
      }
      setCitationArticleMessage(data.message ?? null);
      setCitationArticleResults(data.articles ?? []);
    } finally {
      setCitationArticleLoading(false);
    }
  }

  async function saveSentence() {
    if (!current || !draft.trim()) return;
    if (wantsPaperWritten(draft)) {
      setDecline(true);
      setExample(null);
      return;
    }
    if (wantsLabeledExample(draft)) {
      setExample(labeledExample(current.kind));
      setDecline(false);
      return;
    }
    const sentence = draft.trim();
    const sectionKey = focusSection || current.key;
    const priorPreview = focusSection
      ? committedSectionRef.current || committedSectionText
      : (savedRef.current[sectionKey] ?? []).join("\n");
    const mergedPreview = focusSection ? (priorPreview ? `${priorPreview} ${sentence}` : sentence) : null;
    if (coachingPasteBlocked(sentence) || (mergedPreview && coachingPasteBlocked(mergedPreview))) {
      setCoachingPasteError(COACHING_PASTE_SAVE_ERROR);
      return;
    }
    setDecline(false);
    const queue = sentenceSaveQueueRef.current;
    if (!queue) return;
    const result = await queue.enqueue(sectionKey, sentence, []);
    setDraft((current) =>
      draftTextAfterSentenceCommit({
        attemptedSentence: sentence,
        draftInBox: current,
        result,
      }),
    );
    if (!result.ok) return;
    if (!result.skipped) {
      boxTouched.current = true;
      setDraftRevision((revision) => revision + 1);
      setCitationNudge(null);
      setCitationArticleResults([]);
      setCitationArticleMessage(null);
    }
    setError(null);
  }
  saveSentenceRef.current = async () => {
    await saveSentence();
  };

  async function finishParagraph() {
    const text = focusSection ? draft : (saved[current.key] ?? []).join(" ");
    const words = wordCount(text);
    setLightNote(words < current.minWords ? "This section is still short. You can still mark it done." : null);
    if (!checked) {
      const logic = logicCheckFromNotes({
        notes: text || current.notes.join(" "),
        thesis,
        assignmentText: "",
        rubricRef: "lesson_concept",
        mode: "lesson",
      });
      setLogicTier(logic.tier);
      setChecked(true);
      setStep("tighten");
      return;
    }
    const last = index >= plan.length - 1;
    const sectionText = focusSection ? draft : (saved[current.key] ?? []).join("\n");
    if (coachingPasteBlocked(sectionText)) {
      setCoachingPasteError(COACHING_PASTE_SAVE_ERROR);
      return;
    }
    if (persist) {
      const savedResult = await persistFieldResult(paperId, {
        fieldKey: `draft:${current.key}`,
        text: sectionText,
        submitted: true,
        resume: {
          stage: paperStage,
          sectionKey: current.key,
          screen: focusSection ? (showReady ? "ready" : "drafting") : last ? "ready" : "drafting",
        },
      });
      if (!savedResult.ok) {
        if (isCoachingPastePersistError(savedResult.error)) {
          setCoachingPasteError(COACHING_PASTE_SAVE_ERROR);
          return;
        }
        setError("Couldn't save this section. It is still here.");
        return;
      }
    }
    if (last) {
      router.push(exitHref);
      return;
    }
    setScreen(nextDraftScreen("zoomed_in", "section_saved"));
    requestHiddenDraftMilestone(paperId, {
      trigger: "draft_section_done",
      draftingComplete: last,
      stage: 5,
      promptType,
      storyAngle,
      thesis,
      lessonConcept,
      sections: sections.map((section) => ({
        key: section.key,
        title: section.title,
        kind: section.kind,
        ideas: section.ideas,
      })),
    });
  }

  function openNext() {
    const next = Math.min(plan.length - 1, index + 1);
    setIndex(next);
    setStep("opener");
    setChoice(null);
    setShowShape(false);
    setChecked(false);
    setScreen(nextDraftScreen(screen, "ready_next"));
  }

  const shapeLine =
    current.kind === "conclusion"
      ? PARAGRAPH_SHAPES.conclusion.line
      : current.kind === "intro"
        ? SHOT_SUMMARY.intro
        : current.kind === "counter"
          ? PARAGRAPH_SHAPES.counter.line
          : PARAGRAPH_SHAPES.body.line;
  const relation: ConnectorRelation = current.kind === "conclusion" ? "looking_back" : "sequence";
  const activeSectionKey = focusSection ?? plan[index]?.key ?? "";
  const progressIndex =
    focusSection != null
      ? plan.findIndex((row) => row.key === focusSection || row.sectionKey === focusSection)
      : index;
  const introLockedTabVisible =
    Boolean(focusSection) &&
    plan.some(
      (row) =>
        row.kind === "intro" && !sectionTabAllowed(row.key, row.kind),
    );
  const mainChatV3 =
    Boolean(focusSection) &&
    !closingOffer &&
    (step === "read" || step === "draft" || step === "tighten");
  const priorPauLines = orientation.length > 1 ? orientation.slice(0, -1) : [];
  const currentPauPrompt = (orientation.length ? orientation[orientation.length - 1] : null) ?? shapeLine;
  const assignmentTitle = assignmentCard?.title ?? current.title;
  const assignmentSubtitle = assignmentCard?.subtitle ?? "Assignment";

  return (
    <div className={reduceMotion ? "" : "transition-opacity"}>
      {mainChatV3 ? null : (
      <div className="mb-2 flex gap-2 text-xs font-medium text-rw-ink/80">
        {skeleton.map((block) => (
          <span key={block.key} className="min-w-0 flex-1 truncate">
            {block.label}
          </span>
        ))}
      </div>
      )}
      <nav aria-label="Paper progress" className={`mb-4 ${mainChatV3 ? "sr-only" : ""}`}>
        {draftProgressLabel(progressIndex >= 0 ? progressIndex : index, plan.length, focusSection ? false : showReady) ? (
          <p className="sr-only">
            {draftProgressLabel(progressIndex >= 0 ? progressIndex : index, plan.length, focusSection ? false : showReady)}
          </p>
        ) : null}
        {focusSection ? (
          <div className="flex h-2 w-full gap-1">
            {skeleton.map((block) => {
              const meta = plan.find((row) => row.key === block.key);
              const allowed = sectionTabAllowed(block.key, meta?.kind ?? "body");
              const className = `h-2 flex-1 rounded-full ${
                block.key === activeSectionKey
                  ? "bg-rw-teal"
                  : block.status === "drafted"
                    ? "bg-rw-teal/60"
                    : "bg-rw-ink/20"
              }`;
              if (!allowed) {
                const lockedHint =
                  meta?.kind === "intro" ? INTRO_LOCKED_TAB_HINT : `${block.label} is locked for now.`;
                return (
                  <span
                    key={block.key}
                    aria-label={`${block.label} (locked). ${lockedHint}`}
                    title={lockedHint}
                    className={`${className} opacity-40`}
                    data-draft-section-tab-locked={block.key}
                  />
                );
              }
              return (
                <Link
                  key={block.key}
                  href={`/app/papers/${paperId}/draft?section=${encodeURIComponent(block.key)}`}
                  aria-label={block.label}
                  aria-current={block.key === activeSectionKey ? "step" : undefined}
                  className={className}
                  data-draft-section-tab={block.key}
                />
              );
            })}
          </div>
        ) : null}
        {introLockedTabVisible ? (
          <p className="mt-1 text-xs text-rw-ink/75" data-draft-intro-locked-hint>
            {INTRO_LOCKED_TAB_HINT}
          </p>
        ) : null}
        {focusSection ? null : (
          <button
            type="button"
            className="flex h-2 w-full gap-1 opacity-40"
            onClick={() => setScreen(nextDraftScreen("zoomed_in", "ghost_tap"))}
          >
            {skeleton.map((block) => (
              <span
                key={block.key}
                aria-label={block.label}
                className={`h-2 flex-1 rounded-full ${block.status === "drafted" ? "bg-rw-teal" : "bg-rw-ink/20"}`}
              />
            ))}
          </button>
        )}
      </nav>

      {screen === "zoomed_in" || screen === "jump_edit" ? (
        <section className="mx-auto max-w-xl space-y-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-rw-teal" data-edit-status>
            {statusEyebrow}
          </p>
          {lockedTabNote ? (
            <p className="text-sm text-rw-ink/80" data-draft-locked-tab>
              {lockedTabNote}
            </p>
          ) : null}
          <h1 className="font-display text-3xl text-rw-ink">{current.title}</h1>
          {jumpBack != null ? (
            <Button type="button" variant="outline" onClick={() => { setIndex(jumpBack); setJumpBack(null); setScreen("zoomed_in"); }}>
              Back to where you were
            </Button>
          ) : null}
          {step === "opener" ? (
            <div className="space-y-3">
              <p className="font-medium text-rw-ink">{OPENER}</p>
              <div className="flex flex-wrap gap-2">
                <Button type="button" onClick={() => { setChoice("shot"); setShowShape(false); setStep("read"); }}>
                  I&apos;ll give it a shot
                </Button>
                <Button type="button" variant="outline" onClick={() => { setChoice("breakdown"); setShowShape(true); setStep("read"); }}>
                  Break it down for me
                </Button>
              </div>
            </div>
          ) : null}
          {step !== "opener" && (choice === "shot" || showShape) ? (
            <p className="text-sm text-rw-ink/70">{shapeLine}</p>
          ) : null}
          {step !== "opener" && !showShape && !lockedSeed ? (
            <Button type="button" variant="outline" onClick={() => { setChoice("breakdown"); setShowShape(true); }}>
              Break it down for me
            </Button>
          ) : null}
          {showShape && current.kind === "intro" ? (
            <div className="rounded-xl bg-white p-4 text-sm">
              <p className="font-medium">Ways to open your paper</p>
              <ul className="mt-2 space-y-2">
                {INTRO_FORMATS[variant as IntroVariant].map((format) => (
                  <li key={format.id}>
                    <span className="font-medium">{format.label}.</span> {format.lines}
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-rw-ink/70">{INTRO_FOOTER}</p>
            </div>
          ) : null}
          {showShape && (current.kind === "body" || current.kind === "counter") ? (
            <div className="rounded-xl bg-white p-4 text-sm">
              <p className="font-medium">
                {current.kind === "counter" ? PARAGRAPH_SHAPES.counter.title : PARAGRAPH_SHAPES.body.title}
              </p>
              <p className="mt-2">{current.kind === "counter" ? PARAGRAPH_SHAPES.counter.line : PARAGRAPH_SHAPES.body.line}</p>
            </div>
          ) : null}
          {showShape && current.kind === "conclusion" ? (
            <div className="rounded-xl bg-white p-4 text-sm">
              <p className="font-medium">{PARAGRAPH_SHAPES.conclusion.title}</p>
              <p className="mt-2">{PARAGRAPH_SHAPES.conclusion.card}</p>
              <p className="mt-3">{CONCLUSION_PROMPTS[promptCursor % CONCLUSION_PROMPTS.length]}</p>
              <Button type="button" className="mt-3" variant="outline" onClick={() => setPromptCursor((n) => n + 1)}>
                Another question
              </Button>
            </div>
          ) : null}
          {focusSection && committedSectionText ? (
            <p className="text-sm text-rw-ink/80" data-draft-committed>
              {committedSectionText}
            </p>
          ) : null}
          {closingOffer && focusSection ? (
            <div className="space-y-3 rounded-xl bg-white p-4 text-sm" data-draft-closing-offer>
              <p>{CLOSING_OFFER_MESSAGE}</p>
              <div className="flex flex-wrap gap-2">
                <Button type="button" data-check-flow onClick={() => void goToFlowChecks(focusSection)}>
                  {CLOSING_PRIMARY_LABEL}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  data-add-something
                  onClick={() => {
                    const next = addSomethingChoice();
                    setSuppressPrompts(next.suppressPrompts);
                    setClosingOffer(false);
                  }}
                >
                  {CLOSING_SECONDARY_LABEL}
                </Button>
              </div>
            </div>
          ) : null}
          {mainChatV3 ? (
            <DraftingMainChat
              paperId={paperId}
              sectionTitle={current.title}
              progressIndex={progressIndex >= 0 ? progressIndex : index}
              progressTotal={plan.length}
              assignmentTitle={assignmentTitle}
              assignmentSubtitle={assignmentSubtitle}
              priorPauLines={suppressPrompts ? [] : priorPauLines}
              currentPrompt={suppressPrompts ? "" : currentPauPrompt}
              savedSentences={savedSectionSentences}
              voiceArchive={voiceArchive}
              rtMode={rtMode}
              voiceCall={rt}
              onVoiceCallEnd={archiveVoiceCall}
              onVoiceCallType={archiveVoiceCall}
              voiceCallSubtitle={`${current.title} · ${(progressIndex >= 0 ? progressIndex : index) + 1} of ${plan.length}`}
              draft={draft}
              onDraftChange={(value) => {
                boxTouched.current = true;
                setCoachingPasteError(null);
                setCitationArticleResults([]);
                setCitationArticleMessage(null);
                setDraft(value);
              }}
              onSend={() => void saveSentence()}
              showFlowCheck={showSectionFlowCheckButton(savedSectionSentences.length)}
              onShowExample={() => setExample(labeledExample(current.kind))}
              onFlowCheck={() => void goToFlowChecks(focusSection!)}
              showPauGrade={pauGradeEligible}
              initialPauGrade={initialPauGrade}
              draftRevision={draftRevision}
              pauGradeImproveBridge={pauGradeImproveBridge}
              composerBelow={
                <>
                  {coachingPasteError ? (
                    <p className="text-sm text-red-700" data-draft-coaching-paste-block>
                      {coachingPasteError}
                    </p>
                  ) : null}
                  <SaveStatus status={draftStatus} />
                </>
              }
            />
          ) : null}
          {focusSection && orientation.length && !suppressPrompts && !closingOffer && !mainChatV3 ? (
            <div className="space-y-2 rounded-xl bg-white p-4 text-sm text-rw-ink/90" data-draft-orientation>
              {orientation.map((line) => (
                <p key={line.slice(0, 48)}>{line}</p>
              ))}
            </div>
          ) : null}
          {step !== "opener" && !mainChatV3 ? (
            <div className="text-sm text-rw-ink/80" data-draft-idea>
              {(() => {
                const ideas = current.notes.filter(Boolean);
                const at = Math.min(ideaCursor, Math.max(0, ideas.length - 1));
                const idea = ideas[at] ?? "";
                const meta = sections.find((item) => item.key === current.sectionKey || item.key === current.key);
                const choice = [meta?.chosenLead, meta?.teachAspect]
                  .filter(
                    (part): part is string =>
                      typeof part === "string" && part.trim().length > 0 && !/^something else$/i.test(part.trim()),
                  )
                  .join(" · ");
                const showChoice =
                  Boolean(choice) &&
                  focusSection != null &&
                  (current.sectionKey === focusSection || current.key === focusSection) &&
                  meta?.key === focusSection;
                return (
                  <>
                    {showChoice ? <p data-draft-choice>You chose {choice}.</p> : null}
                    {idea && !lockedSeed ? <p>Idea {ORDINALS[at] ?? String(at + 1)}: {idea}</p> : null}
                    <p data-draft-job>{shapeLine}</p>
                    {ideas.length > 1 && at < ideas.length - 1 ? (
                      <button type="button" className="mt-2 text-rw-teal" onClick={() => setIdeaCursor(at + 1)}>
                        Next idea
                      </button>
                    ) : null}
                  </>
                );
              })()}
              {storyAngle ? <p className="mt-2">Your story: {storyAngle}</p> : null}
              {!lockedSeed ? (() => {
                const own = current.notes.filter(Boolean).at(-1) ?? "";
                const point = current.kind === "intro" || current.sectionKey === "intro" ? thesis : own;
                return point ? <p>Your main point: {point}</p> : null;
              })() : null}
              {flags.map((flag) => (
                <p key={flag.ideaId} className="mt-2">{flag.text}</p>
              ))}
              {current.kind === "intro" ? <p className="mt-3 font-medium">{FIRST_SUMMARY[variant]}</p> : null}
            </div>
          ) : null}
          {(step === "read" || step === "draft" || step === "tighten") && !mainChatV3 ? (
            <div className="space-y-3">
              <div className="space-y-2">
                {focusSection ? null : sentences.map((sentence, sentenceIndex) => (
                  <p key={`${sentence}-${sentenceIndex}`} className="rounded-md bg-white px-3 py-2 text-sm">
                    {sentence}
                  </p>
                ))}
              </div>
              <Textarea
                value={draft}
                onChange={(event) => {
                  boxTouched.current = true;
                  setCoachingPasteError(null);
                  setCitationArticleResults([]);
                  setCitationArticleMessage(null);
                  setDraft(event.target.value);
                }}
                placeholder="Start here. It doesn't need to be perfect."
                className="caret-ds-ink rounded-none border-x-0 border-t-0 border-b-2 border-b-ds-amber bg-transparent shadow-none focus-visible:ring-ds-accent"
              />
              {coachingPasteError ? (
                <p className="text-sm text-red-700" data-draft-coaching-paste-block>
                  {coachingPasteError}
                </p>
              ) : null}
              <SaveStatus status={draftStatus} />
              {flowRecheckVisible && focusSection && !closingOffer ? (
                <Button
                  type="button"
                  variant="outline"
                  data-check-flow-recheck
                  onClick={() => void goToFlowChecks(focusSection)}
                >
                  {CLOSING_PRIMARY_LABEL}
                </Button>
              ) : null}
              {flowChecksLinkVisible && focusSection ? (
                <button
                  type="button"
                  className="text-sm text-rw-teal underline"
                  data-flow-checks-link
                  onClick={() => void goToFlowChecks(focusSection)}
                >
                  {CLOSING_PRIMARY_LABEL}
                </button>
              ) : null}
              <p className="text-xs text-rw-ink/75">
                {wordCount((focusSection ? sectionProse(focusSection) : [...sentences, draft].join(" ")))} words
              </p>
              {sentences.length > 0 ? (
                <div>
                  <p className="text-xs text-rw-ink/75">Words that can help connect this:</p>
                  <div className="mt-1 flex flex-wrap gap-2">
                    {connectorChips(relation).map((chip) => (
                      <span key={chip} className="rounded-full border border-rw-ink/15 px-2 py-1 text-xs">
                        {chip}
                      </span>
                    ))}
                  </div>
                </div>
              ) : null}
              {example ? (
                <aside className="rounded-md border border-rw-ink/15 bg-white px-3 py-2" data-labeled-example>
                  <p className="text-xs font-semibold uppercase tracking-wide text-rw-teal">{example.label}</p>
                  <p className="mt-1">{example.example}</p>
                </aside>
              ) : null}
              {lightNote ? <p className="text-sm text-rw-ink/70" data-draft-light>{lightNote}</p> : null}
              {citationNudge ? (() => {
                const { lead, helpLabel } = splitCitationCoachHelpOffer(citationNudge);
                return (
                  <p className="text-sm text-rw-ink/80" data-draft-citation-coach>
                    {lead}
                    {helpLabel ? (
                      <>
                        {" "}
                        <button
                          type="button"
                          className="font-medium text-rw-teal underline underline-offset-2"
                          data-draft-citation-help
                          disabled={citationArticleLoading}
                          onClick={() => void openDraftCitationHelp()}
                        >
                          {helpLabel}
                        </button>
                      </>
                    ) : null}
                  </p>
                );
              })() : null}
              {citationArticleMessage || citationArticleResults.length ? (
                <div className="rounded-md border border-rw-ink/15 bg-white px-3 py-2 text-sm" data-draft-citation-articles>
                  {citationArticleMessage ? <p className="text-rw-ink/80">{citationArticleMessage}</p> : null}
                  {citationArticleResults.length ? (
                    <ul className="mt-2 space-y-2">
                      {citationArticleResults.map((row) => (
                        <li key={row.url}>
                          <a href={row.url} target="_blank" rel="noreferrer" className="font-medium text-rw-teal underline">
                            {row.title}
                          </a>
                          {row.why.trim() ? <p className="mt-1 text-rw-ink/70">{row.why}</p> : null}
                          <p className="mt-1 text-rw-ink/60">
                            Cite hint: <span className="text-rw-ink/80">{row.citeHint}</span>
                          </p>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ) : null}
              {logicTier && logicTier !== "pass" && !logicContinued ? (
                <div data-draft-logic>
                  <p className="text-sm font-semibold">{logicTier === "strong" ? LOGIC_STRONG_HEADLINE : LOGIC_MODERATE_TITLE}</p>
                  <Button type="button" variant="outline" data-continue-anyway onClick={() => { setLogicContinued(true); setChecked(true); setStep("tighten"); }}>
                    {LOGIC_CONTINUE}
                  </Button>
                </div>
              ) : null}
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  data-add-sentence
                  onClick={() => void saveSentence()}
                  disabled={!draft.trim()}
                  aria-busy={sentenceCommitPending > 0 || undefined}
                >
                  Add sentence
                </Button>
                <Button type="button" variant="outline" onClick={() => setExample(labeledExample(current.kind))}>
                  Show an example
                </Button>
                <Button type="button" variant="outline" data-see-skeleton onClick={() => setScreen("review_all")}>
                  See the whole paper
                </Button>
                {!focusSection ? (
                  <Button type="button" variant="outline" onClick={() => void finishParagraph()}>
                    {current.kind === "intro" ? "Check my intro" : "This paragraph is done"}
                  </Button>
                ) : null}
              </div>
              {checked ? <p className="text-sm text-rw-teal">{current.kind === "intro" ? ROUGH_INTRO_COPY : "Saved as your words. Tighten only if you want to."}</p> : null}
              {decline ? <p className="text-sm">{WRITE_FOR_ME_DECLINE}</p> : null}
              {error ? <p className="text-sm text-red-700">{error}</p> : null}
            </div>
          ) : null}
        </section>
      ) : null}

      {screen === "milestone" ? (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-rw-ink/40 p-4" role="dialog" aria-modal="true" aria-label={`${current.title} is done`}>
          <div aria-hidden="true" className="pointer-events-none absolute inset-8 space-y-3 text-sm text-white/25">
            {skeleton.map((block) => (
              <p key={block.key}>{block.label}</p>
            ))}
          </div>
          <div className="relative max-w-md rounded-xl bg-white p-5">
            <h2 ref={milestoneHeading} tabIndex={-1} className="font-display text-2xl outline-none">
              {current.title} is done.
            </h2>
            <p className="sr-only">{current.title} is done. Here is your paper so far.</p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button type="button" onClick={openNext} disabled={!readyNextLabel}>
                {readyNextLabel ?? "Continue"}
              </Button>
              <Button type="button" variant="outline" onClick={() => setScreen("review_all")}>
                Do you want to review?
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {screen === "review_all" ? (
        <section className="space-y-3">
          <h2 className="font-display text-2xl">Review all</h2>
          {plan.map((row) => {
            const prose = focusSection
              ? sectionProse(row.key)
              : (saved[row.key] ?? []).join(" ");
            const drafted = Boolean(prose.trim());
            return (
              <article key={row.key} className="rounded-xl bg-white p-4 text-sm">
                <h3 className="font-medium">{row.title}</h3>
                {drafted ? (
                  focusSection ? (
                    <a
                      href={`/app/papers/${paperId}/draft?section=${encodeURIComponent(row.key)}`}
                      className="mt-2 block whitespace-pre-wrap text-left text-rw-teal"
                      data-review-section={row.key}
                    >
                      {prose}
                    </a>
                  ) : (
                    <button
                      type="button"
                      className="mt-2 whitespace-pre-wrap text-left text-rw-teal"
                      onClick={() => {
                        setJumpBack(index);
                        setIndex(plan.findIndex((item) => item.key === row.key));
                        setScreen("jump_edit");
                        setStep("draft");
                      }}
                    >
                      {prose}
                    </button>
                  )
                ) : (
                  <p className="mt-2 text-rw-ink/75">Not drafted yet</p>
                )}
              </article>
            );
          })}
          {readyNextLabel && !focusSection ? (
            <Button type="button" onClick={openNext}>
              {readyNextLabel}
            </Button>
          ) : null}
        </section>
      ) : null}

      {screen === "payoff" ? (
        <section className="space-y-3">
          <h2 className="font-display text-3xl">Look at everything you wrote.</h2>
          <p className="text-sm text-rw-ink/70">This is your whole paper, in your own words.</p>
          {plan.map((row) => (
            <article key={row.key} className="rounded-xl bg-white p-4 text-sm">
              <h3 className="font-medium">{row.title}</h3>
              <p className="mt-2 whitespace-pre-wrap">
                {focusSection ? sectionProse(row.key) : (saved[row.key] ?? []).join(" ")}
              </p>
            </article>
          ))}
          <p className="text-sm">{plan.length} paragraphs · {wordCount(Object.values(saved).flat().join(" "))} words you wrote</p>
          <Button type="button" onClick={() => router.push(exitHref)} data-draft-exit>Back to your papers</Button>
        </section>
      ) : null}
    </div>
  );
}
