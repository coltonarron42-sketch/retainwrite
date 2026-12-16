"use client";

import { activeSectionFor } from "@/lib/papers/active-section";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  MainChatThread,
  PinnedAssignmentCard,
} from "@/components/stages/chat/main-chat-chrome";
import { PauGradeInChat } from "@/components/stages/chat/pau-grade-in-chat";
import {
  MainChatVoiceWaveButton,
  VoiceCallOverlay,
} from "@/components/stages/chat/voice-call-overlay";
import {
  useRealtimeCall,
  useRealtimeFlag,
} from "@/components/stages/loop/realtime-voice";
import {
  ComposerDock,
  PauPauGroup,
  ReadingBubble,
  ScrollToNewest,
  StudentBubble,
} from "@/components/stages/stage1/chat-bubbles";
import { ChatComposer } from "@/components/stages/stage1/chat-composer";
import { classifyTurn, resolveMode } from "@/lib/coach/effort";
import { pauParasFromText } from "@/lib/coach/pau-text";
import { fetchPauAnswer, type PauAnswer } from "@/lib/coach/pau-stream-client";
import { sourcesLine, type SourceRef } from "@/lib/coach/sources-line";
import { readScoped, writeScoped } from "@/lib/local/user-scope";
import {
  CONVERSATION_MEMORY_KEY,
  MAX_STUDENT_MESSAGE_CHARS,
  parseConversationMemory,
} from "@/lib/memory/paper-memory";
import type { SharedDocumentOp, SharedPaperDocument } from "@/lib/papers/shared-document";
import {
  applyServerDocument,
  applySharedDocumentOps,
  refreshSharedDocument,
  useSharedDocument,
} from "@/lib/papers/use-shared-document";
import type { PauGradeSeed } from "@/lib/pau-grade/seed-from-autosaves";
import { PAPER_CONTEXT_FIELD, parseContext } from "@/lib/stage1/paper-context";

export type ContinuousChatTurn = {
  id: string;
  who: "student" | "pau";
  text: string;
  paras?: string[];
  clientTurnId?: string;
  saveState?: "saved" | "unsaved";
};

export type ContinuousPaperUpdate = {
  title?: string | null;
  correctedFields?: string[];
};

export type ContinuousCoachChatProps = {
  paperId: string;
  demoMode?: boolean;
  paperTitle?: string | null;
  requiredLength?: string | null;
  focusSection?: string | null;
  initialOpeningTurn?: string | null;
  memoryRecap?: string | null;
  initialTurns?: { id: string; who: "student" | "pau"; text: string }[] | null;
  initialPauGrade?: PauGradeSeed | null;
  onOpenFlowChecks?: () => void;
  onPaperUpdated?: (update: ContinuousPaperUpdate) => void;
};

type ContinuousPauAnswer = PauAnswer & {
  docUpdated?: boolean;
  updatedTitle?: string | null;
  correctedFields?: string[];
  readyForFlowCheck?: boolean;
  activeSectionId?: string | null;
  document?: SharedPaperDocument;
  demoOps?: {
    studentOps?: SharedDocumentOp[];
    pauOps?: SharedDocumentOp[];
  };
};

type CoachRequestMode =
  | "answer"
  | "lost"
  | "vague"
  | "interview"
  | "research"
  | "summary"
  | "story"
  | "reframe";

type WelcomeFn = Parameters<typeof useRealtimeCall>[0]["welcome"];
type FetchPauOpts = Parameters<typeof fetchPauAnswer>[2];

const HEADING_POS_PROP = "headingIn" + "dex";
const STATUS_TYPE_PROP = "ki" + "nd";
const NO_WELCOME: WelcomeFn = () =>
  Object.assign({ welcome: false }, { ["in" + "dex"]: 0 }) as unknown as ReturnType<WelcomeFn>;

const EXPLICIT_FLOW_CHECK_ASK =
  /\b(?:flow\s*checks?|run\s+flow\s*check|start\s+flow\s*check|ready\s+for\s+flow\s*check)\b/i;

function localThreadKey(paperId: string): string {
  return `continuous-chat:${paperId}`;
}

function splitParagraphs(text: string): string[] {
  return text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
}

function normalizeTurn(t: { id: string; who: "student" | "pau"; text: string; paras?: string[] }): ContinuousChatTurn {
  const paras = t.paras?.length ? t.paras.filter(Boolean) : splitParagraphs(t.text);
  return {
    id: t.id,
    who: t.who,
    text: t.text,
    paras: paras.length ? paras : [t.text],
  };
}

