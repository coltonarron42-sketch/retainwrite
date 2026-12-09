"use client";

import { friendlyStatus } from "@/lib/stage1/reading-status";
import { namedWorksFrom } from "@/lib/stage1/readings";
import { inlineLabel } from "@/lib/stage1/reading-label";
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { DsButton } from "@/components/ui/ds-button";
import { fetchWithTimeout } from "@/lib/net/fetch-timeout";
import { extractFileText } from "@/lib/assignment/client-extract";
import { markFieldConfirmed } from "@/lib/assignment/confirm";
import { namedSectionsForCard, sessionForNamedTitles, utteranceNamesSections } from "@/lib/coaching/named-session";
import { namedSectionsAck, plansFromStudentSections } from "@/lib/coaching/namedSections";
import { isReadBackLine, withReadBackTurn } from "@/lib/coaching/chat-log";
import { persistField } from "@/lib/papers/persist";
import { assignmentSections } from "@/lib/stage1/assignment-sections";
import { dsCaption } from "@/lib/ds/classes";
import { AssignmentSummaryCard } from "@/components/stages/stage1/assignment-summary-card";
import { BEGIN_COACHING } from "@/lib/stage1/chat-copy";
import {
  ComposerDock,
  PauPauAvatar,
  PauPauGroup,
  ScrollToNewest,
  StudentBubble,
} from "@/components/stages/stage1/chat-bubbles";
import { ChatComposer } from "@/components/stages/stage1/chat-composer";
import { ReplayButton, SpeakNew } from "@/components/stages/stage1/voice";
import { extractedField, type AssignmentRequirements, type ProvidedReading } from "@/lib/assignment/schema";
import { decisionQuestion, looksLikePastedReading, pastedReadingParas, mayNeedLookup, parseStance, summaryParas, withoutDarkWeb, type MaterialSummary, type ReadbackPlain } from "@/lib/stage1/paper-context";
import {
  COACH_NAME,
  PAU_PAU_ASK_TEXT,
  askWasMade,
  sourcesAskText,
  pauPauNextAsk,
  readBackParas,
  reconfirmParas,
  type PauPauAsk,
} from "@/lib/stage1/pau-pau";
import {
  appendStudentNote,
  applyConfirmUpdates,
  isQuickConfirm,
  linkIn,
  type ConfirmResult,
  type ConfirmTurn,
  clarifyingAsk,
  rulesClassify,
} from "@/lib/stage1/confirm-reply";
import { messageHasSourceCue, readingsFromSourcesMessage, readingsMentionedInStudentText } from "@/lib/stage1/source-capture";
import {
  applySourceCheckTitlesToReadings,
  pickStrongerIntakeSourceCheckEntry,
} from "@/lib/intake/reading-source-check-sync";
import { titleFromGenericSourceUpload } from "@/lib/stage1/generic-source-upload-title";
import { normalizeIntakeSourceUrl } from "@/lib/intake/source-text-storage";
import { mergeProvidedReadings } from "@/lib/stage1/reading-merge";
import { IntakeSourcePdfUploads } from "@/components/stages/stage1/intake-source-pdf-uploads";
import { intakeSourceCheckBusyLine, intakeSourceChecksNeedingPdf } from "@/lib/intake/source-check-copy";
import type { IntakeSourceCheckEntry } from "@/lib/intake/source-check-types";
import {
  INTAKE_SOURCE_PDF_MAX_BYTES,
  INTAKE_SOURCE_PDF_TOO_LARGE_LINE,
} from "@/lib/intake/source-check-upload";

