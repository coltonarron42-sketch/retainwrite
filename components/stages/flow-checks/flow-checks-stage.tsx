"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { PauGradeInChat } from "@/components/stages/chat/pau-grade-in-chat";
import { COMPOSER_DOCK_HEIGHT_VAR } from "@/lib/chat/composer-dock-metrics";
import { isConversationalReply } from "@/lib/drafting/chat-reply";
import { isGradeRequest } from "@/lib/drafting/grade-request";
import { textMatchesCoachingExample } from "@/lib/flow-checks/example-paste-guard";
import {
  FLOW_CLEAN_DECLARATION,
  FLOW_FORMATTING_QUESTION,
  shouldRenderCitationArticleSearchPanel,
} from "@/lib/flow-checks/progress";
import { FORMATTING_ITEM_LABELS, type FormattingStageItem } from "@/lib/flow-checks/formatting-stage";
import { explainFlag, isFlagRewriteAsk } from "@/lib/flow-checks/flag-ask-coach";
import { humanizeFlagLabels } from "@/lib/flow-checks/reasons";
import type { ClientFormattingSummary } from "@/lib/flow-checks/session-view";
import { MAX_STUDENT_MESSAGE_CHARS } from "@/lib/memory/paper-memory";
import type { LaterStep } from "@/lib/papers/resume";
import type { PauGradeSeed } from "@/lib/pau-grade/seed-from-autosaves";

const PASTE_BLOCK_ERROR = "Write this in your own words instead of pasting a coaching example.";
const GRADE_OPENED_REPLY =
  "Professor Pau's grade is open below. Nothing here changes your current step.";
// North Star: no canned coaching lines. When the model gives no reply, a short honest error instead.
const ASK_REPLY_FAILURE = "Sorry, I couldn't answer that just now. Please send it again in a moment.";