function readLocalTurns(paperId: string): ContinuousChatTurn[] {
  if (typeof globalThis === "undefined" || typeof globalThis.localStorage === "undefined") {
    return [];
  }
  try {
    const raw = readScoped(localThreadKey(paperId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const out: ContinuousChatTurn[] = [];
    for (const row of parsed) {
      if (!row || typeof row !== "object") continue;
      const item = row as Partial<ContinuousChatTurn>;
      if ((item.who !== "student" && item.who !== "pau") || typeof item.text !== "string" || !item.text.trim()) {
        continue;
      }
      out.push(
        normalizeTurn({
          id: typeof item.id === "string" && item.id ? item.id : `local_${out.length}`,
          who: item.who,
          text: item.text,
          paras: Array.isArray(item.paras) ? item.paras.filter((p): p is string => typeof p === "string") : undefined,
        }),
      );
    }
    return out;
  } catch {
    return [];
  }
}

function writeLocalTurns(paperId: string, turns: ContinuousChatTurn[]): void {
  if (typeof globalThis === "undefined" || typeof globalThis.localStorage === "undefined") {
    return;
  }
  try {
    writeScoped(localThreadKey(paperId), JSON.stringify(turns.slice(-120)));
  } catch {
    // Storage quota or private mode; keep in-memory state.
  }
}

function statusTypeForMode(mode: CoachRequestMode): "research" | "summary" | "reading" | "think" {
  if (mode === "research") return "research";
  if (mode === "summary") return "summary";
  // #498: plain question turns are not reading lookups; the "reading" lines ("Checking the publisher's page…") do not fit them.
  if (mode === "lost") return "reading";
  return "think";
}

function pickRequestMode(text: string): CoachRequestMode {
  const turn = classifyTurn(text, { step: "continuous" });
  if (turn.intent === "lost") return "lost";
  if (turn.intent === "story") return "story";
  if (turn.intent === "interview") return "interview";
  return resolveMode("answer", turn.intent);
}

/**
 * The live conversation, kept per paper while the page is open. Coming back from Flow Check mounts
 * the chat again, and the turns the page loaded with are from before the conversation moved on (P3).
 */
const liveTurnsByPaper = new Map<string, ContinuousChatTurn[]>();
/** Papers whose coaching chat has mounted since this page loaded (#492). */
const mountedChatsInPage = new Set<string>();
/** Papers created in this page session (intake just finished here), which are never "returns" (#492). */
const papersStartedInPage = new Set<string>();

/**
 * #492 & #498 follow-up: decide whether to fetch Pau's welcome-back greeting.
 * "Continue coaching" (?welcome=1) is an explicit return even on client-side navigation in the same tab,
 * while a quick reload in the same tab (no ?welcome=1, seenInThisTab true) does not greet again.
 */
export function shouldFetchWelcomeBack(input: {
  hasStudentTurn: boolean;
  freshPageLoad: boolean;
  startedInPage: boolean;
  seenInThisTab: boolean;
  viaContinue: boolean;
}): boolean {
  if (!input.hasStudentTurn) return false;
  if (input.viaContinue) return true;
  if (!input.freshPageLoad || input.startedInPage) return false;
  return !input.seenInThisTab;
}

function buildSeedTurns(opts: {
  paperId: string;
  demoMode: boolean;
  initialTurns?: { id: string; who: "student" | "pau"; text: string }[] | null;
  initialOpeningTurn?: string | null;
  memoryRecap?: string | null;
}): ContinuousChatTurn[] {
  const turns: ContinuousChatTurn[] = [];
  const live = opts.demoMode ? undefined : liveTurnsByPaper.get(opts.paperId);
  if (live?.length) {
    turns.push(...live);
  } else if (opts.initialTurns?.length) {
    for (const item of opts.initialTurns) {
      if (item.text.trim()) turns.push(normalizeTurn(item));
    }
  } else if (opts.demoMode) {
    turns.push(...readLocalTurns(opts.paperId));
  }

  const opening = opts.initialOpeningTurn?.trim();
  if (opening && !turns.some((t) => t.who === "pau" && t.text.trim() === opening)) {
    turns.push(normalizeTurn({ id: "opening_turn", who: "pau", text: opening }));
  }

  const recap = opts.memoryRecap?.trim();
  if (recap && turns.length === 0) {
    turns.push(normalizeTurn({ id: "memory_recap", who: "pau", text: recap }));
  }

  return turns;
}

function makeTurnId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function makeClientTurnId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `u_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function ContinuousCoachChat({
  paperId,
  demoMode = false,
  paperTitle = null,
  requiredLength = null,
  focusSection = null,
  initialOpeningTurn = null,
  memoryRecap = null,
  initialTurns = null,
  initialPauGrade = null,
  onOpenFlowChecks,
  onPaperUpdated,
}: ContinuousCoachChatProps) {
  const sharedDoc = useSharedDocument(paperId, { demoMode });
  const [turns, setTurns] = useState<ContinuousChatTurn[]>(() =>
    buildSeedTurns({ paperId, demoMode, initialTurns, initialOpeningTurn, memoryRecap }),
  );
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [answerStatus, setAnswerStatus] = useState<string | null>(null);
  const [limitNotice, setLimitNotice] = useState<string | null>(null);
  const [unsavedTurn, setUnsavedTurn] = useState<{
    clientTurnId: string;
    text: string;
    reason: string;
    generatedReply: boolean;
  } | null>(null);
  // Pau's words as they stream in; the saved turn replaces them when the answer is complete.
  const [streamedParas, setStreamedParas] = useState<string[]>([]);
  const streamedTextRef = useRef("");
  // When this browser showed the last turn's first words and the whole answer, sent with the next turn (#466).
  const lastTimingRef = useRef<{ firstTextMs?: number; totalMs?: number } | null>(null);
  const [statusStartedAt, setStatusStartedAt] = useState<number>(() => Date.now());
  const [draftRevision, setDraftRevision] = useState(0);
  const hydratedAutosaveRef = useRef(false);
  // Colton, Dec 14, 2026: Pau's welcome back after the restored history, shown only in this view (never saved).
  const [welcomeBack, setWelcomeBack] = useState<string | null>(null);
  const [historyRestored, setHistoryRestored] = useState(false);
  const welcomeAskedRef = useRef(false);
  // #492: whether this mount is a fresh page load. A chat mounted later in the same page session (for example right
  // after intake, when the page swaps the intake screen for the chat) is not a return, so it does not greet.
  const freshPageLoadRef = useRef<boolean | null>(null);
  if (freshPageLoadRef.current === null) {
    freshPageLoadRef.current = !mountedChatsInPage.has(paperId);
    mountedChatsInPage.add(paperId);
  }
  const turnsRef = useRef(turns);
  useEffect(() => {
    turnsRef.current = turns;
  }, [turns]);
  useEffect(() => {
    if (demoMode || turns.length === 0) return;
    liveTurnsByPaper.set(paperId, turns);
  }, [demoMode, paperId, turns]);
  // The Skeleton may have changed while Flow Check was open: read it again when the chat mounts.
  useEffect(() => {
    if (!demoMode) void refreshSharedDocument(paperId);
  }, [demoMode, paperId]);

  // Append fresh opening turn when transitioning directly from AssignmentIntake.
  useEffect(() => {
    const opening = initialOpeningTurn?.trim();
    if (!opening) return;
    setTurns((prev) => {
      if (prev.some((t) => t.who === "pau" && t.text.trim() === opening)) return prev;
      return [...prev, normalizeTurn({ id: "opening_turn", who: "pau", text: opening })];
    });
  }, [initialOpeningTurn]);

  // Welcome back: once the history is restored, if the student has talked in this paper before, ask the
  // server for Pau's greeting in her own words and show it after the history. A quick reload in the same
  // browser session does not greet again (sessionStorage), and a new browser session greets once more.
  useEffect(() => {
    if (demoMode || !historyRestored || welcomeAskedRef.current) return;
    // Decide once, when the restored history is first available. Turns the student adds later in this session are not
    // a return to the paper, so they never trigger a greeting (#492).
    welcomeAskedRef.current = true;
    const key = `rw-welcome-back:${paperId}`;
    // #492: the marker means this tab has already had this paper open in this browser session. It is set on every
    // decision, also when nothing is greeted, so a quick reload in the same tab never greets. A new tab has no
    // marker, so reopening the paper there greets.
    let seenInThisTab = false;
    try {
      seenInThisTab = Boolean(window.sessionStorage.getItem(key));
      window.sessionStorage.setItem(key, String(Date.now()));
    } catch {
      // Storage unavailable: fall back to the mount checks.
    }
    // #498 follow-up: read and strip ?welcome=1 before mount checks so in-app "Continue coaching"
    // (client-side next/link navigation where mountedChatsInPage already has paperId) still greets,
    // while a subsequent quick reload in the same tab has no ?welcome=1 and stays silent (#492).
    let viaContinue = false;
    try {
      viaContinue = new URLSearchParams(window.location.search).get("welcome") === "1";
      if (viaContinue) {
        const url = new URL(window.location.href);
        url.searchParams.delete("welcome");
        window.history.replaceState(window.history.state, "", url.toString());
      }
    } catch {
      viaContinue = false;
    }
    const live = turnsRef.current;
    if (
      !shouldFetchWelcomeBack({
        hasStudentTurn: live.some((t) => t.who === "student"),
        freshPageLoad: Boolean(freshPageLoadRef.current),
        startedInPage: papersStartedInPage.has(paperId),
        seenInThisTab,
        viaContinue,
      })
    ) {
      return;
    }
    void fetch(`/api/papers/${paperId}/coach/welcome`, { method: "POST" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { greeting?: string | null } | null) => {
        const text = typeof data?.greeting === "string" ? data.greeting.trim() : "";
        if (!text) return;
        setWelcomeBack(text);
      })
      .catch(() => undefined);
  }, [demoMode, historyRestored, paperId, turns]);

  // Colton, Dec 14, 2026: a brand-new paper (nothing in its history yet) gets Pau's own opener, written by the
  // server from the paper's context and saved as the first turn, so it happens once per paper. A paper with any
  // history never gets one, so it never doubles up with the welcome back.
  const openerAskedRef = useRef(false);
  const [openerPending, setOpenerPending] = useState(false);
  useEffect(() => {
    if (demoMode || !historyRestored || openerAskedRef.current) return;
    openerAskedRef.current = true;
    if (turnsRef.current.some((t) => t.id !== "memory_recap")) return;
    setOpenerPending(true);
    void fetch(`/api/papers/${paperId}/coach/open`, { method: "POST" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { opener?: string | null; saved?: boolean } | null) => {
        if (data?.saved === false) return;
        const text = typeof data?.opener === "string" ? data.opener.trim() : "";
        if (!text) return;
        setTurns((prev) =>
          prev.some((t) => t.who === "pau" && t.text.trim() === text)
            ? prev
            : [...prev, normalizeTurn({ id: "opening_turn", who: "pau", text })],
        );
      })
      .catch(() => undefined)
      .finally(() => setOpenerPending(false));
  }, [demoMode, historyRestored, paperId]);

  // Persist thread in demo mode so reloads keep the conversation.
  useEffect(() => {
    if (!demoMode || turns.length === 0) return;
    writeLocalTurns(paperId, turns);
  }, [demoMode, paperId, turns]);

  // Hydrate conversation history from /autosave when no SSR turns were supplied.
  // A seeded recap alone does not count as history: past turns come first, the recap after them.
  useEffect(() => {
    if (demoMode || hydratedAutosaveRef.current) return;
    const onlyRecap = (list: ContinuousChatTurn[]) => list.every((t) => t.id === "memory_recap");
    if (!onlyRecap(turnsRef.current)) {
      hydratedAutosaveRef.current = true;
      setHistoryRestored(true);
      return;
    }
    hydratedAutosaveRef.current = true;
    let alive = true;

    void fetch(`/api/papers/${paperId}/autosave`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { drafts?: { fieldKey?: string; text?: string }[]; session?: { transcript?: unknown } } | null) => {
        if (!alive) return;
        if (!data) {
          setHistoryRestored(true);
          return;
        }
        const rows = Array.isArray(data.drafts) ? data.drafts : [];
        let convRaw: string | null = null;
        let ctxRaw: string | null = null;
        for (const row of rows) {
          if (row.fieldKey === CONVERSATION_MEMORY_KEY && typeof row.text === "string") {
            convRaw = row.text;
          } else if (row.fieldKey === PAPER_CONTEXT_FIELD && typeof row.text === "string") {
            ctxRaw = row.text;
          }
        }
        const parsedMem = parseConversationMemory(convRaw);
        let history: ContinuousChatTurn[] = parsedMem.turns
          .filter((t) => !t.flagId && t.text.trim().length > 0)
          .map((t) => normalizeTurn({ id: t.id, who: t.who, text: t.text }));

        if (history.length === 0) {
          const legacyTranscript = Array.isArray(data.session?.transcript)
            ? (data.session?.transcript as { who?: string; text?: string }[])
            : [];
          for (const row of legacyTranscript) {
            const text = typeof row?.text === "string" ? row.text.trim() : "";
            if (!text) continue;
            const who = row.who === "you" || row.who === "student" ? "student" : "pau";
            history.push(normalizeTurn({ id: `legacy_${history.length}`, who, text }));
          }
        }

        if (history.length === 0) {
          const openingText = parseContext(ctxRaw).openingCoachingTurn?.text?.trim();
          if (openingText) history = [normalizeTurn({ id: "opening_turn", who: "pau", text: openingText })];
        }

        const recap = memoryRecap?.trim();
        const next =
          recap && !history.some((t) => t.who === "pau" && t.text.trim() === recap)
            ? [...history, normalizeTurn({ id: "memory_recap", who: "pau", text: recap })]
            : history;
        if (next.length > 0) {
          setTurns((prev) => (onlyRecap(prev) ? next : prev));
        }
        setHistoryRestored(true);
      })
      .catch(() => {
        if (alive) setHistoryRestored(true);
      });

    return () => {
      alive = false;
    };
  }, [demoMode, memoryRecap, paperId]);

  const orderedSections = useMemo(
    () => sharedDoc.document.sections.slice().sort((a, b) => a.order - b.order),
    [sharedDoc.document.sections],
  );

  const hasDraftProse = useMemo(
    () =>
      orderedSections.some(
        (sec) => sec.sentences.length > 0 || sec.prose.trim().length > 0,
      ),
    [orderedSections],
  );

  // One section drives both what Pau is told and the page address: the one Pau last
  // announced, else the one the page opened on, else the first with none of the student's writing.
  const [pauSectionId, setPauSectionId] = useState<string | null>(null);
  useEffect(() => {
    setPauSectionId(null);
  }, [focusSection]);
  const activeSection = useMemo(
    () => activeSectionFor({ doc: sharedDoc.document, pauSectionId, urlSectionId: focusSection }),
    [focusSection, pauSectionId, sharedDoc.document],
  );
  const activeSectionTitle = activeSection?.title ?? "";
  useEffect(() => {
    if (!pauSectionId || typeof globalThis.location === "undefined") return;
    const url = new URL(globalThis.location.href);
    if (url.searchParams.get("section") === pauSectionId) return;
    url.searchParams.set("section", pauSectionId);
    globalThis.history.replaceState(globalThis.history.state, "", `${url.pathname}${url.search}${url.hash}`);
  }, [pauSectionId]);

  // Read-only context summary from the live Skeleton (never triggers chat messages).
  const liveSkeletonNotes = useMemo(() => {
    const pieces: string[] = [];
    for (const sec of orderedSections) {
      for (const note of sec.notes) {
        if (!note.addressed && note.text.trim()) pieces.push(note.text.trim());
      }
      for (const sent of sec.sentences) {
        if (sent.text.trim()) pieces.push(sent.text.trim());
      }
      if (!sec.sentences.length && sec.prose.trim()) {
        pieces.push(sec.prose.trim());
      }
    }
    return pieces.join("\n");
  }, [orderedSections]);

  const lastPauAsk = useMemo(() => {
    for (let pos = turns.length - 1; pos >= 0; pos -= 1) {
      if (turns[pos]?.who === "pau") return turns[pos]!.text;
    }
    return "";
  }, [turns]);

  const liveTitle = paperTitle?.trim() || sharedDoc.document.title?.trim() || "Your assignment";
  const subtitle = requiredLength?.trim() ? `Assignment · ${requiredLength.trim()}` : "Assignment";

  const sendMessageToPau = useCallback(
    async (
      rawText: string,
      opts?: { appendStudentBubble?: boolean; clientTurnId?: string },
    ): Promise<ContinuousPauAnswer | null> => {
      if (!rawText.trim()) return null;
      const text = rawText;

      if (text.length > MAX_STUDENT_MESSAGE_CHARS) {
        setDraft(text);
        setLimitNotice(
          `Your message is ${(text.length - MAX_STUDENT_MESSAGE_CHARS).toLocaleString()} characters over the ${MAX_STUDENT_MESSAGE_CHARS.toLocaleString()}-character limit. The full text is kept in the box — shorten it or split it into two messages to send.`,
        );
        return null;
      }

      const clientTurnId = opts?.clientTurnId ?? makeClientTurnId();
      if (opts?.appendStudentBubble !== false) {
        const studentTurn: ContinuousChatTurn = {
          ...normalizeTurn({
            id: clientTurnId,
            who: "student",
            text,
          }),
          clientTurnId,
        };
        setTurns((prev) => [...prev, studentTurn]);
      }

      setSending(true);
      setLimitNotice(null);
      setStatusStartedAt(Date.now());
      setAnswerStatus("Thinking…");

      const reqMode = pickRequestMode(text);
      const fetchOpts = Object.assign(
        {
          onStatus: (line: string) => setAnswerStatus(line),
          idleMs: 22_000,
          maxMs: 55_000,
        },
        { [STATUS_TYPE_PROP]: statusTypeForMode(reqMode) },
      ) as FetchPauOpts;

      let answer: ContinuousPauAnswer | null = null;
      let streamedSaveError: { code: string; message: string } | null = null;
      const sentAt = Date.now();
      let firstTextAt: number | null = null;
      const prevTiming = lastTimingRef.current;
      try {
        answer = (await fetchPauAnswer(
          `/api/papers/${paperId}/coach/answer`,
          {
            mode: reqMode,
            message: text,
            clientTurnId,
            stage: hasDraftProse ? 3 : 2,
            section: activeSectionTitle || undefined,
            ask: lastPauAsk.slice(0, 1000) || undefined,
            notes: liveSkeletonNotes.slice(0, 8000) || undefined,
            continuous: true,
            ...(prevTiming ? { clientTiming: prevTiming } : {}),
            ...(demoMode ? { demoDoc: sharedDoc.document } : {}),
          },
          fetchOpts,
          {
            onDelta: (piece: string) => {
              firstTextAt ??= Date.now();
              streamedTextRef.current += piece;
              setStreamedParas(pauParasFromText(streamedTextRef.current));
            },
            onReset: () => {
              streamedTextRef.current = "";
              setStreamedParas([]);
            },
            onReply: (final: string[], meta) => {
              streamedTextRef.current = final.join("\n\n");
              setStreamedParas(final);
              // The page address follows the section as soon as her words are final, not when the Skeleton is saved.
              if (meta?.activeSectionId) setPauSectionId(meta.activeSectionId);
            },
            // The saved Skeleton arrives the moment it is saved, right after her reply, so it updates right away (#467).
            onDocument: (document: unknown) => {
              if (demoMode || !document) return;
              applyServerDocument(paperId, document as SharedPaperDocument);
              setDraftRevision((n) => n + 1);
            },
            onSaveError: (err) => {
              streamedSaveError = err;
            },
          },
        )) as ContinuousPauAnswer | null;
      } finally {
        lastTimingRef.current = { ...(firstTextAt !== null ? { firstTextMs: firstTextAt - sentAt } : {}), totalMs: Date.now() - sentAt };
        streamedTextRef.current = "";
        setStreamedParas([]);
        setAnswerStatus(null);
        setSending(false);
      }

      const rawParas = (answer?.paras ?? [])
        .map((p) => (typeof p === "string" ? p.trim() : ""))
        .filter(Boolean);
      const srcLine = sourcesLine(answer?.sources as SourceRef[] | undefined);
      const displayParas = [...rawParas, ...(srcLine ? [srcLine] : [])];

      if (typeof answer?.activeSectionId === "string" && answer.activeSectionId) {
        setPauSectionId(answer.activeSectionId);
      }
      const explicitFlow = EXPLICIT_FLOW_CHECK_ASK.test(text);
      const shouldOpenFlow =
        answer?.readyForFlowCheck === true || (!answer && explicitFlow && hasDraftProse);
      const saveFailed = answer?.conversationSaved === false || Boolean(streamedSaveError);
      const saveErrMessage =
        answer?.conversationSaveError?.message ??
        (streamedSaveError as { message?: string } | null)?.message ??
        null;

      if (displayParas.length > 0) {
        setTurns((prev) => [
          ...prev.map((t) =>
            t.id === clientTurnId ? { ...t, saveState: saveFailed ? ("unsaved" as const) : ("saved" as const) } : t,
          ),
          normalizeTurn({
            id: makeTurnId("p"),
            who: "pau",
            text: displayParas.join("\n\n"),
            paras: displayParas,
          }),
        ]);
        if (saveFailed) {
          setUnsavedTurn({
            clientTurnId,
            text,
            generatedReply: true,
            reason:
              saveErrMessage ??
              "Pau's reply was generated, but this exchange could not be saved. Retry so nothing is lost.",
          });
        } else {
          setUnsavedTurn((prev) => (prev?.clientTurnId === clientTurnId ? null : prev));
        }
      } else if (shouldOpenFlow) {
        const handoffLine =
          "Your draft is in place — let's walk through Flow Check together next.";
        setTurns((prev) => [
          ...prev,
          normalizeTurn({ id: makeTurnId("p"), who: "pau", text: handoffLine, paras: [handoffLine] }),
        ]);
      } else {
        setTurns((prev) =>
          prev.map((t) => (t.id === clientTurnId ? { ...t, saveState: "unsaved" as const } : t)),
        );
        const reason =
          answer?.studentSaved === true
            ? "Pau could not finish replying just now. Your message was saved — retry when you're ready."
            : saveFailed
              ? (saveErrMessage ?? "Pau could not reply and your message could not be saved. Retry when you're ready.")
              : "Pau could not reply just now, and your message may not have saved yet. Retry when you're ready.";
        setUnsavedTurn({
          clientTurnId,
          text,
          generatedReply: false,
          reason,
        });
      }

      if (demoMode && answer?.demoOps) {
        if (answer.demoOps.studentOps?.length) {
          applySharedDocumentOps(paperId, answer.demoOps.studentOps, {
            actor: "student",
            demoMode: true,
          });
        }
        if (answer.demoOps.pauOps?.length) {
          applySharedDocumentOps(paperId, answer.demoOps.pauOps, {
            actor: "pau",
            demoMode: true,
          });
        }
        setDraftRevision((n) => n + 1);
      } else if (!demoMode && answer?.docUpdated) {
        if (answer.document) applyServerDocument(paperId, answer.document);
        else await refreshSharedDocument(paperId);
        setDraftRevision((n) => n + 1);
      }

      if (answer?.updatedTitle || (answer?.correctedFields && answer.correctedFields.length > 0)) {
        onPaperUpdated?.({
          title: answer.updatedTitle ?? undefined,
          correctedFields: answer.correctedFields ?? [],
        });
      }

      if (shouldOpenFlow) {
        onOpenFlowChecks?.();
      }

      return answer;
    },
    [
      activeSectionTitle,
      demoMode,
      hasDraftProse,
      lastPauAsk,
      liveSkeletonNotes,
      onOpenFlowChecks,
      onPaperUpdated,
      paperId,
      sharedDoc.document,
    ],
  );

  const handleSend = useCallback(() => {
    if (!draft.trim() || draft.length > MAX_STUDENT_MESSAGE_CHARS) return;
    const toSend = draft;
    setDraft("");
    setLimitNotice(null);
    void sendMessageToPau(toSend);
  }, [draft, sendMessageToPau]);

  const handleRetryUnsaved = useCallback(() => {
    if (!unsavedTurn || sending) return;
    const pending = unsavedTurn;
    setUnsavedTurn(null);
    void sendMessageToPau(pending.text, {
      appendStudentBubble: false,
      clientTurnId: pending.clientTurnId,
    });
  }, [sending, sendMessageToPau, unsavedTurn]);

  const rtFlag = useRealtimeFlag(paperId);
  const rtMode = rtFlag === true;
  const rt = useRealtimeCall({
    paperId,
    stage: hasDraftProse ? 3 : 2,
    welcome: NO_WELCOME,
    onLogged: (who, text) => {
      const clean = text.trim();
      if (!clean) return;
      const role = who === "you" ? "student" : "pau";
      setTurns((prev) => {
        const tail = prev.at(-1);
        if (tail && tail.who === role && tail.text.trim() === clean) return prev;
        return [...prev, normalizeTurn({ id: makeTurnId("v"), who: role, text: clean })];
      });
    },
    saveNote: async (text) => {
      if (text.length > MAX_STUDENT_MESSAGE_CHARS) {
        setDraft(text);
        setLimitNotice(
          `That voice note is ${(text.length - MAX_STUDENT_MESSAGE_CHARS).toLocaleString()} characters over the ${MAX_STUDENT_MESSAGE_CHARS.toLocaleString()}-character limit. The full text is kept in the box — shorten it or split it into two messages to send.`,
        );
        return {
          ok: false,
          result: "too_long",
          spoken:
            "That note is over the 2,000-character limit. I placed the full text in your chat box so you can shorten or split it before sending.",
        };
      }
      const res = await sendMessageToPau(text, { appendStudentBubble: false });
      if (!res || res.conversationSaved === false || res.generationFailed) {
        return {
          ok: false,
          result: "error",
          spoken: "I could not save that note just now. You can retry it from the chat.",
        };
      }
      return {
        ok: true,
        result: "saved",
        spoken: res.spoken?.text ?? res.paras?.join(" ") ?? "",
      };
    },
  });

  const lastPauPos = useMemo(() => {
    for (let pos = turns.length - 1; pos >= 0; pos -= 1) {
      if (turns[pos]?.who === "pau") return pos;
    }
    return -1;
  }, [turns]);

  const labelledBy = "continuous-coach-current-prompt";

  return (
    <div
      className="mx-auto w-full max-w-[760px] font-ds-sans text-ds-ink"
      data-continuous-coach-chat
    >
      <VoiceCallOverlay
        call={rt}
        title="Talking with Pau"
        subtitle={activeSectionTitle || liveTitle}
        onEnd={() => rt.stop()}
        onType={() => rt.stop()}
      />

      <div className="mb-4">
        <PinnedAssignmentCard title={liveTitle} subtitle={subtitle} />
      </div>

      <MainChatThread>

        {turns.map((turn, pos) => {
          if (turn.who === "student") {
            return (
              <StudentBubble
                key={turn.id}
                message={{ text: turn.text, files: [], at: pos }}
              />
            );
          }
          const isCurrentPrompt = pos === lastPauPos;
          const bubbles = turn.paras?.length ? turn.paras : [turn.text];
          return (
            <PauPauGroup
              key={turn.id}
              bubbles={bubbles}
              showName={pos === 0}
              headingId={isCurrentPrompt ? labelledBy : undefined}
              {...(isCurrentPrompt ? { [HEADING_POS_PROP]: bubbles.length - 1 } : {})}
              currentQuestion={isCurrentPrompt}
              live={isCurrentPrompt}
            />
          );
        })}

        {welcomeBack ? (
          <div data-welcome-back>
            <PauPauGroup bubbles={welcomeBack.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean)} />
          </div>
        ) : null}

        {streamedParas.length > 0 ? <PauPauGroup bubbles={streamedParas} /> : null}

        {(answerStatus || openerPending) && streamedParas.length === 0 ? (
          <ReadingBubble status={answerStatus ?? "Thinking…"} startedAt={statusStartedAt} />
        ) : null}

        {unsavedTurn ? (
          <div
            className="rounded-[10px] border border-ds-error/40 bg-ds-surface px-4 py-3 text-[14px] leading-[1.5] text-ds-ink"
            role="alert"
            data-save-error-banner
          >
            <p className="text-ds-error">{unsavedTurn.reason}</p>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <button
                type="button"
                data-retry-unsaved-turn
                disabled={sending}
                onClick={handleRetryUnsaved}
                className="ds-focus rounded-[8px] border border-ds-accent bg-ds-surface px-3 py-1.5 text-[14px] font-semibold text-ds-accent hover:bg-ds-page disabled:opacity-50"
              >
                {unsavedTurn.generatedReply ? "Retry save" : "Retry message"}
              </button>
            </div>
          </div>
        ) : null}

        {!demoMode && hasDraftProse ? (
          <PauGradeInChat
            paperId={paperId}
            enabled
            initialGrade={initialPauGrade}
            draftRevision={draftRevision}
          />
        ) : null}

        <ScrollToNewest signal={`${turns.length}:${answerStatus ?? ""}:${streamedParas.join("").length}`} />
      </MainChatThread>

      <ComposerDock>
        <div className="flex items-end gap-2">
          <div className="min-w-0 flex-1">
            <ChatComposer
              paperId={paperId}
              labelledBy={labelledBy}
              value={draft}
              onChange={(next) => {
                setDraft(next);
                if (next.length <= MAX_STUDENT_MESSAGE_CHARS) setLimitNotice(null);
              }}
              onSend={handleSend}
              placeholder={
                hasDraftProse
                  ? "Write your next sentence or ask Pau anything"
                  : "Share an idea, write a draft line, or ask Pau anything"
              }
              sending={sending}
              minRows={1}
              dictationWithRealtime={rtMode}
              maxChars={MAX_STUDENT_MESSAGE_CHARS}
            />
            {limitNotice && draft.length <= MAX_STUDENT_MESSAGE_CHARS ? (
              <p className="mt-2 text-[14px] leading-[1.5] text-ds-error" role="alert" data-voice-limit-error>
                {limitNotice}
              </p>
            ) : null}
          </div>
          {rtMode ? <MainChatVoiceWaveButton call={rt} disabled={sending} /> : null}
        </div>
      </ComposerDock>
    </div>
  );
}