async function fileBase64(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

type Props = {
  paperId: string;
  requirements: AssignmentRequirements;
  onChange: (next: AssignmentRequirements) => void;
  /** Saves the confirmed card and moves on (new papers: completes Stage 1). */
  onConfirm: () => void;
  /** Button on the summary. New papers use "Begin coaching"; older papers keep the default. */
  confirmLabel?: string;
  onStartOver: () => void;
  confirming: boolean;
  error: string | null;
  /** The conversation about the read-back, saved so a reload shows the same thing. */
  turns: ConfirmTurn[];
  onTurns: (next: ConfirmTurn[]) => void;
  /** The assignment sheet text, so Pau can answer questions about it. */
  sheetText?: string;
  /** The welcome-back line on a return (rendered after her latest turn). */
  welcome?: ReactNode;
  /** PC-28: on a return, Pau's one opener, shown first. */
  opener?: ReactNode;
  /** PC-28: turns before this index were on screen before the return: hidden (her latest turn always shows). */
  hideBefore?: number;
  /** Grok Voice: spoken replies go through the same path as typed ones. */
  sendRef?: { current: ((text: string) => Promise<void>) | null };
  /** Grok Voice controls in the composer, and this call's live turns. */
  realtimeSlot?: ReactNode;
  live?: ReactNode;
  /** On a Grok Voice call she speaks through the call only (no old text-to-speech). */
  oldVoiceOff?: boolean;
  /** The paper context after a save here (a stated stance, the material shown), so the chat after the confirm is current. */
  onBrief?: (view: Record<string, unknown>) => void;
  /** The material catch-up with its buttons (QA 9:37 AM), shown under the reply that taught it. */
  materialSlot?: ReactNode;
  /** Confirmed student words to drop into the reply box. Editable; not sent. */
  insertText?: string | null;
  onInserted?: () => void;
};

export { PauPauAvatar };

/** Asks the student already declined or answered, from the saved conversation. */
export function dismissedFromTurns(turns: ConfirmTurn[]): Set<PauPauAsk> {
  const out = new Set<PauPauAsk>();
  for (const t of turns) if (t.role === "pau" && t.skip) out.add(t.skip);
  return out;
}

/**
 * After the read: Pau says back what it understood in ONE reply and the
 * student answers in the same chat box (PLAN.md 9). "Looks good" confirms;
 * a question gets an answer; a correction updates the card and Pau
 * re-confirms. Nothing moves on from an unclear reply.
 */
export function PauPauConfirm({
  paperId,
  requirements,
  onChange,
  onConfirm,
  confirmLabel = "Looks right, let's start",
  onStartOver,
  confirming,
  error,
  turns,
  onTurns,
  sheetText,
  welcome,
  opener,
  hideBefore = 0,
  sendRef,
  realtimeSlot,
  live,
  oldVoiceOff = false,
  onBrief,
  materialSlot,
  insertText,
  onInserted,
}: Props) {
  const materialShownRef = useRef(false);
  const [draft, setDraft] = useState("");
  const [namedTitles, setNamedTitles] = useState<string[]>([]);
  const [pasteHeld, setPasteHeld] = useState(false);
  useEffect(() => {
    if (!insertText) return;
    setDraft(insertText);
    onInserted?.();
  }, [insertText, onInserted]);
  const [replying, setReplying] = useState(false);
  const [replyStatus, setReplyStatus] = useState("Thinking…");
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const [intakeSourceChecks, setIntakeSourceChecks] = useState<IntakeSourceCheckEntry[]>([]);

  function mergeIntakeSourceChecks(entries: IntakeSourceCheckEntry[]) {
    if (!entries.length) return;
    setIntakeSourceChecks((prev) => {
      const byUrl = new Map(prev.map((row) => [normalizeIntakeSourceUrl(row.url), row]));
      for (const row of entries) {
        const url = normalizeIntakeSourceUrl(row.url);
        byUrl.set(url, pickStrongerIntakeSourceCheckEntry(byUrl.get(url), { ...row, url }));
      }
      return [...byUrl.values()];
    });
  }

  async function refetchIntakeSourceChecks() {
    const data = (await fetch(`/api/papers/${paperId}/assignment/readings`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "list_checks" }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .catch(() => null)) as { checks?: IntakeSourceCheckEntry[] } | null;
    if (data && Array.isArray(data.checks)) mergeIntakeSourceChecks(data.checks);
  }

  useEffect(() => {
    void refetchIntakeSourceChecks();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paperId]);
  const turnsRef = useRef(turns);
  const reqRef = useRef(requirements);
  /** The material lookup, started the moment a message may need it (QA 7:02 AM latency). */
  const summaryEarly = useRef<Promise<unknown> | null>(null);
  useEffect(() => {
    turnsRef.current = turns;
  }, [turns]);
  useEffect(() => {
    reqRef.current = requirements;
  }, [requirements]);

  // The names were saved on loop_session. The card reads them again after a reload.
  useEffect(() => {
    let cancelled = false;
    void fetch(`/api/papers/${paperId}/autosave`, { cache: "no-store" })
      .then(async (res) => (res.ok ? res.json() : null))
      .then((data: { drafts?: { fieldKey: string; text: string }[]; session?: unknown } | null) => {
        if (cancelled) return;
        const fromDrafts = data?.drafts?.find((row) => row.fieldKey === "loop_session")?.text ?? null;
        const titles = namedSectionsForCard({
          sheetText: sheetText ?? "",
          structural: reqRef.current.structuralRequirements?.value ?? null,
          sessionJson: fromDrafts ?? (data?.session ? JSON.stringify(data.session) : null),
        });
        if (!titles.length) return;
        setNamedTitles((current) => (current.length ? current : titles));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [paperId, sheetText]);

  useEffect(() => {
    if (!sendRef) return;
    sendRef.current = (text: string) => sendReply(text);
    return () => {
      sendRef.current = null;
    };
  });

  const dismissed = useMemo(() => dismissedFromTurns(turns), [turns]);
  const ask = pauPauNextAsk(requirements, dismissed, sheetText ?? "");

  // North star (Colton t161u): the plain-words read-back (what's asked, what a strong
  // answer needs, how it's graded). Waits a few seconds for it; the sheet facts otherwise.
  const [plain, setPlain] = useState<ReadbackPlain | null | undefined>(undefined);
  useEffect(() => {
    let done = false;
    const finish = (v: ReadbackPlain | null) => {
      if (done) return;
      done = true;
      setPlain(v);
    };
    const timer = window.setTimeout(() => finish(null), 9_000);
    void fetch(`/api/papers/${paperId}/intake/brief`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "readback" }),
    })
      .then(async (res) => (res.ok ? ((await res.json()) as { readback?: ReadbackPlain | null }) : null))
      .then((data) => finish(data?.readback ?? null))
      .catch(() => finish(null))
      .finally(() => window.clearTimeout(timer));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The read-back leads the thread. A "looks good" that arrived first stays after it.
  useEffect(() => {
    if (plain === undefined) return;
    const paras = readBackParas(reqRef.current, {
      pendingAsk: confirmLabel === BEGIN_COACHING && ask === "sources" ? null : ask,
      seed: paperId,
      plain,
      sheetText,
    });
    const next = withReadBackTurn(turnsRef.current, paras);
    if (next === turnsRef.current) return;
    turnsRef.current = next;
    onTurns(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plain]);

  function push(...more: ConfirmTurn[]) {
    const next = [...turnsRef.current, ...more];
    turnsRef.current = next;
    onTurns(next);
  }

  async function persistReadingsList(list: ProvidedReading[]): Promise<string[]> {
    const req = reqRef.current;
    const field = markFieldConfirmed(req.providedReadings, { value: list });
    const next = { ...req, providedReadings: field, providedSources: field };
    reqRef.current = next;
    onChange(next);
    const data = (await fetch(`/api/papers/${paperId}/assignment/readings`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "save", readings: list }),
    })
      .then((res) => res.json())
      .catch(() => null)) as {
      paras?: string[];
      sourceChecks?: IntakeSourceCheckEntry[];
      readings?: ProvidedReading[];
    } | null;
    if (data?.sourceChecks?.length) mergeIntakeSourceChecks(data.sourceChecks);
    const savedReadings = data?.readings ?? list;
    const byUrl = Object.fromEntries((data?.sourceChecks ?? []).map((row) => [row.url, row]));
    const titled = applySourceCheckTitlesToReadings(savedReadings, byUrl);
    if (JSON.stringify(titled) !== JSON.stringify(reqRef.current.providedReadings.value ?? [])) {
      const readingsField = markFieldConfirmed(reqRef.current.providedReadings, { value: titled });
      const synced = { ...reqRef.current, providedReadings: readingsField, providedSources: readingsField };
      reqRef.current = synced;
      onChange(synced);
    }
    await refetchIntakeSourceChecks();
    return data?.paras ?? [];
  }

  async function addReading(reading: ProvidedReading): Promise<string[]> {
    const req = reqRef.current;
    const list = mergeProvidedReadings(req.providedReadings.value ?? [], [reading]);
    return persistReadingsList(list);
  }

  async function mergeSourcesFromText(text: string) {
    let captured = readingsFromSourcesMessage(text);
    if (!captured.length) captured = readingsMentionedInStudentText(text);
    if (!captured.length) return;
    const req = reqRef.current;
    const list = mergeProvidedReadings(req.providedReadings.value ?? [], captured);
    if (list.length === (req.providedReadings.value ?? []).length) {
      const changed = captured.some((row) => row.author || row.year || row.url);
      if (!changed) return;
    }
    await persistReadingsList(list);
  }

  /** Asks Pau already made once: she doesn't repeat them every turn (the topic is the exception). */
  function askedBefore(): Set<PauPauAsk> {
    const said = turnsRef.current.flatMap((t) => (t.role === "pau" ? t.paras : [])).join(" ");
    const out = new Set<PauPauAsk>();
    for (const key of ["sources", "length"] as const) if (askWasMade(said, key)) out.add(key);
    return out;
  }

  /** The next missing thing Pau hasn't asked yet, or null. */
  function nextNewAsk(req: AssignmentRequirements, after: Set<PauPauAsk>): PauPauAsk | null {
    const next = pauPauNextAsk(req, new Set([...after, ...askedBefore()]), sheetText ?? "");
    return next;
  }

  /** What to ask after this reply: the next missing thing, else "does it look right?". */
  function followUp(after: Set<PauPauAsk>): string {
    const next = nextNewAsk(reqRef.current, after);
    if (next === "sources") return sourcesAskText(namedWorksFrom(reqRef.current, sheetText ?? ""));
    return next ? PAU_PAU_ASK_TEXT[next] : "Anything else, or does the rest look right?";
  }

  // QA 9:37 AM: one send at a time, even for two taps in the same tick (idempotent).
  const sendLock = useRef(false);
  async function sendReply(spoken?: string) {
    if (sendLock.current) return;
    sendLock.current = true;
    try {
      await sendReplyNow(spoken);
    } finally {
      sendLock.current = false;
    }
  }

  async function sendReplyNow(spoken?: string) {
    const text = (spoken ?? draft).replace(/\s+$/, "");
    if (!text.trim() || replying || confirming) return;
    if (spoken === undefined) setDraft("");
    // The ask Pau is actually waiting on: only if her last reply ended with it
    // (sources/length are asked once; after that she's asking "does it look right?").
    const lastPau = [...turnsRef.current].reverse().find((t) => t.role === "pau");
    const liveAsk: PauPauAsk | null =
      ask === "topic" || (ask && lastPau?.role === "pau" && askWasMade(lastPau.paras.at(-1) ?? "", ask)) ? ask : null;
    push({ role: "student", text });
    const currentAsk = ask;

    // Plain "looks good" stays on this card so Paste can be used. The button moves on.
    if (isQuickConfirm(text)) {
      if (currentAsk === "topic") {
        push({ role: "pau", paras: ["Before we start I need the topic.", PAU_PAU_ASK_TEXT.topic] });
        return;
      }
      setPasteHeld(true);
      return;
    }
    setPasteHeld(false);

    if (messageHasSourceCue(text) && readingsFromSourcesMessage(text).length >= 1) {
      await mergeSourcesFromText(text);
    }

    // The sheet named no sections. A list they type is saved on the session, not on the card.
    const sheetNamed = assignmentSections({
      sheetText: sheetText ?? "",
      structuralRequirements: reqRef.current.structuralRequirements?.value ?? null,
    });
    const namedPlans = sheetNamed.length ? [] : plansFromStudentSections(text);
    if (
      !(messageHasSourceCue(text) && readingsFromSourcesMessage(text).length >= 1) &&
      utteranceNamesSections(text, namedPlans.map((plan) => plan.title))
    ) {
      const titles = namedPlans.map((plan) => plan.title);
      const next = sessionForNamedTitles({ assignmentText: sheetText ?? "", titles, utterance: text });
      const ok = await persistField(paperId, {
        fieldKey: "loop_session",
        text: JSON.stringify(next),
        submitted: true,
        session: next,
        resume: { stage: 1, sectionKey: next.sections[0]?.key ?? null, screen: "card" },
      });
      if (!ok) {
        if (spoken === undefined) setDraft(text);
        push({ role: "pau", paras: ["Couldn't save those section names. They're still here."] });
        return;
      }
      push({ role: "pau", paras: [namedSectionsAck(titles)] });
      setNamedTitles(titles);
      onChange({ ...reqRef.current, structuralRequirements: extractedField(titles, 0.9, text) });
      return;
    }

    setReplying(true);
    // A long paste here is material (QA 8:31 AM walk B): saved and summarized, never parsed as a pick.
    if (looksLikePastedReading(text)) {
      setReplyStatus("Reading it now…");
      try {
        const v = (await briefPost({ action: "reading", title: "Pasted reading", text: text.slice(0, 200_000) })) as { summaries?: MaterialSummary[]; summary?: MaterialSummary | null } | null;
        const s0 = v?.summaries?.find((x) => x.title === "Pasted reading") ?? [...(v?.summaries ?? [])].reverse().find((x) => x.kind === "reading") ?? null;
        if (s0) void briefPost({ action: "material_shown" });
        push({
          role: "pau",
          paras: pastedReadingParas({ title: "Pasted reading", summary: s0, text, tail: "What do you make of it, in your own words? And tell me if the rest of the read-back looks right." }),
        });
      } finally {
        setReplying(false);
        setReplyStatus("Thinking…");
      }
      return;
    }
    // QA 7:02 AM: "Digging it up…" shows at send time, and the lookup starts now, in parallel
    // with the classify call, instead of ~8 s later.
    if (mayNeedLookup(text)) {
      setReplyStatus("Digging it up…");
      summaryEarly.current ??= briefPost({ action: "summary" });
    }
    // A stance said here ("I want to argue transformational, using Satya Nadella") is saved now,
    // so the chat after the confirm never re-asks it.
    const stance = /\?\s*$/.test(text) ? null : parseStance(text);
    if (stance && /\b(argue|arguing|thesis|my (?:stance|argument|angle)|write about|focus on|go(?:ing)? with)\b/i.test(stance.stance)) {
      const leader = stance.leader;
      void briefPost({ action: "decision", question: "Said before the read-back was confirmed", answer: stance.stance, source: "stated" }).then(() =>
        leader ? briefPost({ action: "decision", question: "stated", answer: stance.stance, slot: "leader", named: leader }) : null,
      );
    }
    try {
      if (currentAsk === "sources") {
        const captured = readingsFromSourcesMessage(text);
        if (captured.length >= 1) {
          const req = reqRef.current;
          const list = mergeProvidedReadings(req.providedReadings.value ?? [], captured);
          setReplyStatus(intakeSourceCheckBusyLine());
          const checkParas = await persistReadingsList(list);
          const after = new Set(dismissed).add("sources");
          push({
            role: "pau",
            paras: ["Nice — I saved those sources with the details you gave.", ...checkParas, followUp(after)],
            skip: "sources",
          });
          return;
        }
      }
      await mergeSourcesFromText(text);
      // A link while Pau is asking for sources: check it and keep it.
      const url = currentAsk === "sources" ? linkIn(text) : null;
      if (url) {
        setReplyStatus(intakeSourceCheckBusyLine());
        const sc = (await fetch(`/api/papers/${paperId}/assignment/readings`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "source_check", url }),
        })
          .then((res) => res.json())
          .catch(() => null)) as {
          paras?: string[];
          check?: IntakeSourceCheckEntry;
        } | null;
        if (sc?.check) mergeIntakeSourceChecks([sc.check]);
        await refetchIntakeSourceChecks();
        await addReading({
          url,
          title: sc?.check?.cacheTitle,
          origin: "manual",
        });
        const after = new Set(dismissed).add("sources");
        const lines = sc?.paras?.length ? sc.paras : ["Nice, I've got that source."];
        push({
          role: "pau",
          paras: [...lines, followUp(after)],
          skip: "sources",
        });
        return;
      }

      // A stalled reply falls back to the same rules the server uses (QA 9:37 AM: 45 s with no reply).
      const res = await fetchWithTimeout(`/api/papers/${paperId}/assignment/reply`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: text.slice(0, 2000),
          pendingAsk: liveAsk,
          requirements: reqRef.current,
          sheetExcerpt: sheetText?.slice(0, 8000) || undefined,
          history: turnsRef.current.slice(-8).map((t) =>
            t.role === "student" ? { role: "student", text: t.text.slice(0, 2000) } : { role: "pau", paras: t.paras.slice(0, 12) },
          ),
        }),
      }, 15_000);
      // Offline, stalled, or the server failed: the same rules the server falls back to.
      const result = ((res?.ok ? await res.json().catch(() => null) : null) as ConfirmResult | null) ?? rulesClassify(text, liveAsk);

      const skip = result.skipAsk && currentAsk ? currentAsk : undefined;
      const after = skip ? new Set(dismissed).add(skip) : dismissed;
      if (result.intent === "confirm") {
        if (pauPauNextAsk(reqRef.current, after) === "topic") {
          push({ role: "pau", paras: ["Before we start I need the topic.", PAU_PAU_ASK_TEXT.topic], skip });
          return;
        }
        if (isQuickConfirm(text)) {
          if (skip) push({ role: "pau", paras: [result.reply], skip });
          setPasteHeld(true);
          return;
        }
        if (skip) push({ role: "pau", paras: [result.reply], skip });
        onConfirm();
        return;
      }
      if (result.intent === "correction") {
        const next = applyConfirmUpdates(reqRef.current, result.updates);
        reqRef.current = next;
        onChange(next);
        push({
          role: "pau",
          paras: reconfirmParas(next, nextNewAsk(next, after), {
            plain,
            sheetText,
            ack: result.reply,
            updates: result.updates,
          }),
          apply: { updates: result.updates },
          skip,
        });
        return;
      }
      if (result.intent === "extra_info") {
        if (result.keepAsNote) {
          const next = appendStudentNote(reqRef.current, text);
          reqRef.current = next;
          onChange(next);
        }
        push({
          role: "pau",
          paras: [result.reply, followUp(after)],
          apply: result.keepAsNote ? { note: text } : undefined,
          skip,
        });
        return;
      }
      if (result.intent === "question") {
        // QA 6:03 AM: answered in place, never deflected.
        materialShownRef.current = false;
        const extra = result.route ? await answerInPlace(result.route, text) : [];
        const material = materialShownRef.current;
        materialShownRef.current = false;
        // No "here's the gist" lead-in when all she has is an honest ask (QA 6:03 AM handout walk).
        const noGist = result.route === "material" && !material && !extra.some((x) => /^Here's what I know|^I found|key points|general overview|general background|^•/.test(x));
        const lead = noGist && /\b(gist|here'?s|here it is|key points)\b/i.test(result.reply) ? "" : result.reply;
        push({ role: "pau", paras: [lead, ...extra, ...(material ? [] : [followUp(after)])].filter(Boolean), skip, ...(material ? { material: true } : {}) });
        if (material) push({ role: "pau", paras: [followUp(after)] });
        return;
      }
      // Ambiguous: a real clarifying question, never move on.
      push({ role: "pau", paras: [result.reply?.trim() || clarifyingAsk(liveAsk)], skip });
    } catch {
      push({ role: "pau", paras: [clarifyingAsk(liveAsk)] });
    } finally {
      if (messageHasSourceCue(text) || linkIn(text)) void refetchIntakeSourceChecks();
      setReplying(false);
      setReplyStatus("Thinking…");
    }
  }

  /** The catch-up, the options, or the assignment in plain words, right here before the confirm. */
  function briefPost(body: Record<string, unknown>): Promise<unknown> {
    return fetchWithTimeout(`/api/papers/${paperId}/intake/brief`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }, 25_000)
      .then((r) => (r?.ok ? r.json() : null))
      .then((v: unknown) => {
        if (v && typeof v === "object" && "northstar" in v) onBrief?.(v as Record<string, unknown>);
        return v;
      })
      .catch(() => null);
  }

  async function answerInPlace(route: "material" | "options" | "explain", said = ""): Promise<string[]> {
    if (route === "explain") {
      const p = plain ?? null;
      if (!p?.ask) return [];
      return [
        `In plain words: ${p.ask}`,
        p.mustInclude.length ? `To do well, it needs ${p.mustInclude.map(inlineLabel).join(", ")}.` : "",
      ].filter(Boolean);
    }
    setReplyStatus(route === "material" ? "Digging it up… (I'm checking what I know about your readings)" : "Pulling together a few real options…");
    type View = { summary?: MaterialSummary | null; summaries?: MaterialSummary[]; missingAsk?: string | null; whereToGet?: { title: string; offers: { seller: string; url: string; price?: string | null }[] }[]; options?: { question: string; options: { label: string; why: string }[] } | null };
    const call = async (action: string): Promise<View | null> =>
      fetch(`/api/papers/${paperId}/intake/brief`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) })
        .then((r) => (r.ok ? (r.json() as Promise<View>) : null))
        .catch(() => null);
    try {
      if (route === "options") {
        const v = await call("options");
        if (!v?.options?.options.length) return ["Once you confirm the read-back, I'll ask which one you'd argue. I only list options I can see in your materials, so I won't guess at the chapter's."];
        return [decisionQuestion(v.options), "You'll lock one in right after we confirm the read-back."];
      }
      // The early lookup (started at send) when there is one; she shows it, so the chat never re-asks "have you read it?".
      const early = summaryEarly.current;
      summaryEarly.current = null;
      const v = ((early ? await early : null) as View | null) ?? (await briefPost({ action: "summary" }) as View | null);
      if (!v) return ["I couldn't pull the key points together just now. Ask me again in a sec, and I'll pick it right back up."];
      const list0 = v?.summaries?.length ? v.summaries : v?.summary ? [v.summary] : [];
      // The reading they asked about first ("what is Goleman saying?"), then the rest.
      const asked = said.toLowerCase();
      const hits = (x: MaterialSummary) => x.title.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 3 && asked.includes(w)).length;
      const list = [...list0].sort((a, b) => hits(b) - hits(a));
      const paras = list.flatMap((x) => summaryParas(x));
      if (paras.length) void briefPost({ action: "material_shown" });
      // The catch-up renders as the material panel, buttons included (QA 9:37 AM).
      if (paras.length && materialSlot !== undefined) {
        materialShownRef.current = true;
        return [];
      }
      const offers = (v?.whereToGet ?? []).flatMap((w) => w.offers.map((o) => `${w.title} at ${o.seller}${o.price ? ` · ${o.price} (price from search; check the page)` : ""}: ${o.url}`));
      return [...paras, ...(v?.missingAsk ? [withoutDarkWeb(v.missingAsk)] : []), ...offers].slice(0, 28);
    } finally {
      setReplyStatus("Thinking…");
    }
  }

  async function uploadSource(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    const read = await extractFileText(paperId, file).catch(() => null);
    const uploadTitle =
      read && read.ok ? titleFromGenericSourceUpload(file, read) : file.name.replace(/\.pdf$/i, "").trim() || file.name;
    // The reading's text is what Pau summarizes when they haven't read it (north star B).
    if (read && read.ok && read.text.trim()) {
      void fetch(`/api/papers/${paperId}/intake/brief`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reading", title: uploadTitle.slice(0, 120), text: read.text.slice(0, 200_000) }),
      }).catch(() => undefined);
    }
    await addReading({
      title: uploadTitle.slice(0, 300),
      notes: `Uploaded file: ${file.name}`,
      origin: "manual",
    });
    setBusy(false);
    const after = new Set(dismissed).add("sources");
    push({ role: "pau", paras: [`Nice, I've got ${file.name}.`, followUp(after)], skip: "sources" });
  }

  async function uploadPdfForSourceUrl(linkUrl: string, file: File) {
    if (file.size > INTAKE_SOURCE_PDF_MAX_BYTES) {
      push({ role: "pau", paras: [INTAKE_SOURCE_PDF_TOO_LARGE_LINE] });
      return;
    }
    if (!file.name.toLowerCase().endsWith(".pdf")) {
      push({ role: "pau", paras: ["Please pick a PDF for that source link."] });
      return;
    }
    const normalizedUrl = normalizeIntakeSourceUrl(linkUrl);
    const priorStatus = intakeSourceChecks.find((row) => normalizeIntakeSourceUrl(row.url) === normalizedUrl)?.status;
    setBusy(true);
    try {
      const pdfBase64 = await fileBase64(file);
      const res = await fetch(`/api/papers/${paperId}/assignment/readings`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "upload_pdf",
          url: normalizedUrl,
          pdfBase64,
        }),
      });
      const sc = (await res.json().catch(() => null)) as {
        error?: string;
        paras?: string[];
        check?: IntakeSourceCheckEntry;
      } | null;
      if (!res.ok) {
        const msg =
          typeof sc?.error === "string" && sc.error.trim()
            ? sc.error
            : "I couldn't save that PDF. Try again in a moment.";
        push({ role: "pau", paras: [msg] });
        return;
      }
      if (sc?.check) mergeIntakeSourceChecks([{ ...sc.check, url: normalizeIntakeSourceUrl(sc.check.url) }]);
      await refetchIntakeSourceChecks();
      const flipped = sc?.check?.status === "readable_full" && priorStatus !== "readable_full";
      if (!sc?.check || sc.check.status !== "readable_full") {
        push({
          role: "pau",
          paras: sc?.paras?.length
            ? sc.paras
            : ["I still couldn't read full text from that PDF. Try a different file if you have one."],
        });
        return;
      }
      await addReading({
        url: linkUrl,
        title: sc.check.cacheTitle,
        notes: `Uploaded PDF: ${file.name}`,
        origin: "manual",
      });
      push({
        role: "pau",
        paras:
          flipped && sc.paras?.length
            ? sc.paras
            : sc.paras?.length
              ? sc.paras
              : ["Nice — I've got the PDF for that source."],
      });
    } catch (err) {
      console.error("[intake] upload pdf failed", err);
      push({
        role: "pau",
        paras: ["Something went wrong reading that PDF. Try again, or pick a different file."],
      });
    } finally {
      setBusy(false);
    }
  }

  const lastPau = turns.reduce((last, t, i) => (t.role === "pau" ? i : last), -1);
  const lastMaterial = turns.reduce((last, t, i) => (t.role === "pau" && t.material ? i : last), -1);
  const speak = turns.flatMap((t, i) =>
    t.role === "pau" ? [{ key: `confirm:${i}`, text: t.paras.join(" "), turn: i === lastPau }] : [],
  );
  const lastParas = lastPau >= 0 ? (turns[lastPau] as { paras: string[] }).paras : [];
  const showGenericSourceUpload =
    confirmLabel !== BEGIN_COACHING &&
    (ask === "sources" ||
      intakeSourceChecks.length > 0 ||
      (requirements.providedReadings?.value?.length ?? 0) > 0);

  return (
    <>
      <h1 className="sr-only">{COACH_NAME} read your assignment</h1>
      <SpeakNew scope={paperId} items={oldVoiceOff ? [] : speak} />
      {plain === undefined && !turns.some((turn) => turn.role === "pau" && isReadBackLine(turn.paras.join(" "))) ? (
        <p className="text-[16px] leading-[1.6] text-ds-muted" role="status" aria-live="polite" data-reading-assignment>
          Reading your assignment…
        </p>
      ) : null}
      {opener}
      {turns.map((t, i) =>
        i < hideBefore && i !== lastPau ? null : t.role === "student" ? (
          <StudentBubble key={i} message={{ text: t.text, files: [], at: 0 }} />
        ) : (
          <Fragment key={i}>
          <PauPauGroup bubbles={t.paras} live={i === lastPau && i > 0}>
            {i === lastPau ? (
              <>
                {ask === "sources" && confirmLabel !== BEGIN_COACHING ? (
                  <div className="flex flex-wrap gap-2 pt-1" data-generic-source-upload>
                    <DsButton
                      type="button"
                      size="sm"
                      variant="secondary"
                      disabled={busy}
                      onClick={() => fileInput.current?.click()}
                    >
                      {busy ? "Reading the file…" : "Upload a source PDF"}
                    </DsButton>
                    <input
                      ref={fileInput}
                      type="file"
                      className="hidden"
                      aria-label="Upload a source PDF"
                      accept=".pdf,.docx,.txt,.md,.html,application/pdf"
                      onChange={(e) => {
                        void uploadSource(e.target.files?.[0]);
                        e.target.value = "";
                      }}
                    />
                  </div>
                ) : null}
                {ask !== "topic" && confirmLabel !== BEGIN_COACHING ? (
                  <div className="flex flex-wrap gap-2 pt-1">
                    <DsButton type="button" size="sm" variant="primary" disabled={replying || confirming} onClick={() => onConfirm()}>
                      {confirming ? "Starting…" : confirmLabel}
                    </DsButton>
                  </div>
                ) : null}
                <ReplayButton className="-ml-2" texts={lastParas} />
              </>
            ) : null}
          </PauPauGroup>
          {i === lastMaterial && materialSlot ? <div data-confirm-material>{materialSlot}</div> : null}
          </Fragment>
        ),
      )}
      {replying ? (
        <div className="flex items-start gap-2 sm:gap-3" role="status">
          <PauPauAvatar />
          <p className="mt-1 pt-1 text-[16px] leading-[1.6] text-ds-muted">
            {friendlyStatus(replyStatus)}
          </p>
        </div>
      ) : null}
      {error ? (
        <p id="confirm-error" className="text-[16px] leading-[1.6] text-ds-error" role="alert">
          {error}
        </p>
      ) : null}
      {pasteHeld ? (
        <p data-paste-hold className="text-[16px] leading-[1.6] text-ds-ink">
          Paste is in the conversation. It goes into the assignment and does not move you on.
        </p>
      ) : null}
      <IntakeSourcePdfUploads entries={intakeSourceChecks} busy={busy} onUpload={uploadPdfForSourceUrl} />
      {showGenericSourceUpload ? (
        <div className="flex flex-wrap gap-2 pt-1" data-generic-source-upload>
          <DsButton
            type="button"
            size="sm"
            variant="secondary"
            disabled={busy}
            onClick={() => fileInput.current?.click()}
          >
            {busy ? "Reading the file…" : "Upload another source"}
          </DsButton>
          <input
            ref={fileInput}
            type="file"
            className="hidden"
            aria-label="Upload another source PDF"
            accept=".pdf,.docx,.txt,.md,.html,application/pdf"
            onChange={(e) => {
              void uploadSource(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </div>
      ) : null}
      {confirmLabel === BEGIN_COACHING && ask !== "topic" ? (
        <AssignmentSummaryCard
          requirements={requirements}
          sheetText={sheetText}
          namedSections={namedTitles}
          intakeSourceChecks={intakeSourceChecks}
          onConfirm={onConfirm}
          confirming={confirming}
          confirmLabel={confirmLabel}
        />
      ) : null}
      <p className={dsCaption}>
        Wrong file?{" "}
        <button type="button" className="font-semibold text-ds-ink underline underline-offset-4" onClick={onStartOver}>
          Upload a different one
        </button>
      </p>
      {welcome}
      {live}
      <ScrollToNewest signal={`${turns.length}:${replying}`} />
      <ComposerDock>
        <span id="confirm-reply-label" className="sr-only">
          Reply to {COACH_NAME}
        </span>
        <ChatComposer
          paperId={paperId}
          labelledBy="confirm-reply-label"
          value={draft}
          onChange={setDraft}
          onSend={() => void sendReply()}
          realtimeSlot={realtimeSlot}
          sending={replying || confirming}
          minRows={1}
          placeholder={ask === "topic" ? "What's the paper about?" : "Reply to Pau… “looks good” or what to change"}
        />
      </ComposerDock>
    </>
  );
}