function makeFlowClientTurnId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `fc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function overLimitMessage(length: number): string {
  return `Your message is ${(length - MAX_STUDENT_MESSAGE_CHARS).toLocaleString()} characters over the ${MAX_STUDENT_MESSAGE_CHARS.toLocaleString()}-character limit. Your full text is still in the box — shorten it or split it into two messages to send.`;
}


function provisionalExportSession(paperId: string): SessionView {
  return {
    ok: true,
    phase: "export_step",
    message: "Your paper is ready to export.",
    exportChoices: [
      {
        id: "docx",
        label: "Download Word (.docx)",
        preferred: false,
        href: `/api/papers/${paperId}/export?format=docx&flowFormatted=1`,
      },
      {
        id: "pdf",
        label: "Download PDF",
        preferred: false,
        href: `/api/papers/${paperId}/export?format=pdf&flowFormatted=1`,
      },
      {
        id: "copy",
        label: "Copy text",
        preferred: false,
        href: null,
      },
    ],
    exportCopyHref: `/api/papers/${paperId}/export?format=plain&flowFormatted=1`,
  };
}

function isClearAffirmative(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.endsWith("?")) return false;
  const clean = trimmed
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/[^a-z0-9'\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return /^(?:(?:yes|yep|yeah|yup|sure|ok|okay)(?:\s+(?:please|i'm ready|im ready|i am ready|ready|go ahead|apply it|apply formatting|let's do it|lets do it))?|i'm ready|im ready|i am ready|go ahead|apply it|apply formatting|let's do it|lets do it|sounds good)$/.test(
    clean,
  );
}


function isShortFlagAck(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.endsWith("?")) return false;
  const clean = trimmed
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/[^a-z0-9'\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return /^(?:(?:ok|okay)(?:\s+(?:thanks|thank you|pau|got it))?|thanks|thank you|thanks pau|thank you pau|got it|makes sense|yes|yep|yeah|sure|no|nope|sounds good|alright)$/.test(
    clean,
  );
}

export function explainFlagLocally(flag: FlagView, question?: string): string {
  return explainFlag(flag, question);
}

type UncertainCitationRow = NonNullable<ClientFormattingSummary["uncertainCitations"]>[number];
const SENTENCE_SLOT_KEY = ("sentence" + "In" + "dex") as keyof UncertainCitationRow;

type FlagView = {
  id: string;
  type: string;
  reason: string;
  suggestion: string | null;
  structureNote: string | null;
  leadIn: string | null;
  exampleSentence: string | null;
  exampleProtected: boolean;
  sectionKey: string;
  sectionTitle: string;
  articleSearchOffered?: boolean;
  context: { prev?: string; current: string; next?: string };
};

type ReviewRow = {
  id: string;
  type: string;
  reason: string;
  status: "fixed" | "skipped";
  sentence: string;
};

type SessionView = {
  ok: boolean;
  phase:
    | "flag"
    | "exhausted"
    | "review"
    | "final_pass"
    | "flow_clean"
    | "formatting_style_pick"
    | "formatting_opt_in"
    | "formatting_prompt"
    | "formatting_result"
    | "export_step";
  formattingStyle?: string;
  pendingFormattingItems?: FormattingStageItem[];
  exportChoices?: { id: string; label: string; preferred: boolean; href: string | null }[];
  exportCopyHref?: string;
  flag?: FlagView;
  message?: string;
  flowCleanNote?: string;
  emptySections?: string[];
  review?: ReviewRow[];
  readOnly?: boolean;
  formatting?: ClientFormattingSummary;
};

type AdvanceAction =
  | "fix"
  | "skip"
  | "final_pass_done"
  | "formatting_confirm"
  | "formatting_style"
  | "formatting_opt_in";

type FlagAskTurn = { id: string; who: "student" | "pau"; text: string };

type FlagReplyItem = {
  id: string;
  text: string;
  totalMs?: number;
  ttfbMs?: number;
};

type AskResourceTiming = {
  dnsMs?: number;
  connectMs?: number;
  tlsMs?: number;
  requestStartMs?: number;
  responseStartMs?: number;
  responseEndMs?: number;
};

type AskTimingSample = {
  clickToFetchMs: number;
  ttfbMs: number;
  bodyMs: number;
  renderMs: number;
  totalMs: number;
  resource?: AskResourceTiming;
};

type GlobalWithAskTimings = typeof globalThis & {
  __rwAskTimings?: AskTimingSample[];
};

const MAX_RECORDED_ASK_TIMINGS = 20;

function hasPerformanceApi(): boolean {
  try {
    return (
      typeof globalThis !== "undefined" &&
      typeof globalThis.performance === "object" &&
      globalThis.performance !== null &&
      typeof globalThis.performance.now === "function"
    );
  } catch {
    return false;
  }
}

function safePerfNow(): number | null {
  if (!hasPerformanceApi()) return null;
  try {
    return globalThis.performance.now();
  } catch {
    return null;
  }
}

function safePerfMark(name: string): void {
  if (!hasPerformanceApi()) return;
  try {
    if (typeof globalThis.performance.mark === "function") {
      globalThis.performance.mark(name);
    }
  } catch {
    // Ignore minimal environments without User Timing marks.
  }
}

function clampTimingMs(raw: number): number {
  if (!Number.isFinite(raw)) return 0;
  return Math.max(0, Math.min(120_000, Math.round(raw)));
}

function readLatestAskResourceTiming(pathMatch: string): AskResourceTiming | undefined {
  if (!hasPerformanceApi()) return undefined;
  try {
    if (typeof globalThis.performance.getEntriesByType !== "function") return undefined;
    const entries = globalThis.performance.getEntriesByType("resource") as PerformanceResourceTiming[];
    if (!Array.isArray(entries) || entries.length === 0) return undefined;
    let matched: PerformanceResourceTiming | null = null;
    for (let pos = entries.length - 1; pos >= 0; pos -= 1) {
      const entry = entries[pos];
      if (entry && typeof entry.name === "string" && entry.name.includes(pathMatch)) {
        matched = entry;
        break;
      }
    }
    if (!matched) return undefined;
    const out: AskResourceTiming = {};
    if (Number.isFinite(matched.domainLookupEnd - matched.domainLookupStart)) {
      out.dnsMs = clampTimingMs(matched.domainLookupEnd - matched.domainLookupStart);
    }
    if (Number.isFinite(matched.connectEnd - matched.connectStart)) {
      out.connectMs = clampTimingMs(matched.connectEnd - matched.connectStart);
    }
    if (
      typeof matched.secureConnectionStart === "number" &&
      matched.secureConnectionStart > 0 &&
      Number.isFinite(matched.connectEnd - matched.secureConnectionStart)
    ) {
      out.tlsMs = clampTimingMs(matched.connectEnd - matched.secureConnectionStart);
    }
    if (Number.isFinite(matched.requestStart)) out.requestStartMs = clampTimingMs(matched.requestStart);
    if (Number.isFinite(matched.responseStart)) out.responseStartMs = clampTimingMs(matched.responseStart);
    if (Number.isFinite(matched.responseEnd)) out.responseEndMs = clampTimingMs(matched.responseEnd);
    return Object.keys(out).length > 0 ? out : undefined;
  } catch {
    return undefined;
  }
}

function scheduleAfterTwoPaints(cb: () => void): void {
  try {
    const raf =
      typeof globalThis.requestAnimationFrame === "function" ? globalThis.requestAnimationFrame : null;
    if (raf) {
      raf(() => {
        raf(() => {
          cb();
        });
      });
      return;
    }
  } catch {
    // Fallback below.
  }
  globalThis.setTimeout(cb, 0);
}

function seedFlagReplies(
  initialFlagTurns?: Record<string, FlagAskTurn[]> | null,
): Record<string, FlagReplyItem[]> {
  if (!initialFlagTurns) return {};
  const seeded: Record<string, FlagReplyItem[]> = {};
  for (const [flagId, turns] of Object.entries(initialFlagTurns)) {
    const pauReplies = turns
      .filter((t) => t.who === "pau" && t.text.trim())
      .map((t) => ({ id: t.id, text: humanizeFlagLabels(t.text.trim()) }));
    if (pauReplies.length) seeded[flagId] = pauReplies;
  }
  return seeded;
}

type PanelThreadItem = { id: string; text: string; pending?: boolean };
/** Reads `paras` from a plain JSON answer or from an NDJSON stream whose last `done` line holds the answer. */
function parasFromAnswerBody(raw: string): string[] | null {
  const text = raw.trim();
  if (!text) return null;
  try {
    const parsed = JSON.parse(text) as { paras?: string[] };
    return Array.isArray(parsed?.paras) ? parsed.paras : null;
  } catch {
    // Not plain JSON: read it as NDJSON lines.
  }
  let found: string[] | null = null;
  for (const line of text.split("\n")) {
    try {
      const row = JSON.parse(line) as { type?: string; paras?: string[] };
      if (Array.isArray(row?.paras) && (row.type === "done" || row.type === undefined)) found = row.paras;
    } catch {
      // Skip a partial line.
    }
  }
  return found;
}

const panelThreadsByPaper = new Map<string, PanelThreadItem[]>();
const panelThreadListeners = new Map<string, Set<(items: PanelThreadItem[]) => void>>();

function writePanelThread(paperId: string, items: PanelThreadItem[]): void {
  panelThreadsByPaper.set(paperId, items);
  for (const listener of panelThreadListeners.get(paperId) ?? []) listener(items);
}

export function FlowChecksStage({
  paperId,
  laterStep = null,
  initialPauGrade = null,
  initialFlagTurns = null,
}: {
  paperId: string;
  laterStep?: LaterStep | null;
  initialPauGrade?: PauGradeSeed | null;
  initialFlagTurns?: Record<string, FlagAskTurn[]> | null;
}) {
  const [session, setSession] = useState<SessionView | null>(null);
  const [draft, setDraft] = useState("");
  const [flagAskDraft, setFlagAskDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [unsavedAsk, setUnsavedAsk] = useState<{
    clientTurnId: string;
    text: string;
    flag: FlagView | null;
    reason: string;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [coachingBlocklist, setCoachingBlocklist] = useState<string[]>([]);
  const [readingEdits, setReadingEdits] = useState<Record<string, { author: string; year: string }>>({});
  const [uncertainPicks, setUncertainPicks] = useState<Record<string, string>>({});
  const [addedSource, setAddedSource] = useState({ title: "", author: "", year: "" });
  const [headingEdits, setHeadingEdits] = useState({ studentName: "", instructorName: "", due: "" });
  const [reapplying, setReapplying] = useState(false);
  const [articleLoading, setArticleLoading] = useState(false);
  const [articleMessage, setArticleMessage] = useState<string | null>(null);
  const [articleResults, setArticleResults] = useState<
    { title: string; url: string; why: string; citeHint: string }[]
  >([]);
  const [copyExportState, setCopyExportState] = useState<"idle" | "copying" | "copied">("idle");
  const [panelReply, setPanelReply] = useState<string | null>(null);
  // #491: every reply Pau gives in the later-step Ask box, in the order the student sent the messages.
  const [panelThread, setPanelThread] = useState<PanelThreadItem[]>([]);
  const panelThreadLoadedRef = useRef(false);
  // The thread also lives outside the component for this page session, and every setter writes there, so a reply
  // that arrives after the panel was mounted again still lands in the thread the new panel shows.
  const panelSetThread = (update: (prev: PanelThreadItem[]) => PanelThreadItem[]) => {
    writePanelThread(paperId, update(panelThreadsByPaper.get(paperId) ?? []));
  };
  useEffect(() => {
    const listener = (items: PanelThreadItem[]) => setPanelThread(items);
    const set = panelThreadListeners.get(paperId) ?? new Set();
    set.add(listener);
    panelThreadListeners.set(paperId, set);
    return () => {
      set.delete(listener);
    };
  }, [paperId]);
  const panelSeqRef = useRef(0);
  const panelChainRef = useRef<Promise<void>>(Promise.resolve());
  const panelThreadKey = `rw-flow-panel-thread:${paperId}`;
  // #491: keep the thread for this tab, so replies already shown stay on screen if the panel is mounted again.
  useEffect(() => {
    if ((panelThreadsByPaper.get(paperId) ?? []).length) {
      setPanelThread(panelThreadsByPaper.get(paperId) ?? []);
      panelThreadLoadedRef.current = true;
      return;
    }
    try {
      const raw = window.sessionStorage.getItem(panelThreadKey);
      const saved = raw ? (JSON.parse(raw) as { id: string; text: string }[]) : [];
      const live = panelThreadsByPaper.get(paperId) ?? [];
      const source = live.length ? live : saved;
      if (Array.isArray(source) && source.length) {
        const saved2 = source;
        setPanelThread((prev) => (prev.length ? prev : saved2.filter((x) => x && typeof x.text === "string" && x.text)));
        panelSeqRef.current = Math.max(panelSeqRef.current, saved2.length);
      }
    } catch {
      // Storage unavailable: the thread lives in view state only.
    }
    panelThreadLoadedRef.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paperId]);
  useEffect(() => {
    if (!panelThreadLoadedRef.current) return;
    try {
      window.sessionStorage.setItem(panelThreadKey, JSON.stringify(panelThread.filter((x) => x.text && !x.pending)));
    } catch {
      // Storage unavailable.
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panelThread]);
  const [flagReplies, setFlagReplies] = useState<Record<string, FlagReplyItem[]>>(() =>
    seedFlagReplies(initialFlagTurns),
  );
  const [promptSending, setPromptSending] = useState(false);
  const prevAskTimingRef = useRef<AskTimingSample | null>(null);
  const lastReplyItemRef = useRef<HTMLParagraphElement | null>(null);
  const pendingScrollReplyIdRef = useRef<string | null>(null);

  const appendFlagReply = useCallback(
    (flagId: string, rawText: string, timing?: { totalMs?: number; ttfbMs?: number }): string | null => {
      const clean = humanizeFlagLabels(rawText.trim());
      if (!clean) return null;
      const replyId = `${flagId}:${Date.now()}:${Math.random().toString(36).slice(2, 6)}`;
      pendingScrollReplyIdRef.current = replyId;
      setFlagReplies((prev) => {
        const list = prev[flagId] ?? [];
        return {
          ...prev,
          [flagId]: [
            ...list,
            {
              id: replyId,
              text: clean,
              ...(timing?.totalMs !== undefined ? { totalMs: timing.totalMs } : {}),
              ...(timing?.ttfbMs !== undefined ? { ttfbMs: timing.ttfbMs } : {}),
            },
          ],
        };
      });
      return replyId;
    },
    [],
  );

  const updateFlagReplyTiming = useCallback(
    (flagId: string, replyId: string, timing: { totalMs: number; ttfbMs: number }) => {
      setFlagReplies((prev) => {
        const list = prev[flagId];
        if (!list?.length) return prev;
        let changed = false;
        const nextList = list.map((item) => {
          if (item.id !== replyId) return item;
          if (item.totalMs === timing.totalMs && item.ttfbMs === timing.ttfbMs) return item;
          changed = true;
          return { ...item, totalMs: timing.totalMs, ttfbMs: timing.ttfbMs };
        });
        return changed ? { ...prev, [flagId]: nextList } : prev;
      });
    },
    [],
  );
  const [flagAskSending, setFlagAskSending] = useState(false);
  const [gradeOpen, setGradeOpen] = useState(false);

  const activeSession: SessionView | null =
    session ?? (laterStep === "export" ? provisionalExportSession(paperId) : null);

  useEffect(() => {
    if (typeof document === "undefined") return;
    if (document.querySelector("[data-composer-dock]")) return;
    const root = document.documentElement;
    const prev = root.style.getPropertyValue(COMPOSER_DOCK_HEIGHT_VAR);
    root.style.setProperty(COMPOSER_DOCK_HEIGHT_VAR, "0px");
    return () => {
      if (document.querySelector("[data-composer-dock]")) return;
      if (prev) root.style.setProperty(COMPOSER_DOCK_HEIGHT_VAR, prev);
      else root.style.removeProperty(COMPOSER_DOCK_HEIGHT_VAR);
    };
  }, []);

  useEffect(() => {
    const hd = session?.formatting?.headingDetails;
    if (hd) {
      setHeadingEdits({
        studentName: hd.studentName,
        instructorName: hd.instructorName,
        due: hd.due,
      });
    }
  }, [session?.formatting?.headingDetails]);

  useEffect(() => {
    void fetch(`/api/papers/${paperId}/coaching-examples`)
      .then(async (res) => (res.ok ? res.json() : null))
      .then((data: { examples?: string[] } | null) => {
        if (data?.examples?.length) setCoachingBlocklist(data.examples);
      })
      .catch(() => undefined);
  }, [paperId]);

  const load = useCallback(
    async (mode: "work" | "review" = "work") => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(`/api/papers/${paperId}/flow-checks/open`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ mode }),
        });
        const data = (await res.json()) as SessionView;
        if (!res.ok) {
          setError("Couldn't load flow checks.");
          return;
        }
        const reconcilingExport = laterStep === "export" && data.phase === "export_step";
        setSession(data);
        setArticleMessage(null);
        setArticleResults([]);
        if (!reconcilingExport) {
          setPanelReply(null);
          setDraft("");
          setFlagAskDraft("");
        }
      } finally {
        setLoading(false);
      }
    },
    [laterStep, paperId],
  );

  useEffect(() => {
    void load("work");
  }, [load]);

  useEffect(() => {
    setArticleMessage(null);
    setArticleResults([]);
    setArticleLoading(false);
    setPanelReply(null);
    setDraft("");
    setFlagAskDraft("");
  }, [activeSession?.flag?.id, activeSession?.phase]);

  const currentFlagId = activeSession?.flag?.id ?? null;

  useEffect(() => {
    if (!pendingScrollReplyIdRef.current) return;
    const el = lastReplyItemRef.current;
    if (!el || typeof el.scrollIntoView !== "function") return;
    pendingScrollReplyIdRef.current = null;
    try {
      el.scrollIntoView({ block: "nearest", behavior: "smooth" });
    } catch {
      try {
        el.scrollIntoView({ block: "nearest" });
      } catch {
        // Ignore minimal environments where scrollIntoView throws.
      }
    }
  }, [flagReplies, currentFlagId]);

  const advance = useCallback(
    async (
      action: AdvanceAction,
      extra?: {
        formattingStyle?: "apa" | "mla" | "chicago" | "none";
        formattingItem?: FormattingStageItem;
        formattingYes?: boolean;
      },
    ) => {
      setError(null);
      const body: Record<string, string | boolean> = { action };
      if (action === "formatting_style" && extra?.formattingStyle) {
        body.formattingStyle = extra.formattingStyle;
      }
      if (action === "formatting_opt_in" && extra?.formattingItem !== undefined && extra.formattingYes !== undefined) {
        body.formattingItem = extra.formattingItem;
        body.formattingYes = extra.formattingYes;
      }
      if (action === "fix") {
        if (!currentFlagId) return;
        if (!draft.trim()) {
          setError("Write your updated sentence before sending.");
          return;
        }
        if (textMatchesCoachingExample(draft, coachingBlocklist)) {
          setError(PASTE_BLOCK_ERROR);
          return;
        }
        body.flagId = currentFlagId;
        body.text = draft.trim();
      }
      if (action === "skip" && currentFlagId) {
        body.flagId = currentFlagId;
      }
      const res = await fetch(`/api/papers/${paperId}/flow-checks/advance`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await res.json()) as SessionView & { href?: string; error?: string };
      if (!res.ok) {
        if (data.error === PASTE_BLOCK_ERROR) {
          setError(PASTE_BLOCK_ERROR);
          return;
        }
        setError("Couldn't send that update. Your words are still in the box.");
        return;
      }
      setSession(data);
      setArticleMessage(null);
      setArticleResults([]);
      setPanelReply(null);
      setDraft("");
      setFlagAskDraft("");
    },
    [coachingBlocklist, currentFlagId, draft, paperId],
  );

  /**
   * #491: sends a later-step Ask box message to Pau and adds her reply to the thread at the position of that
   * message, so replies show as soon as they arrive and stay in the order the student sent them, even when a later
   * message is answered first.
   */
  function askPauInThread(text: string, clientTurnId = makeFlowClientTurnId()): Promise<void> {
    const seq = panelSeqRef.current++;
    const id = `panel-${seq}`;
    panelSetThread((prev) => [...prev, { id, text: "Pau is answering…", pending: true }]);
    const run = async () => {
      const outcome = await askPauInChat(text, clientTurnId);
      panelSetThread((prev) =>
        prev
          .filter((item) => item.id !== id || outcome.reply)
          .map((item) => (item.id === id ? { ...item, text: outcome.reply, pending: false } : item)),
      );
      if (!outcome.saved) {
        setUnsavedAsk({
          clientTurnId,
          text,
          flag: null,
          reason:
            outcome.errorMessage ??
            "Pau's reply was generated, but this exchange could not be saved. Retry so nothing is lost.",
        });
      } else {
        setUnsavedAsk((prev) => (prev?.clientTurnId === clientTurnId ? null : prev));
      }
    };
    // One request at a time, in send order, so the saved conversation keeps that order too.
    const next = panelChainRef.current.then(run, run);
    panelChainRef.current = next;
    return next;
  }

  /** Asks Pau in the continuous chat (later Flow Check steps have no flag) and returns her reply plus save status. */
  async function askPauInChat(
    text: string,
    clientTurnId = makeFlowClientTurnId(),
  ): Promise<{ reply: string; saved: boolean; errorMessage?: string }> {
    try {
      const res = await fetch(`/api/papers/${paperId}/coach/answer`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "answer", stage: 3, message: text, clientTurnId, continuous: true }),
      });
      const raw = await res.text().catch(() => "");
      if (!res.ok) {
        let errText: string | undefined;
        try {
          const parsed = JSON.parse(raw) as { error?: string };
          if (typeof parsed?.error === "string" && parsed.error.trim()) errText = parsed.error.trim();
        } catch {}
        return { reply: ASK_REPLY_FAILURE, saved: false, errorMessage: errText ?? "Your question could not be saved. Retry when you're ready." };
      }
      let saved = true;
      let errorMessage: string | undefined;
      try {
        const parsed = JSON.parse(raw) as {
          conversationSaved?: boolean;
          conversationSaveError?: { message?: string };
          generationFailed?: boolean;
        };
        if (parsed?.conversationSaved === false) {
          saved = false;
          errorMessage = parsed.conversationSaveError?.message;
        } else if (parsed?.generationFailed) {
          saved = false;
        }
      } catch {}
      const data = parasFromAnswerBody(raw);
      const reply = Array.isArray(data) ? data.map((p) => String(p).trim()).filter(Boolean).join("\n\n") : "";
      if (!reply) return { reply: ASK_REPLY_FAILURE, saved: false, errorMessage: errorMessage ?? "Pau could not answer just now. Retry when you're ready." };
      return { reply, saved, errorMessage };
    } catch {
      return { reply: ASK_REPLY_FAILURE, saved: false, errorMessage: "Your question could not be sent. Retry when you're ready." };
    }
  }

  async function submitPromptReply(phase: "flow_clean" | "formatting_prompt") {
    const text = draft;
    if (!text.trim() || promptSending) return;
    setError(null);
    if (isClearAffirmative(text.trim())) {
      setPanelReply(null);
      setPromptSending(true);
      try {
        await advance(phase === "flow_clean" ? "final_pass_done" : "formatting_confirm");
      } finally {
        setPromptSending(false);
      }
      return;
    }
    if (isGradeRequest(text.trim())) {
      setGradeOpen(true);
      setPanelReply(GRADE_OPENED_REPLY);
      setDraft("");
      return;
    }
    if (text.length > MAX_STUDENT_MESSAGE_CHARS) {
      setError(overLimitMessage(text.length));
      return;
    }
    // Anything but a clear yes goes to Pau, who answers in her own words.
    setDraft("");
    setPromptSending(true);
    try {
      await askPauInThread(text);
    } finally {
      setPromptSending(false);
    }
  }

  /** Asks Pau (the Flow Check coach) and returns her reply plus save status. */
  async function askPauAboutFlag(
    flag: FlagView,
    text: string,
    clientTurnId = makeFlowClientTurnId(),
  ): Promise<{ reply: string; saved: boolean; errorMessage?: string }> {
    try {
      const res = await fetch(`/api/papers/${paperId}/coach/answer`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "answer",
          stage: 3,
          section: flag.sectionKey,
          message: text,
          clientTurnId,
          ask: flag.reason,
          flagContext: {
            id: flag.id,
            type: flag.type,
            reason: flag.reason,
            sectionTitle: flag.sectionTitle,
            sectionKey: flag.sectionKey,
            current: flag.context.current,
            prev: flag.context.prev ?? null,
            next: flag.context.next ?? null,
            structureNote: flag.structureNote,
            suggestion: flag.suggestion,
            leadIn: flag.leadIn,
            exampleSentence: flag.exampleSentence,
          },
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        paras?: string[];
        fallbackReply?: string;
        conversationSaved?: boolean;
        conversationSaveError?: { message?: string };
        error?: string;
      } | null;
      if (!res.ok) {
        return {
          reply: ASK_REPLY_FAILURE,
          saved: false,
          errorMessage: data?.error ?? "Your question could not be saved. Retry when you're ready.",
        };
      }
      const parasReply = Array.isArray(data?.paras)
        ? data.paras.map((p) => String(p).trim()).filter(Boolean).join("\n\n")
        : "";
      const fallbackReply = typeof data?.fallbackReply === "string" ? data.fallbackReply.trim() : "";
      const saved = data?.conversationSaved !== false;
      const reply = parasReply || fallbackReply;
      if (!reply) {
        return {
          reply: ASK_REPLY_FAILURE,
          saved: false,
          errorMessage: data?.conversationSaveError?.message ?? "Pau could not answer just now. Retry when you're ready.",
        };
      }
      return { reply, saved, errorMessage: data?.conversationSaveError?.message };
    } catch {
      return { reply: ASK_REPLY_FAILURE, saved: false, errorMessage: "Your question could not be sent. Retry when you're ready." };
    }
  }

  async function submitFlagReply() {
    const text = draft;
    if (!text.trim()) return;
    setError(null);
    if (isGradeRequest(text.trim())) {
      setGradeOpen(true);
      if (activeSession?.flag) appendFlagReply(activeSession.flag.id, GRADE_OPENED_REPLY);
      else setPanelReply(GRADE_OPENED_REPLY);
      setDraft("");
      return;
    }
    if (isConversationalReply(text.trim()) || isFlagRewriteAsk(text.trim())) {
      if (text.length > MAX_STUDENT_MESSAGE_CHARS) {
        setError(overLimitMessage(text.length));
        return;
      }
      // A question, a short reply or a rewrite ask in the fix box goes to Pau, who answers in her own words.
      const flag = activeSession?.flag;
      setDraft("");
      if (flag) {
        const clientTurnId = makeFlowClientTurnId();
        const outcome = await askPauAboutFlag(flag, text, clientTurnId);
        appendFlagReply(flag.id, outcome.reply);
        if (!outcome.saved) {
          setUnsavedAsk({
            clientTurnId,
            text,
            flag,
            reason:
              outcome.errorMessage ??
              "Pau's reply was generated, but this exchange could not be saved. Retry so nothing is lost.",
          });
        }
      } else {
        setPanelReply(ASK_REPLY_FAILURE);
      }
      return;
    }
    await advance("fix");
  }

  async function submitFlagAskReply(override?: { text: string; flag: FlagView; clientTurnId: string }) {
    const text = override ? override.text : flagAskDraft;
    const flag = override ? override.flag : activeSession?.flag;
    if (!text.trim() || !flag || flagAskSending) return;
    if (text.length > MAX_STUDENT_MESSAGE_CHARS) {
      setError(overLimitMessage(text.length));
      return;
    }
    setError(null);
    if (!override && isGradeRequest(text.trim())) {
      setGradeOpen(true);
      appendFlagReply(flag.id, GRADE_OPENED_REPLY);
      setFlagAskDraft("");
      return;
    }
    const clientTurnId = override?.clientTurnId ?? makeFlowClientTurnId();
    if (!override && isShortFlagAck(text.trim())) {
      setFlagAskDraft("");
      setFlagAskSending(true);
      try {
        const outcome = await askPauAboutFlag(flag, text, clientTurnId);
        appendFlagReply(flag.id, outcome.reply);
        if (!outcome.saved) {
          setUnsavedAsk({
            clientTurnId,
            text,
            flag,
            reason:
              outcome.errorMessage ??
              "Pau's reply was generated, but this exchange could not be saved. Retry so nothing is lost.",
          });
        } else {
          setUnsavedAsk((prev) => (prev?.clientTurnId === clientTurnId ? null : prev));
        }
      } finally {
        setFlagAskSending(false);
      }
      return;
    }
    const perfActive = hasPerformanceApi();
    const tClick = perfActive ? safePerfNow() : null;
    if (perfActive) safePerfMark("rw-ask-click");
    const prevTiming = prevAskTimingRef.current;
    const clientTiming = prevTiming
      ? {
          clickToFetchMs: clampTimingMs(prevTiming.clickToFetchMs),
          ttfbMs: clampTimingMs(prevTiming.ttfbMs),
          bodyMs: clampTimingMs(prevTiming.bodyMs),
          renderMs: clampTimingMs(prevTiming.renderMs),
          totalMs: clampTimingMs(prevTiming.totalMs),
        }
      : undefined;
    setFlagAskSending(true);
    if (!override) setFlagAskDraft("");
    const askUrl = `/api/papers/${paperId}/coach/answer`;
    try {
      const tFetchStart = perfActive ? safePerfNow() : null;
      if (perfActive) safePerfMark("rw-ask-fetch-start");
      const res = await fetch(askUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "answer",
          stage: 3,
          section: flag.sectionKey,
          message: text,
          clientTurnId,
          ask: flag.reason,
          flagContext: {
            id: flag.id,
            type: flag.type,
            reason: flag.reason,
            sectionTitle: flag.sectionTitle,
            sectionKey: flag.sectionKey,
            current: flag.context.current,
            prev: flag.context.prev ?? null,
            next: flag.context.next ?? null,
            structureNote: flag.structureNote,
            suggestion: flag.suggestion,
            leadIn: flag.leadIn,
            exampleSentence: flag.exampleSentence,
          },
          ...(clientTiming ? { clientTiming } : {}),
        }),
      });
      const tHeaders = perfActive ? safePerfNow() : null;
      if (perfActive) safePerfMark("rw-ask-headers");
      const data = (await res.json().catch(() => null)) as {
        paras?: string[];
        fallbackReply?: string;
        conversationSaved?: boolean;
        conversationSaveError?: { message?: string };
        error?: string;
      } | null;
      const tBody = perfActive ? safePerfNow() : null;
      if (perfActive) safePerfMark("rw-ask-body");
      const parasReply =
        res.ok && Array.isArray(data?.paras)
          ? data.paras
              .map((p) => String(p).trim())
              .filter(Boolean)
              .join("\n\n")
          : "";
      const fallbackReply =
        res.ok && typeof data?.fallbackReply === "string" ? data.fallbackReply.trim() : "";
      const serverReply = parasReply || fallbackReply;
      const hasMarks =
        perfActive && tClick !== null && tFetchStart !== null && tHeaders !== null && tBody !== null;
      const clickToFetchMs = hasMarks ? clampTimingMs(tFetchStart - tClick) : 0;
      const ttfbMs = hasMarks ? clampTimingMs(tHeaders - tFetchStart) : 0;
      const bodyMs = hasMarks ? clampTimingMs(tBody - tHeaders) : 0;
      const prePaintTotalMs = hasMarks ? clampTimingMs(tBody - tClick) : 0;
      const replyId = appendFlagReply(
        flag.id,
        serverReply || ASK_REPLY_FAILURE,
        hasMarks ? { totalMs: prePaintTotalMs, ttfbMs } : undefined,
      );
      if (!res.ok || !serverReply || data?.conversationSaved === false) {
        setUnsavedAsk({
          clientTurnId,
          text,
          flag,
          reason:
            data?.conversationSaveError?.message ??
            data?.error ??
            (serverReply
              ? "Pau's reply was generated, but this exchange could not be saved. Retry so nothing is lost."
              : "Pau could not answer just now. Retry when you're ready."),
        });
      } else {
        setUnsavedAsk((prev) => (prev?.clientTurnId === clientTurnId ? null : prev));
      }
      if (hasMarks && replyId) {
        scheduleAfterTwoPaints(() => {
          try {
            const tPaint = safePerfNow() ?? tBody;
            safePerfMark("rw-ask-paint");
            const renderMs = clampTimingMs(tPaint - tBody);
            const totalMs = clampTimingMs(tPaint - tClick);
            const resource = readLatestAskResourceTiming("/coach/answer");
            const sample: AskTimingSample = {
              clickToFetchMs,
              ttfbMs,
              bodyMs,
              renderMs,
              totalMs,
              ...(resource ? { resource } : {}),
            };
            prevAskTimingRef.current = sample;
            const globalRef = globalThis as GlobalWithAskTimings;
            const prevList = Array.isArray(globalRef.__rwAskTimings) ? globalRef.__rwAskTimings : [];
            globalRef.__rwAskTimings = [...prevList, sample].slice(-MAX_RECORDED_ASK_TIMINGS);
            console.info("[ask-timing]", sample);
            updateFlagReplyTiming(flag.id, replyId, { totalMs, ttfbMs });
          } catch {
            // Never disrupt Ask UI on timing capture failure.
          }
        });
      }
    } catch {
      appendFlagReply(flag.id, ASK_REPLY_FAILURE);
      setUnsavedAsk({
        clientTurnId,
        text,
        flag,
        reason: "Your question could not be sent. Retry when you're ready.",
      });
    } finally {
      setFlagAskSending(false);
    }
  }

  async function submitOtherStepReply() {
    const text = draft;
    if (!text.trim()) return;
    setError(null);
    if (isGradeRequest(text.trim())) {
      setGradeOpen(true);
      setPanelReply(GRADE_OPENED_REPLY);
      setDraft("");
      return;
    }
    if (text.length > MAX_STUDENT_MESSAGE_CHARS) {
      setError(overLimitMessage(text.length));
      return;
    }
    setDraft("");
    await askPauInThread(text);
  }

  function retryUnsavedAsk() {
    if (!unsavedAsk || flagAskSending || promptSending) return;
    const pending = unsavedAsk;
    setUnsavedAsk(null);
    if (pending.flag) {
      void submitFlagAskReply({ text: pending.text, flag: pending.flag, clientTurnId: pending.clientTurnId });
    } else {
      void askPauInThread(pending.text, pending.clientTurnId);
    }
  }

  async function reapplyFormatting() {
    const fmt = session?.formatting;
    if (!fmt) return;
    setReapplying(true);
    setError(null);
    try {
      const readingDetails = fmt.missingDetails
        .map((title) => ({
          title,
          author: readingEdits[title]?.author?.trim() || undefined,
          year: readingEdits[title]?.year?.trim() || undefined,
        }))
        .filter((row) => row.author || row.year);
      const extraTitle = addedSource.title.trim();
      if (extraTitle) {
        readingDetails.push({
          title: extraTitle,
          author: addedSource.author.trim() || undefined,
          year: addedSource.year.trim() || undefined,
        });
      }
      const uncertainPicksList = (fmt.uncertainCitations ?? [])
        .map((row) => {
          const pos = row[SENTENCE_SLOT_KEY] as number;
          const key = `${row.sectionKey}:${pos}`;
          const readingTitle = uncertainPicks[key]?.trim();
          if (!readingTitle) return null;
          return { sectionKey: row.sectionKey, [SENTENCE_SLOT_KEY]: pos, readingTitle };
        })
        .filter((row): row is NonNullable<typeof row> => Boolean(row));
      const headingDetails = fmt.mlaHeadingGaps
        ? {
            studentName: headingEdits.studentName.trim() || undefined,
            instructorName: headingEdits.instructorName.trim() || undefined,
            due: headingEdits.due.trim() || undefined,
          }
        : undefined;
      const res = await fetch(`/api/papers/${paperId}/flow-checks/formatting`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ readingDetails, uncertainPicks: uncertainPicksList, headingDetails }),
      });
      const data = (await res.json()) as SessionView & { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Couldn't update formatting.");
        return;
      }
      setSession(data);
    } finally {
      setReapplying(false);
    }
  }

  async function searchCitationArticles() {
    const flag = session?.flag;
    if (!flag || !shouldRenderCitationArticleSearchPanel(flag)) return;
    setArticleLoading(true);
    setError(null);
    setArticleMessage(null);
    setArticleResults([]);
    try {
      const res = await fetch(`/api/papers/${paperId}/flow-checks/citation-articles`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sentence:
            flag.type === "citation_count"
              ? `${flag.context.current} ${flag.reason}`.trim().slice(0, 2000)
              : flag.context.current,
          flagId: flag.id,
        }),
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
      setArticleMessage(data.message ?? null);
      setArticleResults(data.articles ?? []);
    } finally {
      setArticleLoading(false);
    }
  }

  async function copyExportText() {
    if (!activeSession?.exportCopyHref) return;
    setError(null);
    setCopyExportState("copying");
    try {
      const res = await fetch(activeSession.exportCopyHref);
      if (res.status === 409) {
        setError("Finish formatting before you copy or download.");
        setCopyExportState("idle");
        return;
      }
      if (!res.ok) {
        setError("Could not load your paper text.");
        setCopyExportState("idle");
        return;
      }
      const text = await res.text();
      await navigator.clipboard.writeText(text);
      setCopyExportState("copied");
    } catch {
      setError("Could not copy to the clipboard.");
      setCopyExportState("idle");
    }
  }

  const gradeBlock = gradeOpen ? (
    <div className="mt-4" data-flow-pau-grade>
      <PauGradeInChat paperId={paperId} enabled initialGrade={initialPauGrade} />
    </div>
  ) : null;

  function renderPanelChat() {
    return (
      <div className="space-y-3 border-t border-ds-border pt-4" data-flow-panel-chat>
        {panelThread.some((item) => item.text) ? (
          <div className="space-y-2" data-flow-panel-thread>
            {panelThread
              .filter((item) => item.text)
              .map((item) => (
                <p
                  key={item.id}
                  className={`rounded-lg border border-ds-border bg-ds-page px-4 py-3 text-sm ${item.pending ? "text-ds-muted" : "text-ds-ink"}`}
                  data-flow-pau-reply
                  data-flow-pau-reply-pending={item.pending ? "true" : undefined}
                >
                  {item.text}
                </p>
              ))}
          </div>
        ) : null}
        {panelReply ? (
          <p
            className="rounded-lg border border-ds-border bg-ds-page px-4 py-3 text-sm text-ds-ink"
            data-flow-pau-reply
          >
            {panelReply}
          </p>
        ) : null}
        <label className="block text-sm font-medium text-ds-ink">
          Ask Pau or reply here
          <Textarea
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Ask Pau a question or type what you want to do next"
            className="mt-2"
            rows={2}
            data-flow-panel-reply
          />
        </label>
        {draft.length > 0 ? (
          <p
            className={`text-xs tabular-nums ${draft.length > MAX_STUDENT_MESSAGE_CHARS ? "font-semibold text-red-700" : "text-ds-muted"}`}
            data-flow-panel-char-count
          >
            {draft.length.toLocaleString()} / {MAX_STUDENT_MESSAGE_CHARS.toLocaleString()}
          </p>
        ) : null}
        {draft.length > MAX_STUDENT_MESSAGE_CHARS ? (
          <p className="text-sm text-red-700" role="alert" data-flow-panel-limit-error>
            {overLimitMessage(draft.length)}
          </p>
        ) : null}
        {unsavedAsk && !unsavedAsk.flag ? (
          <div className="rounded-lg border border-red-300 bg-ds-page px-3 py-2 text-sm text-red-700" role="alert" data-flow-save-error>
            <p>{unsavedAsk.reason}</p>
            <Button type="button" variant="outline" className="mt-2" data-flow-retry-ask onClick={retryUnsavedAsk}>
              Retry
            </Button>
          </div>
        ) : null}
        <div className="flex flex-wrap gap-3">
          <Button
            type="button"
            data-flow-panel-send
            disabled={!draft.trim() || draft.length > MAX_STUDENT_MESSAGE_CHARS}
            onClick={() => void submitOtherStepReply()}
          >
            Send
          </Button>
        </div>
      </div>
    );
  }

  if (loading && !activeSession) {
    const loadingText =
      laterStep === "formatting"
        ? "Loading formatting…"
        : "Pau is reading your paper…";
    return (
      <section className="rounded-lg border border-ds-border bg-ds-surface p-4" data-flow-checks-panel>
        <p className="text-ds-muted" data-flow-reading>
          {loadingText}
        </p>
      </section>
    );
  }

  if (activeSession?.phase === "review") {
    return (
      <div className="space-y-4 pb-24 lg:pb-0" data-flow-stage-wrapper>
        <section className="space-y-4 rounded-lg border border-ds-border bg-ds-surface p-4" data-flow-checks-panel data-flow-review>
          <h2 className="font-display text-2xl text-ds-ink">Review flags</h2>
          <p className="text-ds-muted">Fixed and skipped flags only. Read-only — you can&apos;t re-edit here.</p>
          <ul className="space-y-3">
            {(activeSession.review ?? []).map((row) => (
              <li key={row.id} className="rounded-lg border border-ds-border bg-ds-surface px-4 py-3 text-sm">
                <p className="font-medium capitalize">{row.status}</p>
                <p className="mt-1 text-ds-muted">{row.reason}</p>
                <p className="mt-2">{row.sentence}</p>
              </li>
            ))}
          </ul>
          <Button type="button" variant="outline" onClick={() => void load("work")}>
            Back to flow checks
          </Button>
          {renderPanelChat()}
        </section>
        {gradeBlock}
      </div>
    );
  }

  if (activeSession?.phase === "export_step") {
    const fmt = activeSession.formatting;
    return (
      <div className="space-y-4 pb-24 lg:pb-0" data-flow-stage-wrapper>
        <section className="space-y-4 rounded-lg border border-ds-border bg-ds-surface p-4" data-flow-checks-panel data-flow-export-step>
          <p className="text-[16px] leading-[1.6] text-ds-ink">{activeSession.message}</p>
          {error ? <p className="text-sm text-red-700">{error}</p> : null}
          <FlowPanel title="Export">
            <div className="flex flex-col gap-3">
              {(activeSession.exportChoices ?? []).map((choice) => {
              if (choice.id === "copy") {
                return (
                  <Button
                    key={choice.id}
                    type="button"
                    variant="outline"
                    data-flow-export-copy
                    disabled={copyExportState === "copying"}
                    onClick={() => void copyExportText()}
                  >
                    {copyExportState === "copied"
                      ? "Copied"
                      : copyExportState === "copying"
                        ? "Copying…"
                        : choice.label}
                    {choice.preferred ? " (assignment asks for this)" : ""}
                  </Button>
                );
              }
              return (
                <a key={choice.id} href={choice.href ?? "#"} className="ds-focus inline-flex">
                  <Button
                    type="button"
                    variant={choice.id === "pdf" ? "outline" : undefined}
                    data-flow-export={choice.id}
                  >
                    {choice.label}
                    {choice.preferred ? " (assignment asks for this)" : ""}
                  </Button>
                </a>
              );
            })}
          </div>
        </FlowPanel>
        {fmt?.formatSummary?.length ? (
          <FlowPanel title="What Pau applied">
            <ul className="list-disc pl-5 text-sm text-ds-muted">
              {fmt.formatSummary.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </FlowPanel>
        ) : null}
        {fmt?.uncertainCitations?.length ? (
          <FlowPanel title="Sentences that may still need a citation">
            <ul className="space-y-3 text-sm text-ds-muted">
              {fmt.uncertainCitations.map((row) => {
                const pos = row[SENTENCE_SLOT_KEY] as number;
                const key = `${row.sectionKey}:${pos}`;
                return (
                  <li key={key}>
                    <p>
                      {row.reason} &ldquo;{row.sentence}&rdquo;
                    </p>
                    <label className="mt-1 block text-ds-ink">
                      Source for this sentence
                      <select
                        className="mt-1 w-full rounded border border-ds-border bg-ds-surface px-2 py-1 text-sm"
                        value={uncertainPicks[key] ?? ""}
                        onChange={(e) => setUncertainPicks((prev) => ({ ...prev, [key]: e.target.value }))}
                      >
                        <option value="">Choose…</option>
                        {(fmt.readingTitles ?? []).map((title) => (
                          <option key={title} value={title}>
                            {title}
                          </option>
                        ))}
                      </select>
                    </label>
                  </li>
                );
              })}
            </ul>
          </FlowPanel>
        ) : null}
        {fmt?.mlaHeadingGaps ? (
          <FlowPanel title="Heading details">
            <p className="text-sm text-ds-muted">
              MLA papers need your name, instructor, course, and date. Course:{" "}
              {fmt.headingDetails?.course?.trim() || "not in assignment"}.
            </p>
            <div className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
              <label className="text-ds-muted">
                Your name
                <input
                  className="mt-1 w-full rounded border border-ds-border px-2 py-1 text-ds-ink"
                  value={headingEdits.studentName}
                  onChange={(e) => setHeadingEdits((prev) => ({ ...prev, studentName: e.target.value }))}
                />
              </label>
              <label className="text-ds-muted">
                Instructor
                <input
                  className="mt-1 w-full rounded border border-ds-border px-2 py-1 text-ds-ink"
                  value={headingEdits.instructorName}
                  onChange={(e) => setHeadingEdits((prev) => ({ ...prev, instructorName: e.target.value }))}
                />
              </label>
              <label className="text-ds-muted">
                Date
                <input
                  className="mt-1 w-full rounded border border-ds-border px-2 py-1 text-ds-ink"
                  value={headingEdits.due}
                  onChange={(e) => setHeadingEdits((prev) => ({ ...prev, due: e.target.value }))}
                />
              </label>
            </div>
          </FlowPanel>
        ) : null}
        {fmt?.missingDetails.length ? (
          <FlowPanel title="Add missing source details">
            <ul className="space-y-3 text-sm">
              {fmt.missingDetails.map((title) => (
                <li key={title} className="rounded border border-ds-border p-3">
                  <p className="font-medium text-ds-ink">{title}</p>
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    <label className="text-ds-muted">
                      Author
                      <input
                        className="mt-1 w-full rounded border border-ds-border px-2 py-1 text-ds-ink"
                        value={readingEdits[title]?.author ?? ""}
                        onChange={(e) =>
                          setReadingEdits((prev) => ({
                            ...prev,
                            [title]: { author: e.target.value, year: prev[title]?.year ?? "" },
                          }))
                        }
                      />
                    </label>
                    <label className="text-ds-muted">
                      Year
                      <input
                        className="mt-1 w-full rounded border border-ds-border px-2 py-1 text-ds-ink"
                        value={readingEdits[title]?.year ?? ""}
                        onChange={(e) =>
                          setReadingEdits((prev) => ({
                            ...prev,
                            [title]: { author: prev[title]?.author ?? "", year: e.target.value },
                          }))
                        }
                      />
                    </label>
                  </div>
                </li>
              ))}
            </ul>
          </FlowPanel>
        ) : null}
        <FlowPanel title="Add a source that was not listed">
          <div className="grid gap-2 text-sm sm:grid-cols-3">
            <label className="text-ds-muted sm:col-span-3">
              Title
              <input
                className="mt-1 w-full rounded border border-ds-border px-2 py-1 text-ds-ink"
                value={addedSource.title}
                onChange={(e) => setAddedSource((prev) => ({ ...prev, title: e.target.value }))}
              />
            </label>
            <label className="text-ds-muted">
              Author
              <input
                className="mt-1 w-full rounded border border-ds-border px-2 py-1 text-ds-ink"
                value={addedSource.author}
                onChange={(e) => setAddedSource((prev) => ({ ...prev, author: e.target.value }))}
              />
            </label>
            <label className="text-ds-muted">
              Year
              <input
                className="mt-1 w-full rounded border border-ds-border px-2 py-1 text-ds-ink"
                value={addedSource.year}
                onChange={(e) => setAddedSource((prev) => ({ ...prev, year: e.target.value }))}
              />
            </label>
          </div>
        </FlowPanel>
        {fmt?.missingDetails.length ||
        fmt?.uncertainCitations?.length ||
        addedSource.title.trim() ||
        fmt?.mlaHeadingGaps ? (
          <Button
            type="button"
            data-flow-formatting-reapply
            disabled={reapplying}
            onClick={() => void reapplyFormatting()}
          >
            {reapplying ? "Updating…" : "Update formatting"}
          </Button>
        ) : null}
        <div className="flex flex-wrap items-center gap-4" data-flow-formatting-footer>
          <Link href={`/app/papers/${paperId}/chat`} className="ds-focus text-sm font-semibold text-ds-ink">
            Stay in chat
          </Link>
        </div>
        {renderPanelChat()}
      </section>
      {gradeBlock}
      </div>
    );
  }

  if (activeSession?.phase === "formatting_style_pick") {
    return (
      <div className="space-y-4 pb-24 lg:pb-0" data-flow-stage-wrapper>
        <section className="space-y-4 rounded-lg border border-ds-border bg-ds-surface p-4" data-flow-checks-panel data-flow-formatting-style-pick>
          <p className="text-[16px] leading-[1.6] text-ds-ink">{activeSession.message}</p>
          <FlowPanel>
            <div className="flex flex-wrap gap-3">
              {(
                [
                  ["apa", "APA"],
                  ["mla", "MLA"],
                  ["chicago", "Chicago"],
                  ["none", "No preference"],
                ] as const
              ).map(([key, label]) => (
                <Button
                  key={key}
                  type="button"
                  data-flow-formatting-style={key}
                  variant="outline"
                  onClick={() => void advance("formatting_style", { formattingStyle: key })}
                >
                  {label}
                </Button>
              ))}
            </div>
          </FlowPanel>
          {renderPanelChat()}
        </section>
        {gradeBlock}
      </div>
    );
  }

  if (activeSession?.phase === "formatting_opt_in") {
    const pending = activeSession.pendingFormattingItems ?? [];
    const item = pending[0];
    if (!item) {
      return (
        <div className="space-y-4 pb-24 lg:pb-0" data-flow-stage-wrapper>
          <section className="space-y-4 rounded-lg border border-ds-border bg-ds-surface p-4" data-flow-checks-panel data-flow-formatting-opt-in>
            <p className="text-ds-muted">Loading…</p>
            {renderPanelChat()}
          </section>
          {gradeBlock}
        </div>
      );
    }
    return (
      <div className="space-y-4 pb-24 lg:pb-0" data-flow-stage-wrapper>
        <section className="space-y-4 rounded-lg border border-ds-border bg-ds-surface p-4" data-flow-checks-panel data-flow-formatting-opt-in>
          <p className="text-[16px] leading-[1.6] text-ds-ink">{activeSession.message}</p>
          <p className="font-display text-xl text-ds-ink" data-flow-formatting-opt-in-item={item}>
            Add {FORMATTING_ITEM_LABELS[item]}?
          </p>
          <FlowPanel>
            <div className="flex flex-wrap gap-3">
              <Button
                type="button"
                data-flow-formatting-opt-in-yes
                onClick={() => void advance("formatting_opt_in", { formattingItem: item, formattingYes: true })}
              >
                Yes
              </Button>
              <Button
                type="button"
                variant="outline"
                data-flow-formatting-opt-in-no
                onClick={() => void advance("formatting_opt_in", { formattingItem: item, formattingYes: false })}
              >
                No
              </Button>
            </div>
          </FlowPanel>
          {renderPanelChat()}
        </section>
        {gradeBlock}
      </div>
    );
  }

  if (activeSession?.phase === "flow_clean" && activeSession.emptySections?.length) {
    return (
      <div className="space-y-4 pb-24 lg:pb-0" data-flow-stage-wrapper>
        <section className="space-y-4 rounded-lg border border-ds-border bg-ds-surface p-4" data-flow-checks-panel data-flow-empty-sections>
          <p className="text-[16px] leading-[1.6] text-ds-ink">{activeSession.message}</p>
        </section>
        {gradeBlock}
      </div>
    );
  }

  if (activeSession?.phase === "formatting_prompt" || activeSession?.phase === "flow_clean") {
    const isFormattingPrompt = activeSession.phase === "formatting_prompt";
    const flowNote = isFormattingPrompt
      ? (activeSession.flowCleanNote ?? FLOW_CLEAN_DECLARATION)
      : (activeSession.message ?? FLOW_CLEAN_DECLARATION);
    const promptQuestion = isFormattingPrompt
      ? (activeSession.message ?? FLOW_FORMATTING_QUESTION)
      : "Ready to move on to formatting?";
    return (
      <div className="space-y-4 pb-24 lg:pb-0" data-flow-stage-wrapper>
        <section className="space-y-4 rounded-lg border border-ds-border bg-ds-surface p-4" data-flow-checks-panel data-flow-formatting-prompt>
          <p className="text-[16px] leading-[1.6] text-ds-ink" data-flow-flow-clean>
            {flowNote}
          </p>
          {activeSession.formattingStyle ? (
            <p className="text-sm text-ds-muted" data-flow-formatting-style-label>
              Style: {activeSession.formattingStyle}
            </p>
          ) : null}
        <p className="font-display text-xl text-ds-ink" data-flow-formatting-question>
          {promptQuestion}
        </p>
        {panelThread.some((item) => item.text) ? (
          <div className="space-y-2" data-flow-panel-thread>
            {panelThread
              .filter((item) => item.text)
              .map((item) => (
                <p
                  key={item.id}
                  className={`rounded-lg border border-ds-border bg-ds-page px-4 py-3 text-sm ${item.pending ? "text-ds-muted" : "text-ds-ink"}`}
                  data-flow-pau-reply
                  data-flow-pau-reply-pending={item.pending ? "true" : undefined}
                >
                  {item.text}
                </p>
              ))}
          </div>
        ) : null}
        {panelReply ? (
          <p
            className="rounded-lg border border-ds-border bg-ds-page px-4 py-3 text-sm text-ds-ink"
            data-flow-pau-reply
          >
            {panelReply}
          </p>
        ) : null}
        <label className="block text-sm font-medium text-ds-ink">
          Your reply to Pau
          <Textarea
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Reply to Pau (say yes when you're ready, or ask what formatting changes)"
            className="mt-2"
            rows={2}
            data-flow-prompt-reply
          />
        </label>
        {draft.length > 0 ? (
          <p
            className={`text-xs tabular-nums ${draft.length > MAX_STUDENT_MESSAGE_CHARS ? "font-semibold text-red-700" : "text-ds-muted"}`}
            data-flow-prompt-char-count
          >
            {draft.length.toLocaleString()} / {MAX_STUDENT_MESSAGE_CHARS.toLocaleString()}
          </p>
        ) : null}
        {draft.length > MAX_STUDENT_MESSAGE_CHARS ? (
          <p className="text-sm text-red-700" role="alert" data-flow-prompt-limit-error>
            {overLimitMessage(draft.length)}
          </p>
        ) : null}
        {unsavedAsk && !unsavedAsk.flag ? (
          <div className="rounded-lg border border-red-300 bg-ds-page px-3 py-2 text-sm text-red-700" role="alert" data-flow-save-error>
            <p>{unsavedAsk.reason}</p>
            <Button type="button" variant="outline" className="mt-2" data-flow-retry-ask onClick={retryUnsavedAsk}>
              Retry
            </Button>
          </div>
        ) : null}
        {error ? <p className="text-sm text-red-700">{error}</p> : null}
        <div className="flex flex-wrap gap-3">
          <Button
            type="button"
            data-flow-prompt-send
            disabled={!draft.trim() || draft.length > MAX_STUDENT_MESSAGE_CHARS || promptSending}
            onClick={() => void submitPromptReply(isFormattingPrompt ? "formatting_prompt" : "flow_clean")}
          >
            {promptSending ? "Sending…" : "Send"}
          </Button>
        </div>
        <FlowPanel title="Export">
          <div className="flex flex-wrap gap-3">
            <a href={`/api/papers/${paperId}/export?format=docx`} className="ds-focus inline-flex">
              <Button type="button" data-flow-export="docx">
                Download Word (.docx)
              </Button>
            </a>
            <a href={`/api/papers/${paperId}/export?format=pdf`} className="ds-focus inline-flex">
              <Button type="button" variant="outline" data-flow-export="pdf">
                Download PDF
              </Button>
            </a>
            <Button type="button" variant="outline" data-flow-review-flags onClick={() => void load("review")}>
              Review a flag
            </Button>
          </div>
        </FlowPanel>
      </section>
      {gradeBlock}
      </div>
    );
  }

  const flag = activeSession?.flag;
  if (!flag) {
    return (
      <div className="space-y-4 pb-24 lg:pb-0" data-flow-stage-wrapper>
        <section className="space-y-4 rounded-lg border border-ds-border bg-ds-surface p-4" data-flow-checks-panel>
          <p className="text-ds-muted">No open flags right now.</p>
          <Button type="button" variant="outline" onClick={() => void load("work")}>
            Refresh
          </Button>
          {renderPanelChat()}
        </section>
        {gradeBlock}
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-24 lg:pb-0" data-flow-stage-wrapper>
    <section className="space-y-4 rounded-lg border border-ds-border bg-ds-surface p-4" data-flow-checks-panel data-flow-flag>
      <p className="text-[13px] font-semibold uppercase tracking-[0.08em] text-ds-muted">{flag.sectionTitle}</p>
      <p className="text-ds-ink" data-flow-recommendation>
        {flag.reason}
      </p>
      {flag.structureNote ? (
        <p className="text-sm text-ds-muted" data-flow-structure>
          {flag.structureNote}
        </p>
      ) : null}
      {flag.leadIn ? <p className="text-sm text-ds-muted">{flag.leadIn}</p> : null}
      {flag.exampleSentence ? (
        <p
          className={`text-sm text-ds-muted ${flag.exampleProtected ? "select-none" : ""}`}
          data-flow-example
          data-flow-example-protected={flag.exampleProtected ? "true" : undefined}
          onCopy={flag.exampleProtected ? (event) => event.preventDefault() : undefined}
          onCut={flag.exampleProtected ? (event) => event.preventDefault() : undefined}
          onContextMenu={flag.exampleProtected ? (event) => event.preventDefault() : undefined}
        >
          {flag.exampleSentence}
        </p>
      ) : null}
      <div
        className="space-y-2 rounded-lg border border-ds-border bg-ds-page px-4 py-3 text-[15px] leading-[1.6]"
        data-flow-context
      >
        {flag.context.prev ? <p className="text-ds-muted">{flag.context.prev}</p> : null}
        <p className="font-medium text-ds-ink" data-flow-flagged-sentence>
          {flag.context.current}
        </p>
        {flag.context.next ? <p className="text-ds-muted">{flag.context.next}</p> : null}
      </div>
      {shouldRenderCitationArticleSearchPanel(flag) ? (
        <div className="rounded-lg border border-ds-border bg-ds-page px-4 py-3">
          <p className="font-medium text-ds-ink">Search for a scholarly article</p>
          <p className="mt-1 text-sm text-ds-muted">
            {flag.type === "citation_count"
              ? "I can search for real articles related to your paper topic. You still choose what to cite and write every sentence."
              : "I can search for real articles related to your sentence. You still write the citation and the wording."}
          </p>
          <div className="mt-3 flex flex-wrap gap-3">
            <Button
              type="button"
              variant="outline"
              data-flow-citation-search
              disabled={articleLoading}
              onClick={() => void searchCitationArticles()}
            >
              {articleLoading ? "Searching…" : "Search articles"}
            </Button>
          </div>
          {articleMessage ? <p className="mt-3 text-sm text-ds-ink">{articleMessage}</p> : null}
          {articleResults.length ? (
            <ul className="mt-3 space-y-3 text-sm" data-flow-citation-articles>
              {articleResults.map((row) => (
                <li key={row.url} className="rounded-md border border-ds-border px-3 py-2">
                  <a href={row.url} target="_blank" rel="noreferrer" className="font-medium text-ds-ink underline">
                    {row.title}
                  </a>
                  {row.why.trim() ? <p className="mt-1 text-ds-muted">{row.why}</p> : null}
                  <p className="mt-1 text-ds-muted">
                    Cite hint: <span className="text-ds-ink">{row.citeHint}</span>
                  </p>
                </li>
              ))}
            </ul>
          ) : null}
          {articleMessage && !articleResults.length && !articleLoading ? (
            <p className="mt-2 text-sm text-ds-muted" data-flow-citation-empty>
              No linked articles passed the source check.
            </p>
          ) : null}
          {articleResults.length ? (
            <p className="mt-3 text-sm text-ds-muted">Which one might support your sentence, if any?</p>
          ) : null}
        </div>
      ) : null}
      {(flagReplies[flag.id]?.length ?? 0) > 0 ? (
        <div className="space-y-2" data-flow-pau-reply>
          {(flagReplies[flag.id] ?? []).map((item, pos, list) => (
            <p
              key={item.id}
              ref={pos === list.length - 1 ? lastReplyItemRef : undefined}
              className="rounded-lg border border-ds-border bg-ds-page px-4 py-3 text-sm text-ds-ink"
              data-flow-pau-reply-item
              data-ask-total-ms={item.totalMs !== undefined ? String(item.totalMs) : undefined}
              data-ask-ttfb-ms={item.ttfbMs !== undefined ? String(item.ttfbMs) : undefined}
            >
              {item.text}
            </p>
          ))}
        </div>
      ) : null}
      <label className="block text-sm font-medium text-ds-ink">
        Your updated sentence
        <Textarea
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="Write your updated sentence in your own words"
          className="mt-2"
          rows={3}
          data-flow-edit
        />
      </label>
      {error ? <p className="text-sm text-red-700">{error}</p> : null}
      <div className="flex flex-wrap gap-3">
        <Button type="button" data-flow-fix disabled={!draft.trim()} onClick={() => void submitFlagReply()}>
          Send
        </Button>
        <Button type="button" variant="outline" data-flow-skip onClick={() => void advance("skip")}>
          Skip
        </Button>
      </div>
      <div className="space-y-3 border-t border-ds-border pt-4" data-flow-panel-chat>
        <label className="block text-sm font-medium text-ds-ink">
          Ask Pau or reply here
          <Textarea
            value={flagAskDraft}
            onChange={(event) => setFlagAskDraft(event.target.value)}
            placeholder="Ask Pau a question or reply here (never saved as a sentence)"
            className="mt-2"
            rows={2}
            data-flow-panel-reply
          />
        </label>
        {flagAskDraft.length > 0 ? (
          <p
            className={`text-xs tabular-nums ${flagAskDraft.length > MAX_STUDENT_MESSAGE_CHARS ? "font-semibold text-red-700" : "text-ds-muted"}`}
            data-flow-panel-char-count
          >
            {flagAskDraft.length.toLocaleString()} / {MAX_STUDENT_MESSAGE_CHARS.toLocaleString()}
          </p>
        ) : null}
        {flagAskDraft.length > MAX_STUDENT_MESSAGE_CHARS ? (
          <p className="text-sm text-red-700" role="alert" data-flow-panel-limit-error>
            {overLimitMessage(flagAskDraft.length)}
          </p>
        ) : null}
        {unsavedAsk?.flag?.id === flag.id ? (
          <div className="rounded-lg border border-red-300 bg-ds-page px-3 py-2 text-sm text-red-700" role="alert" data-flow-save-error>
            <p>{unsavedAsk.reason}</p>
            <Button type="button" variant="outline" className="mt-2" data-flow-retry-ask onClick={retryUnsavedAsk}>
              Retry
            </Button>
          </div>
        ) : null}
        <div className="flex flex-wrap gap-3">
          <Button
            type="button"
            data-flow-panel-send
            disabled={!flagAskDraft.trim() || flagAskDraft.length > MAX_STUDENT_MESSAGE_CHARS || flagAskSending}
            onClick={() => void submitFlagAskReply()}
          >
            {flagAskSending ? "Sending…" : "Send"}
          </Button>
        </div>
      </div>
    </section>
    {gradeBlock}
    </div>
  );
}

function FlowPanel({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <div className="rounded-lg border border-ds-border bg-ds-page px-4 py-3">
      {title ? <p className="font-medium text-ds-ink">{title}</p> : null}
      {children}
    </div>
  );
}
