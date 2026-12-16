import { captureInputFor, replyInputFor, savedFromRecentMessages } from "@/lib/coach/continuous-input";
import { after, NextResponse } from "next/server";
import { captureAssignmentFromChat } from "@/lib/server/coach/chat-assignment";
import { z } from "zod";
import { grokChatJson, grokChatText, grokChatTextStream, MODEL_FAST } from "@/lib/ai/grok";
import { grokResearch, RESEARCH_SEARCH_CALLS, READING_SEARCH_CALLS, type ResearchSource } from "@/lib/ai/grok-research";
import { sourceHost } from "@/lib/coach/sources-line";
import { applySourceQuality, bestExcerpt, citeUrl, lineUrls, mayRead, noGoodSourcesParas, offTopicPages, topicTerms, sourcePlace, sourcePlaceRank, type QualityResult } from "@/lib/coach/source-quality";
import { fetchEvidence } from "@/lib/coach/page-evidence";
import { addPaperSearches, paperSearchesUsed, turnSearchCap } from "@/lib/ai/search-budget";
import { getCachedResearch, putCachedResearch, researchCacheKey, searchCacheOn } from "@/lib/ai/research-cache";
import { dropBlocked, unreadReadingNames, withUploadInvite } from "@/lib/coach/reading-sources";
import { askTopic, CHECKING_LINE, STATUS_ROTATION, WRITING_LINE } from "@/lib/coach/thinking-status";
import { assertCoachingOnly } from "@/lib/ai/guard";
import { getDemoSession } from "@/lib/demo/session-server";
import { hasSupabaseConfig } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import { loadPauContextBlock } from "@/lib/server/paper-context/store";
import {
  appendConversationTurns,
  ConversationMemoryError,
  type PreloadedAssignmentRow,
  type PreloadedConversationRow,
} from "@/lib/server/memory/paper-memory-store";
import { MAX_STUDENT_MESSAGE_CHARS, type ConversationTurn } from "@/lib/memory/paper-memory";
import { continuousLogFields, formatContinuousServerTiming } from "@/lib/coach/continuous-log";
import { dropGroundedReadingLabel } from "@/lib/coach/skeleton-claims";
import { sectionHasStudentText } from "@/lib/papers/active-section";
import {
  announcedSectionFor,
  flowCheckAsk,
  focusSectionFor,
  progressForPau,
  sectionAfterClosed,
  sectionInFocusFor,
} from "@/lib/coach/continuous-progress";
import { CONTINUOUS_REPLY_FAILURE, runContinuousTurn } from "@/lib/coach/continuous-run";
import { createStreamGate } from "@/lib/coach/stream-gate";
import { extractAssignmentCorrections } from "@/lib/assignment/chat-correction";
import {
  buildContinuousCaptureSystem,
  buildContinuousCoachSystem,
  formatSkeletonContextForContinuousPrompt,
  parseContinuousTurnOutput,
  planContinuousDocumentOps,
  type ContinuousTurnPayload,
  readingNameStartsResearch,
  continuousTurnStaysInChat,
} from "@/lib/coach/continuous-turn";
import { parseSharedDocument, type SharedPaperDocument } from "@/lib/papers/shared-document";
import { applyContinuousTurnSideEffects } from "@/lib/server/coach/continuous-apply";
import {
  buildFlagRecallContext,
  buildFlagRegenSuffix,
  classifyFlagRecallAsk,
  containsSuppliedBridgeWord,
  FLAG_ASK_SYSTEM,
  FLAG_DIRECT_ANSWER_INSTRUCTION,
  FLAG_EXPLAIN_ORDER_INSTRUCTION,
  FLAG_REGEN_MAX_MS,
  FLAG_REGEN_MIN_MS,
  FLAG_REGEN_TOTAL_BUDGET_MS,
  hasBadFlagRecallReply,
  hasFlagNarrationOrThirdPerson,
  isFlagExplainAsk,
  isFlagWordOrStarterAsk,
  selectBridgeFamilies,
} from "@/lib/flow-checks/flag-ask-coach";
import { flagTypeLabel, humanizeFlagLabels } from "@/lib/flow-checks/reasons";
import {
  BACKGROUND_LABEL,
  COACH_ANSWER_STRUCTURED,
  FACTS_RETRY_INSTRUCTION,
  THESIS_FOR_THEM,
  offeredPasteReadyClaim,
  cleanCoachAnswer,
  cleanPauParas,
  coachAnswerSystem,
  joinSpacedDomains,
  noFactsReply,
  pruneGhostParas,
  readingCatalog,
  shapeStructuredAnswer,
  type ReadingRef,
} from "@/lib/coach/answer";
import { ghostGuidance, ghostLeakCheck, type GhostScript } from "@/lib/ghost/script";
import { backfillGhost, readGhost } from "@/lib/server/ghost/store";
import { fitPairFromContext } from "@/lib/stage2/fit-check";
import { extractNamedLeader as leaderAcross } from "@/lib/stage1/north-turns";
import { classifyTurn, resolveMode } from "@/lib/coach/effort";
import { earlierContentFor, isResendAsk, replyReturnsContent } from "@/lib/coach/resend-ask";
import { gateParas } from "@/lib/coach/prose-gate";
import { groundParas, refTokens } from "@/lib/coach/grounding";
import { checkLinks } from "@/lib/voice/realtime/links";
import { signSpoken, spokenFrom } from "@/lib/coach/spoken-sign";
import type { PaperContext } from "@/lib/stage1/paper-context";
import { askedStyle, knownExamplesFor, researchCloser } from "@/lib/coach/known-examples";
import {
  HANDOFF_FOCUS_SYSTEM,
  dropHandoffTemplateParas,
  skeletonHandoffUserPrompt,
} from "@/lib/skeleton/pau-handoff-coach";

export const runtime = "nodejs";
/** #79: a missing ghost is backfilled in after() (plan + section-by-section writing, usually 1-3 min). */
export const maxDuration = 800;
/**
 * #79: the one retry after a ghost-gate block (QA 5:15 PM; QA 5:33 PM: the retry must still answer the question
 * with real specifics, just not in paper sentences).
 */
const RETRY_INSTRUCTION =
  "Your previous draft read too much like a finished paper. Answer the student's question again, still directly and specifically: if they asked about a leader, give concrete facts about what that leader actually did (actions, decisions, habits), from paper_context or clearly labelled as general background, never invented. Use your own plain, conversational words. Don't phrase anything as a thesis, topic sentence or paper line.";

/**
 * Stages 1-3 typed: Pau's free-form turns (PC-31, Colton t207u). Her new
 * system prompt (lib/coach/pau-prompt.ts), the full paper context, xAI's
 * server-side web_search on research turns, reasoning effort per turn
 * (lib/coach/effort.ts). An unlabeled submission after a write request is set aside.
 * Teaching and labeled examples stay.
 * // SOP: coaching only, never generate submission text
 */
const bodySchema = z.object({
  mode: z.enum(["answer", "lost", "vague", "interview", "research", "summary", "story", "reframe"]),
  message: z.string().min(1).max(MAX_STUDENT_MESSAGE_CHARS),
  clientTurnId: z
    .string()
    .min(1)
    .max(120)
    .regex(/^[A-Za-z0-9_-]+$/)
    .optional(),
  stage: z.number().int().min(1).max(3),
  section: z.string().max(200).optional(),
  ask: z.string().max(1000).optional(),
  step: z.string().max(60).optional(),
  /** PC-31 t213u: stream NDJSON status lines ({type:"status"}) then the answer ({type:"done"}). */
  stream: z.boolean().optional(),
  /** #79: the student's own notes so far (their words are never "ghost" overlap). */
  notes: z.string().max(8000).optional(),
  /** Dev/test only: skip the search cache for a real, uncached search (ignored where the cache is off). */
  fresh: z.boolean().optional(),
  /**
   * Skeleton Edit-with-Pau (#327). When set, coach this sentence only.
   * Do not rebuild the turn from saved stance, section rows, or reading points.
   */
  focus: z
    .object({
      sentence: z.string().min(1).max(2000),
      before: z.string().max(2000).nullable().optional(),
      after: z.string().max(2000).nullable().optional(),
      sectionTitle: z.string().max(200),
    })
    .optional(),
  flagContext: z
    .object({
      id: z.string().max(120).optional(),
      type: z.string().min(1).max(60),
      reason: z.string().min(1).max(800),
      sectionTitle: z.string().max(200).optional(),
      sectionKey: z.string().max(80).optional(),
      current: z.string().min(1).max(2000),
      prev: z.string().max(2000).nullable().optional(),
      next: z.string().max(2000).nullable().optional(),
      structureNote: z.string().max(600).nullable().optional(),
      suggestion: z.string().max(600).nullable().optional(),
      leadIn: z.string().max(400).nullable().optional(),
      exampleSentence: z.string().max(800).nullable().optional(),
    })
    .optional(),
  clientTiming: z.unknown().optional(),
  continuous: z.boolean().optional(),
  demoDoc: z.unknown().optional(),
});

const clientTimingSchema = z.object({
  clickToFetchMs: z.number().finite().optional(),
  ttfbMs: z.number().finite().optional(),
  bodyMs: z.number().finite().optional(),
  renderMs: z.number().finite().optional(),
  totalMs: z.number().finite().optional(),
  /** Continuous chat: when the browser showed her first words, for the turn before this one (#466). */
  firstTextMs: z.number().finite().optional(),
});

function clampClientTimingMs(val: number): number {
  return Math.max(0, Math.min(120_000, Math.round(val)));
}

function parseClientTiming(raw: unknown): Record<string, number> | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const parsed = clientTimingSchema.safeParse(raw);
  if (!parsed.success) return undefined;
  const out: Record<string, number> = {};
  for (const [key, val] of Object.entries(parsed.data)) {
    if (typeof val === "number" && Number.isFinite(val)) {
      out[key] = clampClientTimingMs(val);
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function formatServerTimingHeader(parts: {
  authMs: number;
  loadMs: number;
  modelMs: number;
  persistMs: number;
  totalMs: number;
}): string {
  const safe = (v: number) => Math.max(0, Math.round(Number.isFinite(v) ? v : 0));
  return [
    `auth;dur=${safe(parts.authMs)}`,
    `load;dur=${safe(parts.loadMs)}`,
    `model;dur=${safe(parts.modelMs)}`,
    `persist;dur=${safe(parts.persistMs)}`,
    `total;dur=${safe(parts.totalMs)}`,
  ].join(", ");
}

type Ctx = { params: Promise<{ paperId: string }> };

export async function POST(request: Request, ctx: Ctx) {
  const { paperId } = await ctx.params;
  if (!z.string().uuid().safeParse(paperId).success) return NextResponse.json({ error: "Invalid paper id" }, { status: 400 });
  let body: z.infer<typeof bodySchema>;
  try {
    const rawBody: unknown = await request.json();
    if (
      rawBody &&
      typeof rawBody === "object" &&
      typeof (rawBody as { message?: unknown }).message === "string" &&
      (rawBody as { message: string }).message.length > MAX_STUDENT_MESSAGE_CHARS
    ) {
      return NextResponse.json(
        {
          error: `Message exceeds the ${MAX_STUDENT_MESSAGE_CHARS}-character limit. Shorten it or split it into two messages.`,
          code: "message_too_long",
          maxChars: MAX_STUDENT_MESSAGE_CHARS,
        },
        { status: 400 },
      );
    }
    body = bodySchema.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }
  const started = Date.now();
  const clientPrev = parseClientTiming(body.clientTiming);
  let serverTimingHeader: string | null = null;
  let authMs = 0;
  let loadMs = 0;
  // QA 6:35 #3: research turns aim for ~20s; optional passes (rescue, background model) only run inside it.
  const TURN_BUDGET_MS = 19_000;
  let block = "";
  let paperCtx: PaperContext | null = null;
  let memoryTurns: ConversationTurn[] = [];
  let leader: string | null = null;
  let style: string | null = null;
  let readings: ReadingRef[] = [];
  let ghost: GhostScript | null = null;
  let authedSupabase: Awaited<ReturnType<typeof createClient>> | null = null;
  let authedUserId: string | null = null;
  let preloadedConversationRow: PreloadedConversationRow | undefined = undefined;
  let preloadedSharedDoc: SharedPaperDocument | null = null;
  let preloadedAssignmentRow: PreloadedAssignmentRow = null;
  const memorySectionKey = body.section ?? body.flagContext?.sectionKey ?? null;
  const requestClientTurnId = body.clientTurnId?.trim() || null;
  const excludeTurnIds = requestClientTurnId ? [requestClientTurnId, `pau_${requestClientTurnId}`] : undefined;
  const excludedTurnIdSet = excludeTurnIds ? new Set(excludeTurnIds) : null;
  const authStarted = Date.now();
  const demoSession = await getDemoSession();
  if (!demoSession && hasSupabaseConfig()) {
    const supabase = await createClient();
    const { data: claims } = await supabase.auth.getClaims();
    authMs = Date.now() - authStarted;
    const userId = typeof claims?.claims?.sub === "string" ? claims.claims.sub : null;
    if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    authedSupabase = supabase;
    authedUserId = userId;
    // #79: Stages 2-3 also read the hidden ghost script (Colton t221u): guidance only, gated below.
    const activeFlagId = body.flagContext?.id?.trim() || null;
    const isFlagTurn = Boolean(body.flagContext);
    const loadStarted = Date.now();
    const [paperQueryRes, loaded, g] = await Promise.all([
      isFlagTurn
        ? Promise.resolve(null)
        : supabase.from("papers").select("id").eq("id", paperId).eq("user_id", userId).maybeSingle(),
      loadPauContextBlock(supabase, paperId, {
        userId,
        query: body.message,
        sectionKey: memorySectionKey,
        ...(excludeTurnIds ? { excludeTurnIds } : {}),
        ...(isFlagTurn
          ? {
              flagId: activeFlagId,
              flagMode: true,
              maxChars: 1500,
              recentCap: 7,
              skipShape: true,
              ...(!requestClientTurnId ? { excludeText: body.message } : {}),
            }
          : {}),
      }).catch(() => null),
      body.stage >= 2 ? readGhost(supabase, paperId).catch(() => null) : Promise.resolve(null),
    ]);
    let paper: { id: string } | null = null;
    if (isFlagTurn) {
      if (loaded && Object.prototype.hasOwnProperty.call(loaded, "paperRow")) {
        paper = loaded.paperRow ? { id: loaded.paperRow.id } : null;
      } else {
        const fallbackPaperRes = await supabase
          .from("papers")
          .select("id")
          .eq("id", paperId)
          .eq("user_id", userId)
          .maybeSingle();
        paper = fallbackPaperRes.data ?? null;
      }
    } else {
      paper = paperQueryRes?.data ?? null;
    }
    loadMs = Date.now() - loadStarted;
    if (!paper) return NextResponse.json({ error: "Not found" }, { status: 404 });
    block = loaded?.block ?? "";
    paperCtx = loaded?.ctx ?? null;
    const loadedTurns = loaded?.snapshot?.allTurns ?? [];
    memoryTurns = excludedTurnIdSet ? loadedTurns.filter((t) => !excludedTurnIdSet.has(t.id)) : loadedTurns;
    if (loaded && Object.prototype.hasOwnProperty.call(loaded, "conversationRow") && loaded.conversationRow !== undefined) {
      preloadedConversationRow = loaded.conversationRow;
    }
    preloadedSharedDoc = loaded?.sharedDoc ?? null;
    preloadedAssignmentRow = loaded?.assignmentRow ?? null;
    const pair = loaded?.ctx ? fitPairFromContext(loaded.ctx as never) : null;
    leader = pair?.leader ?? null;
    style = pair?.style ?? null;
    readings = readingCatalog((loaded?.ctx ?? null) as never);
    ghost = g;
    // No ghost yet (it failed or timed out at Stage 1): build it in the background (capped).
    if (body.stage >= 2 && !g) after(() => backfillGhost(supabase, paperId, userId));
  } else {
    authMs = Date.now() - authStarted;
  }

  const persistTypedTurns = async (
    replyParas: string[],
    flagId?: string | null,
    persistStudentEvenIfEmpty = false,
  ): Promise<{ ms: number; saved: boolean; errorCode?: string; errorMessage?: string }> => {
    if (!authedSupabase || !authedUserId) return { ms: 0, saved: true };
    const replyText = replyParas.join("\n\n").trim();
    if (!replyText && !persistStudentEvenIfEmpty) return { ms: 0, saved: true };
    const persistStarted = Date.now();
    const studentTurnId = body.clientTurnId?.trim() || undefined;
    const pauTurnId = studentTurnId ? `pau_${studentTurnId}` : undefined;
    const turns: {
      id?: string;
      who: "student" | "pau";
      text: string;
      channel: "typed";
      sectionKey: string | null;
      flagId: string | null;
    }[] = [
      {
        ...(studentTurnId ? { id: studentTurnId } : {}),
        who: "student",
        text: body.message,
        channel: "typed",
        sectionKey: memorySectionKey,
        flagId: flagId ?? null,
      },
      ...(replyText
        ? [
            {
              ...(pauTurnId ? { id: pauTurnId } : {}),
              who: "pau" as const,
              text: replyText,
              channel: "typed" as const,
              sectionKey: memorySectionKey,
              flagId: flagId ?? null,
            },
          ]
        : []),
    ];
    const rowForWrite = preloadedConversationRow;
    preloadedConversationRow = undefined;
    try {
      await appendConversationTurns(authedSupabase, {
        paperId,
        userId: authedUserId,
        ...(rowForWrite !== undefined ? { existingRow: rowForWrite } : {}),
        turns,
      });
      return { ms: Date.now() - persistStarted, saved: true };
    } catch (err) {
      const code = err instanceof ConversationMemoryError ? err.code : "write_failed";
      const causeCode = err instanceof ConversationMemoryError ? err.causeCode : null;
      const attempts = err instanceof ConversationMemoryError ? err.attempts : undefined;
      console.error("[coach-answer] conversation persist failed", {
        paperId,
        code,
        causeCode,
        attempts,
        message: err instanceof Error ? err.message : "persist error",
      });
      return {
        ms: Date.now() - persistStarted,
        saved: false,
        errorCode: code,
        errorMessage: replyText
          ? "Pau's reply was generated, but this exchange could not be saved. Retry so nothing is lost."
          : "Your message could not be saved. Retry so nothing is lost.",
      };
    }
  };

  const streaming = body.stream === true;
  const compute = async (emit: (line: string) => void, sendEvent: (event: Record<string, unknown>) => void = () => undefined) => {
    const turn = classifyTurn(body.message, {
      mode: body.mode,
      step: body.step,
    });
    const resolved = resolveMode(body.mode, turn.intent);
    // A write-it-for-me request goes to the model like any other turn: Pau declines in her own words and teaches, and
    // the paste and thesis checks below redo a reply that hands over paper text. No fixed decline line (audit A2).
    // Only the Flow Check flag Ask box (its own coach and tests) still answers a whole-prose request with its fixed line.
    // A2: a write-it-for-me ask in the Flow Check Ask box also goes to the model, so Pau declines in her own words.
    // The flag checks below still block and redo a reply that hands over rewritten text.

    // #327: Skeleton handoff. The focus sentence is the whole task. Skip paper_context,
    // stance rows, ghost guidance, and the structured reading-point answer template.
    if (body.focus) {
      emit(STATUS_ROTATION.think[0]!);
      const handoffUser = skeletonHandoffUserPrompt(
        {
          sentence: body.focus.sentence,
          before: body.focus.before ?? null,
          after: body.focus.after ?? null,
          sectionTitle: body.focus.sectionTitle,
        },
        body.message,
      );
      const res = await grokChatJson({
        model: MODEL_FAST,
        system: HANDOFF_FOCUS_SYSTEM,
        user: handoffUser,
        reasoningEffort: "low",
        jsonSchema: {
          name: "coach_handoff",
          schema: {
            type: "object",
            additionalProperties: false,
            properties: { paras: { type: "array", items: { type: "string" } } },
            required: ["paras"],
          },
        },
        timeoutMs: 11_000,
      });
      let paras: string[] = [];
      if (res.ok) {
        try {
          const j = JSON.parse(res.text) as { paras?: unknown };
          paras = dropHandoffTemplateParas(cleanPauParas(j.paras));
        } catch {
          paras = [];
        }
      }
      if (paras.some((p) => !assertCoachingOnly(p).ok)) paras = [];
      // A17: no canned coaching line when the model gives nothing; a short honest error instead.
      if (!paras.length) paras = [...CONTINUOUS_REPLY_FAILURE];
      console.info("[coach-answer]", {
        mode: "answer",
        asked: body.mode,
        path: "handoff-focus",
        stage: body.stage,
        ms: Date.now() - started,
        ok: true,
        streamed: streaming,
      });
      const spokenText = spokenFrom(paras);
      return {
        paras,
        sources: [] as ResearchSource[],
        mode: "answer" as const,
        effort: "low" as const,
        gated: false,
        spoken: spokenText ? { text: spokenText, sig: signSpoken(paperId, spokenText) } : null,
      };
    }
    if (body.flagContext) {
      const fc = body.flagContext;
      const flagId = fc.id?.trim() || null;
      const flagAllowed = [body.message, fc.reason, fc.current, fc.prev ?? "", fc.next ?? "", block].join("\n");
      // A2: a rewrite ask in the Flow Check Ask box goes to the model too, so Pau declines in her own words.
      // The flag checks below still block and redo a reply that hands over rewritten text.

      emit(STATUS_ROTATION.think[0]!);
      const wordAsk = isFlagWordOrStarterAsk(body.message);
      const recallType = wordAsk ? null : classifyFlagRecallAsk(body.message);
      const explainAsk = !wordAsk && !recallType && isFlagExplainAsk(body.message);
      const recallCtx = buildFlagRecallContext(
        memoryTurns,
        body.message,
        flagId,
        excludeTurnIds ? { excludeTurnIds } : undefined,
      );
      const turnFocus = wordAsk
        ? "word_level_bridge_coaching"
        : recallType === "previous_turn"
          ? "recall_previous_turn"
          : recallType === "reason_care"
            ? "recall_student_statement"
            : explainAsk
              ? "explain_flag_reason"
              : "answer_student_question";
      const flagSystem = explainAsk
        ? `${FLAG_ASK_SYSTEM}\n\n${FLAG_EXPLAIN_ORDER_INSTRUCTION}`
        : turnFocus === "answer_student_question"
          ? `${FLAG_ASK_SYSTEM}\n\n${FLAG_DIRECT_ANSWER_INSTRUCTION}`
          : FLAG_ASK_SYSTEM;
      const flagMeta = {
        ...(fc.id ? { id: fc.id } : {}),
        type: fc.type,
        reason: fc.reason,
        ...(fc.sectionTitle ? { sectionTitle: fc.sectionTitle } : {}),
        ...(fc.sectionKey ? { sectionKey: fc.sectionKey } : {}),
        ...(fc.structureNote != null ? { structureNote: fc.structureNote } : {}),
        ...(fc.suggestion != null ? { suggestion: fc.suggestion } : {}),
        ...(fc.leadIn != null ? { leadIn: fc.leadIn } : {}),
        ...(fc.exampleSentence != null ? { exampleSentence: fc.exampleSentence } : {}),
      };
      const clipFlagPriorTurn = (text: string, max = 180): string => {
        const clean = text.replace(/\s+/g, " ").trim();
        return clean.length <= max ? clean : `${clean.slice(0, max - 1).replace(/\s+\S*$/, "")}…`;
      };
      const flagUser = JSON.stringify({
        student_question: body.message,
        turn_focus: turnFocus,
        flagged_sentence: fc.current,
        sentence_before: fc.prev ?? null,
        sentence_after: fc.next ?? null,
        flag: flagMeta,
        flag_label: flagTypeLabel(fc.type),
        section: body.section ?? fc.sectionTitle ?? "",
        ...(wordAsk ? { bridge_family_focus: selectBridgeFamilies(fc.prev ?? "", fc.current) } : {}),
        ...(recallType ? { previous_student_turn: recallCtx.previousStudentTurn } : {}),
        ...(!recallType && recallCtx.sameFlagPreviousStudentTurn
          ? { same_flag_last_student_turn: clipFlagPriorTurn(recallCtx.sameFlagPreviousStudentTurn, 180) }
          : {}),
        ...(recallType === "reason_care" && recallCtx.earlierStudentStatements.length
          ? { earlier_student_statements: recallCtx.earlierStudentStatements }
          : {}),
        paper_context: block,
      });
      const flagJsonSchema = {
        name: "coach_flag_ask",
        schema: {
          type: "object",
          additionalProperties: false,
          properties: { paras: { type: "array", items: { type: "string" } } },
          required: ["paras"],
        },
      };
      const parseFlagParas = (raw: Awaited<ReturnType<typeof grokChatJson>>): string[] => {
        if (!raw.ok) return [];
        try {
          return cleanPauParas((JSON.parse(raw.text) as { paras?: unknown }).paras);
        } catch {
          return [];
        }
      };
      const modelStarted = Date.now();
      const res = await grokChatJson({
        model: MODEL_FAST,
        system: flagSystem,
        user: flagUser,
        reasoningEffort: "none",
        jsonSchema: flagJsonSchema,
        timeoutMs: 9_000,
      });
      const modelMs = Date.now() - modelStarted;
      const checkFlagParas = (candidate: string[]) => {
        let out = candidate.map(humanizeFlagLabels).map((p) => p.trim()).filter(Boolean);
        let hardGated = false;
        let scrubberTrip = false;
        let narrationTrip = false;
        let recallTrip = false;
        if (out.some((p) => !assertCoachingOnly(p).ok)) {
          hardGated = true;
          out = [];
        }
        if (ghost && out.length) {
          const kept = out.filter((p) => ghostLeakCheck(p, ghost, flagAllowed, body.message).ok);
          if (kept.length !== out.length) {
            hardGated = true;
            out = kept;
          }
        }
        if (wordAsk && out.length && out.some((p) => containsSuppliedBridgeWord(p))) {
          scrubberTrip = true;
          out = [];
        }
        if (out.length && out.some((p) => hasFlagNarrationOrThirdPerson(p, { isRecall: recallType !== null }))) {
          narrationTrip = true;
          out = [];
        }
        if (
          recallType &&
          out.length &&
          hasBadFlagRecallReply(out.join(" "), {
            currentMessage: body.message,
            recallType,
            previousStudentTurn: recallCtx.previousStudentTurn,
            sameFlagPreviousStudentTurn: recallCtx.sameFlagPreviousStudentTurn,
            earlierStudentStatements: recallCtx.earlierStudentStatements,
          })
        ) {
          recallTrip = true;
          out = [];
        }
        return { paras: out, hardGated, scrubberTrip, narrationTrip, recallTrip };
      };
      const modelParas = parseFlagParas(res);
      const checkedModel = checkFlagParas(modelParas);
      let regenAttempted = false;
      let regenUsed = false;
      let regenMs = 0;
      let gated = checkedModel.hardGated || checkedModel.scrubberTrip;
      let paras = checkedModel.paras;
      const shouldRegen =
        modelParas.length > 0 &&
        !checkedModel.hardGated &&
        (checkedModel.scrubberTrip || checkedModel.narrationTrip || checkedModel.recallTrip);
      if (shouldRegen) {
        const remainingMs = FLAG_REGEN_TOTAL_BUDGET_MS - (Date.now() - started);
        if (remainingMs >= FLAG_REGEN_MIN_MS) {
          regenAttempted = true;
          const regenStarted = Date.now();
          const regenSuffix = buildFlagRegenSuffix({
            scrubberTrip: checkedModel.scrubberTrip,
            narrationTrip: checkedModel.narrationTrip,
            recallTrip: checkedModel.recallTrip,
            recallType,
            previousStudentTurn: recallCtx.previousStudentTurn,
            flaggedSentence: fc.current,
            studentQuestion: body.message,
          });
          const regenRes = await grokChatJson({
            model: MODEL_FAST,
            system: `${flagSystem}\n\n${regenSuffix}`,
            user: flagUser,
            reasoningEffort: "none",
            jsonSchema: flagJsonSchema,
            timeoutMs: Math.min(FLAG_REGEN_MAX_MS, remainingMs),
          });
          regenMs = Date.now() - regenStarted;
          const regenChecked = checkFlagParas(parseFlagParas(regenRes));
          if (regenChecked.paras.length && !regenChecked.hardGated) {
            paras = regenChecked.paras;
            regenUsed = true;
            gated = false;
          } else {
            gated = checkedModel.scrubberTrip || regenChecked.hardGated || regenChecked.scrubberTrip;
            paras = [];
          }
        }
      }
      // A17: when the model and its redo both fail, no template reply. The student keeps their text and sees a short honest error.
      let fallback = false;
      if (!paras.length) {
        fallback = true;
        paras = [...CONTINUOUS_REPLY_FAILURE];
      }
      // A14: whether a Flow Check reply ends with a question is Pau's judgment; code no longer adds or moves one.
      const persistedParas = paras;
      const persistRes = await persistTypedTurns(persistedParas, flagId, true);
      const persistMs = persistRes.ms;
      const totalMs = Date.now() - started;
      serverTimingHeader = formatServerTimingHeader({
        authMs,
        loadMs,
        modelMs: modelMs + regenMs,
        persistMs,
        totalMs,
      });
      console.info("[coach-answer]", {
        mode: "answer",
        asked: body.mode,
        path: "flag-ask",
        flagType: fc.type,
        stage: body.stage,
        effort: "none",
        authMs,
        loadMs,
        modelMs,
        regenAttempted,
        regenUsed,
        regenMs,
        persistMs,
        conversationSaved: persistRes.saved,
        ms: totalMs,
        promptChars: flagUser.length,
        ...(clientPrev ? { clientPrev } : {}),
        ok: persistedParas.length > 0,
        gated,
        fallback,
        streamed: streaming,
      });
      const spokenText = persistedParas.length ? spokenFrom(persistedParas) : "";
      return {
        paras,
        ...(fallback ? { fallback: true } : {}),
        sources: [] as ResearchSource[],
        mode: "answer" as const,
        effort: "none" as const,
        gated,
        spoken: spokenText ? { text: spokenText, sig: signSpoken(paperId, spokenText) } : null,
        conversationSaved: persistRes.saved,
        ...(persistRes.saved
          ? {}
          : {
              conversationSaveError: {
                code: persistRes.errorCode ?? "write_failed",
                message: persistRes.errorMessage ?? "Pau's reply was generated, but this exchange could not be saved.",
              },
            }),
      };
    }
    // t213u #4: a question about an assigned reading we don't have the text of → look for the reading itself.
    const unread = unreadReadingNames({
      readings: paperCtx?.readings,
      missing: paperCtx?.missing,
      whereToGet: paperCtx?.whereToGet,
      mustInclude: paperCtx?.readback?.mustInclude,
      block,
    });
    const unreadTok = refTokens(unread.titles);
    const mentionsUnread =
      (unreadTok.some((t) => new RegExp(`\\b${t}\\b`, "i").test(body.message)) &&
        readingNameStartsResearch({ message: body.message, continuous: body.continuous === true })) ||
      (resolved === "summary" && unread.titles.length > 0) ||
      (/\b(?:the|my|our|this|that)\s+(?:chapter|reading|readings|article|textbook)\b/i.test(body.message) && unread.titles.length > 0);
    const mode =
      (resolved === "answer" || resolved === "summary" || resolved === "research" || resolved === "lost") && mentionsUnread && body.mode !== "interview" && body.mode !== "story"
        ? "reading"
        : resolved;
    // Research and reading turns search. Summaries of uploaded pages work from them (no search).
    // t218u: per-turn cap (2 research / 3 reading) plus a per-paper soft budget.
    const wantsSearch = mode === "research" || mode === "reading";
    const paperUsed = wantsSearch ? await paperSearchesUsed(paperId).catch(() => 0) : 0;
    const searchCap = wantsSearch ? turnSearchCap(paperUsed, mode === "reading" ? READING_SEARCH_CALLS : RESEARCH_SEARCH_CALLS) : 0;
    const search = wantsSearch && searchCap > 0;
    // QA 3:46/4:08 speed: research and reading synthesis run at low (source filter, support check and grounding are in code).
    const effort = mode === "reframe" ? "none" : mode === "reading" || mode === "research" ? "low" : turn.effort;
    emit(STATUS_ROTATION[mode === "reading" ? "reading" : mode === "research" ? "research" : mode === "summary" ? "summary" : "think"][0]!);
    const userJson = JSON.stringify({
      mode,
      stage: body.stage,
      section: body.section ?? "",
      coach_asked: body.ask ?? "",
      student_message: body.message,
      paper_context: block,
      ...(mode === "reading" ? { unread_readings: unread.titles } : {}),
      ...(wantsSearch && !search ? { web_search: "unavailable this turn: answer from general background and label it so" } : {}),
    });

    let paras: string[] = [];
    let sources: ResearchSource[] = [];
    // #79 ghost gate: the student's words, the assignment, the brief and the readings are allowed overlap,
    // and their own terms (their leader, their style, their question's words) are never "ghost wording".
    const askedLeader = leader ?? leaderAcross([body.message], "");
    const allowed = [body.message, body.ask ?? "", body.section ?? "", body.notes ?? "", block].join("\n");
    const topic = [body.message, body.notes ?? ""].join("\n");
    const ghostGate = (ps: string[]) => {
      let hits5 = 0;
      let hits8 = 0;
      let hitsFact = 0;
      let rule: string | null = null;
      for (const p of ps) {
        const r = ghostLeakCheck(p, ghost, allowed, topic);
        hits5 += r.hits5;
        hits8 += r.hits8;
        hitsFact += r.hitsFact ?? 0;
        if (!r.ok) rule ??= r.rule ?? "blocked";
      }
      return { ok: rule === null, rule, hits5, hits8, hitsFact };
    };
    const passesGhost = (t: string) => ghostLeakCheck(t, ghost, allowed, topic).ok;
    const salvage = (ps: string[]) => {
      if (!ghost) return null;
      const pr = pruneGhostParas(ps, passesGhost);
      return pr.length && ghostGate(pr).ok ? pr : null;
    };
    const ghostInfo: {
      on: boolean;
      blocked: boolean;
      rule: string | null;
      pruned: boolean;
      first: { rule: string | null; hits5: number; hits8: number; hitsFact: number } | null;
      regen: { ok: boolean; rule: string | null } | null;
      factsRetry: { leaderFacts: number } | null;
    } = { on: Boolean(ghost), blocked: false, rule: null, pruned: false, first: null, regen: null, factsRetry: null };
    let lastShape: { leaderFacts: number; aboutLeader: boolean } | null = null;
    let searches = 0;
    let path = "chat";
    let cache: "off" | "hit" | "miss" | "bypass" = "off";
    let quality:
      | { kept: number; dropped: string[]; retried: boolean; grounded?: boolean; none: boolean; capped: boolean; checks: string[] }
      | undefined;
    if ((wantsSearch || mode === "summary") && !continuousTurnStaysInChat({ continuous: body.continuous === true, message: body.message })) {
      path = search ? "responses+web_search" : "responses";
      // t213u #1: dev/test search cache (never in production): repeated test turns reuse results.
      const cacheKey =
        search && searchCacheOn()
          ? researchCacheKey({
              message: body.message,
              mode,
              stage: body.stage,
              section: body.section,
              context: block,
            })
          : null;
      const hit = cacheKey && !body.fresh ? await getCachedResearch(cacheKey) : null;
      if (cacheKey) cache = body.fresh ? "bypass" : hit ? "hit" : "miss";
      if (hit) {
        emit("Pulling it together…");
        paras = cleanPauParas(hit.text);
        sources = hit.sources;
      } else {
        const r = await grokResearch({
          system: coachAnswerSystem(mode, { plain: true }),
          user: userJson,
          effort,
          search,
          maxSearches: searchCap,
          timeoutMs: 45_000,
          // QA 5:32: on a research turn her first draft isn't the answer (the grounded pass writes it), so its
          // "Pulling it together…" waits until the checking step is done: searching → reading → writing.
          onStatus: streaming ? (line: string) => (mode !== "reading" && line === WRITING_LINE ? undefined : emit(line)) : undefined,
          topic: askTopic(body.message),
        });
        searches = r.searches ?? 0;
        const qmode = mode === "reading" ? "reading" : "research";
        const topicWords = (askTopic(body.message) ?? body.message).toLowerCase().split(/\W+/).filter((w) => w.length >= 5);
        // QA 4:08: fetch the cited pages so every bullet's attribution is checked against what the page says.
        const verify = async (rr: { raw: string; sources: ResearchSource[]; read: string[]; titles: Map<string, string> }) => {
          const cands = [...new Set([...lineUrls(rr.raw), ...rr.sources.map((x) => x.url), ...rr.read])].filter((u) => mayRead(u));
          emit(CHECKING_LINE);
          const fetched = await fetchEvidence(cands, { timeoutMs: 3_500, max: 8 });
          const offTopic = qmode === "research" ? offTopicPages(fetched, topicTerms(askTopic(body.message) ?? body.message)) : undefined;
          return { q: applySourceQuality(rr.raw, { mode: qmode, sources: rr.sources, read: rr.read, fetched, titles: rr.titles, offTopic }), fetched };
        };
        let q: QualityResult | null = null;
        const retried = false;
        let groundedUsed = false;
        let capped = false;
        // QA 5:32: grounded extraction. After the (max 2) searches, the example bullets are written ONLY from the
        // fetched text of passing pages, each tied to its page; the lead-name-on-page check stays as the final guard.
        const offTopicOf = (f: Map<string, { url: string; title: string; text: string }>) => (qmode === "research" ? offTopicPages(f, topicTerms(askTopic(body.message) ?? body.message)) : undefined);
        // QA 6:20: the background fallback: at most 2 widely documented examples (a named leader and what they
        // did), no sites, no figures; none when the model isn't sure (R2: never invent).
        let bgPromise: Promise<string[]> | null = null;
        // QA 6:35 #2/#3: mainstream styles come from the vetted table (no second model call); the model is
        // asked only for a style that isn't there, with whatever time is left in the ~20s budget.
        const style = askedStyle(body.message, [paperCtx?.decision?.pick, paperCtx?.decision?.answer]);
        const knownExamples = async (): Promise<string[]> => {
          const table = knownExamplesFor(style);
          if (table.length) return table;
          const left = TURN_BUDGET_MS - (Date.now() - started);
          if (left < 3_000) return [];
          const bgr = await grokResearch({
            system: `You help a student find examples for a paper (coaching only; never write their paper). No sources this turn. Give at most 2 bullets (each starting with "• "), each a widely documented real-world example of the leadership style they asked about (if the specific leader or setting they named is obscure, use well-known examples of that style instead; skip any style they set aside with "not" or "no"): the leader's full name, the organization, and in one sentence what they did. Use only examples covered widely in major business press or textbooks; if you aren't sure of one, leave it out (zero is fine). No numbers, dates, quotes or statistics. No site names or sources. Nothing else.`,
            user: JSON.stringify({ ask: body.message.slice(0, 500), style }),
            effort: "low",
            search: false,
            timeoutMs: Math.min(6_000, left),
          });
          return bgr.ok ? bgr.raw.split(/\n+/) : [];
        };
        const EXAMPLE_WORDS = [...topicWords, "ceo", "led", "leader", "company", "employees", "team", "president", "founder"];
        const grounded = async (
          read: string[],
          titles: Map<string, string> | undefined,
          pre?: Map<string, { url: string; title: string; text: string }>,
        ): Promise<QualityResult | null> => {
          const fetched = pre ?? (await fetchEvidence([...new Set(read)].filter((u) => mayRead(u)).slice(0, 6), { timeoutMs: 3_500, max: 6 }));
          const offTopic = offTopicOf(fetched);
          const pages = [...fetched.values()]
            .map((f) => ({ ...f, cite: citeUrl(f.url, f.text) }))
            .filter((f) => f.text.length > 200 && f.cite && !offTopic?.has(f.url))
            .map((f) => ({ url: f.cite!, site: sourceHost(f.cite!), title: f.title, excerpt: bestExcerpt(f.text, EXAMPLE_WORDS, 1800) }))
            .sort((x, y) => sourcePlaceRank(sourcePlace(y.url)) - sourcePlaceRank(sourcePlace(x.url)))
            .slice(0, 4);
          console.info("[coach-answer] grounded pages", JSON.stringify({ fetched: fetched.size, usable: pages.map((x) => `${x.site} (${x.excerpt.length})`) }));
          if (!pages.length) return null;
          // QA 6:35 #3: the rescue only runs when there's time left for it in the ~20s budget.
          const left = TURN_BUDGET_MS - (Date.now() - started);
          if (left < 6_000) {
            console.info("[coach-answer] grounded skipped (time)", left);
            return null;
          }
          emit(WRITING_LINE);
          const r3 = await grokResearch({
            system: `${coachAnswerSystem(mode, { plain: true })}\nWeb search is done for this turn. Write 1-3 example bullets using ONLY facts stated in the excerpts in "pages". Each bullet comes from one page: name the real leader (a person, by full name) and organization exactly as that excerpt does, say in one sentence what they did and how it fits the style asked about, and end with that page's site in square brackets, like [hbr.org]. Skip a page that has no named real-world example. Never add a fact, name, number or date that isn't in the excerpt. If no excerpt has a named example, write no bullets.`,
            user: JSON.stringify({ ...JSON.parse(userJson), pages }),
            effort: "low",
            search: false,
            timeoutMs: Math.min(9_000, left - 1_000),
          });
          if (!r3.ok) return null;
          console.info("[coach-answer] grounded draft", JSON.stringify(r3.raw.slice(0, 600)));
          return applySourceQuality(r3.raw, { mode: qmode, sources: pages.map((x) => ({ url: x.url, title: x.title || x.site })), read: pages.map((x) => x.url), fetched, titles, offTopic });
        };
        if (!r.ok && r.reason === "capped" && search) {
          capped = true;
          q = await grounded(r.read ?? [], r.titles);
        } else if (r.ok && search) {
          if (qmode === "research") {
            const cands = [...new Set([...lineUrls(r.raw), ...r.sources.map((x) => x.url), ...r.read])].filter((u) => mayRead(u));
            emit(CHECKING_LINE);
            const fetched = await fetchEvidence(cands, { timeoutMs: 3_000, max: 10 });
            // Her own tagged draft, checked (the fallback), and the grounded rewrite from the pages (preferred).
            const tagged = applySourceQuality(r.raw, { mode: qmode, sources: r.sources, read: r.read, fetched, titles: r.titles, offTopic: offTopicOf(fetched) });
            // Live (9552ba3): with page text read properly (JSON-LD), her checked draft usually keeps 1-3 bullets, and a
            // second model pass costs ~8s+ (over the ~20s budget). So the grounded pass runs when the check left nothing.
            // When the check kept nothing: the grounded pass and the labeled background run side by side (one wait).
            if (tagged.kept === 0) bgPromise = knownExamples();
            const fromPages = tagged.kept === 0 ? await grounded(r.read, r.titles, fetched) : null;
            q = fromPages && fromPages.kept > 0 ? fromPages : tagged;
            groundedUsed = q === fromPages;
          } else {
            q = (await verify(r)).q;
          }
          // QA 5:13: no second search pass. When nothing passes, she goes straight to labeled general background.
        }
        // QA 6:35 walk: a capped or failed search with nothing to check never falls through to the plain chat
        // (it wrote "[hbr.org]"-tagged bullets from memory). Nothing checked = the labeled-background path.
        if (!q && qmode === "research" && search) {
          if (!bgPromise) bgPromise = knownExamples();
          q = applySourceQuality("", { mode: qmode, sources: [], read: [], fetched: new Map(), titles: r.titles });
        }
        // QA 6:35 #4: every research turn ends its status lines on the writing step.
        if (qmode === "research") emit(WRITING_LINE);
        if (q) {
          const none = qmode === "research" && q.kept === 0;
          quality = {
            kept: q.kept,
            dropped: [...new Set(q.dropped.map((d) => `${d.why ?? "weak"}:${d.hosts.join("+")}`))].slice(0, 8),
            retried,
            grounded: groundedUsed,
            none,
            capped,
            checks: q.checks.map((c) => `${c.supported ? (c.retagged ? "RETAGGED" : "OK") : "DROPPED"} | ${c.bullet.slice(0, 90)} | tag ${c.tag} | ${c.page} | "${c.pageTitle.slice(0, 90)}"`),
          };
          if (none) {
            const lastQ = (r.ok ? r.text : "").split(/\n+/).map((l) => l.trim()).filter((l) => /\?\s*$/.test(l)).at(-1) ?? null;
            const background = await (bgPromise ?? knownExamples());
            paras = noGoodSourcesParas(q.dropped, lastQ, background);
            sources = [];
          } else {
            paras = cleanPauParas(q.text);
            sources = q.sources;
          }
          if (qmode === "research") paras = researchCloser(paras, paperCtx?.leader?.pick);
        } else if (r.ok) {
          paras = cleanPauParas(r.text);
          sources = r.sources;
          if (cacheKey)
            void putCachedResearch(cacheKey, {
              text: r.text,
              sources: r.sources,
              searches: r.searches,
            });
        }
      }
    }
    const isContinuous = body.continuous === true;
    let activeDoc: SharedPaperDocument | null =
      preloadedSharedDoc ??
      (isContinuous && body.demoDoc
        ? parseSharedDocument(typeof body.demoDoc === "string" ? body.demoDoc : JSON.stringify(body.demoDoc))
        : null);
    // Colton, Dec 14, 2026: a new paper starts in the chat, so its assignment arrives here. The first message that
    // states the assignment is saved and the Skeleton sections are built from it before Pau answers.
    let capturedDoc: { document: SharedPaperDocument; title: string | null } | null = null;
    if (isContinuous && authedSupabase && authedUserId && body.message.trim()) {
      try {
        const captured = await captureAssignmentFromChat(authedSupabase, {
          paperId,
          userId: authedUserId,
          message: body.message,
          doc: activeDoc,
          assignmentRawText: preloadedAssignmentRow?.raw_text ?? null,
          later: (task: () => Promise<void>) => after(task),
        });
        if (captured) {
          activeDoc = captured.document;
          capturedDoc = captured;
          preloadedAssignmentRow = {
            ...(preloadedAssignmentRow ?? {}),
            raw_text: body.message.trim(),
            requirements: captured.requirements,
          };
          sendEvent({ type: "document", docUpdated: true, document: captured.document });
        }
      } catch (e) {
        console.warn("[chat assignment] error", { name: (e as Error)?.name ?? "error" });
      }
    }
    let continuousPayload: ContinuousTurnPayload | null = null;
    let repliedToChat: string[] | null = null;
    let focusSectionIdForTurn: string | null = null;
    // The section this turn is about: the one Pau says she is moving to, else the one the student named or was on.
    const activeSectionIdFor = (final: string[]): string | null =>
      announcedSectionFor(final, activeDoc)?.id ?? focusSectionIdForTurn ?? sectionAfterClosed({ doc: activeDoc, message: body.message })?.id ?? null;
    let docUpdated = Boolean(capturedDoc);
    let turnDocument: SharedPaperDocument | null = capturedDoc?.document ?? null;
    let updatedTitle: string | null = capturedDoc?.title ?? null;
    let correctedFields: string[] = [];
    let demoOps: { studentOps: unknown[]; pauOps: unknown[] } | undefined = undefined;

    // Saves what the bookkeeping call found. It runs the moment that call answers (after her reply, reading her
    // final words so the line goes where she means, #472), and the saved Skeleton goes to the chat right away (#467).
    const applyTurn = async (payload: ContinuousTurnPayload | null): Promise<void> => {
      const corrections = extractAssignmentCorrections({
        message: body.message,
        modelPatch: payload?.assignmentPatch ?? null,
      });
      let appliedDocUpdated = false;
      if (authedSupabase && authedUserId && activeDoc) {
        const applied = await applyContinuousTurnSideEffects(authedSupabase, {
          paperId,
          userId: authedUserId,
          sharedDoc: activeDoc,
          assignmentRow: preloadedAssignmentRow,
          studentMessage: body.message,
          sectionHint: body.section ?? null,
          focusSectionId: focusSectionIdForTurn,
          payload,
          corrections,
          earlierStudentMessages: memoryTurns.filter((t) => t.who === "student").map((t) => t.text),
          assignmentCapturedThisTurn: Boolean(capturedDoc),
        });
        appliedDocUpdated = applied.docUpdated;
        docUpdated = docUpdated || applied.docUpdated;
        if (applied.docUpdated) turnDocument = applied.document;
        if (applied.updatedTitle) updatedTitle = applied.updatedTitle;
        correctedFields = applied.correctedFields;
      } else if (activeDoc && payload) {
        const planned = planContinuousDocumentOps({
          doc: activeDoc,
          studentMessage: body.message,
          sectionHint: body.section ?? null,
          focusSectionId: focusSectionIdForTurn,
          payload,
          earlierStudentMessages: memoryTurns.filter((t) => t.who === "student").map((t) => t.text),
          assignmentCapturedThisTurn: Boolean(capturedDoc),
        });
        demoOps = { studentOps: planned.studentOps, pauOps: planned.pauOps };
        appliedDocUpdated = planned.studentOps.length + planned.pauOps.length > 0;
        docUpdated = docUpdated || appliedDocUpdated;
        if (planned.nextTitle) updatedTitle = planned.nextTitle;
        correctedFields = corrections.correctedFields;
      } else {
        correctedFields = corrections.correctedFields;
      }
      if (appliedDocUpdated && turnDocument) sendEvent({ type: "document", docUpdated: true, document: turnDocument });
    };
    let applying: Promise<void> | null = null;
    let forceFlowCheck = false;
    const contStats = { usedFallback: false, retried: false, modelMs: 0, calls: 0, promptChars: 0, failure: null as string | null };
    // Where the wait for her first word goes: before the model call (sign-in, loading the paper) or in the model itself.
    let prepMs: number | null = null;
    let firstTextMs: number | null = null;
    if (!paras.length && isContinuous) {
      // "Let's do Flow Check" always starts it, whatever a model call would have said (#442).
      const flowAsk = flowCheckAsk({ message: body.message, doc: activeDoc });
      if (flowAsk) {
        paras = flowAsk.paras;
        forceFlowCheck = true;
      }
    }

    if (!paras.length && isContinuous) {
      path = "continuous";
      const priorStudentTexts = memoryTurns.filter((t) => t.who === "student").map((t) => t.text);
      const focusSection = focusSectionFor({ doc: activeDoc, turns: memoryTurns, message: body.message });
      focusSectionIdForTurn = focusSection?.id ?? null;
      const contSys = buildContinuousCoachSystem({ ghostGuidanceText: ghost ? ghostGuidance(ghost) : null });
      const skeletonShape = formatSkeletonContextForContinuousPrompt(activeDoc);
      // Beside the Skeleton: what the app already saved from their last messages, so she works with words they gave her.
      const savedRecently = savedFromRecentMessages(activeDoc, memoryTurns);
      const skeletonForPau = skeletonShape && savedRecently.length ? { ...skeletonShape, saved_from_recent_messages: savedRecently } : skeletonShape;
      const section = sectionInFocusFor({ doc: activeDoc, turns: memoryTurns, message: body.message, sectionHint: body.section ?? null })?.title ?? focusSection?.title ?? body.section ?? "";
      // The ghost copy check and the pasteable-prose check ask Pau to answer again; they never swap in text.
      const reviewReply = (draft: string[]) => {
        // Never their thesis stated for them: she answers again with the reason, so what streamed is what stays.
        if (draft.some((p) => p.split(/(?<=[.!?])\s+/).some((x) => THESIS_FOR_THEM.test(x)))) {
          if (!path.includes("→retry")) path += "→retry";
          return {
            note: "A sentence stated the student's thesis for them. Ask what they think it should say instead.",
            salvage: (p: string[]) => p.map((x) => x.split(/(?<=[.!?])\s+/).filter((y) => !THESIS_FOR_THEM.test(y)).join(" ")).filter(Boolean),
          };
        }
        // Never a paste-ready claim for their paper, even quoted as an example (#480): she answers again with the reason.
        const claimCtx = { studentTexts: [body.message, ...priorStudentTexts], topicText: `${block}\n${body.section ?? ""}` };
        const handsClaim = (t: string) => offeredPasteReadyClaim(t, claimCtx);
        if (draft.some(handsClaim)) {
          if (!path.includes("→retry")) path += "→retry";
          return {
            note: "A sentence stated the student's thesis for them: your draft offered a claim they could paste into their paper. Teach what makes their line stronger and let them write the stronger version.",
            salvage: (p: string[]) => p.map((x) => x.split(/(?<=[.!?]["”'’]?)\s+/).filter((y) => !handsClaim(y)).join(" ")).filter(Boolean),
          };
        }
        // A resend ask is answered with the earlier content; if the draft does not give it back, she answers again (#475).
        if (isResendAsk(body.message) && draft.length) {
          const savedTexts = (activeDoc?.sections ?? []).flatMap((x) => [...x.sentences.map((y) => y.text), ...x.notes.filter((n) => !n.addressed).map((n) => n.text)]);
          const lastPau = [...memoryTurns].reverse().filter((t) => t.who === "pau")[0]?.text ?? null;
          const earlier = earlierContentFor({ message: body.message, savedTexts: savedRecently.map((x) => x.text).length ? savedRecently.map((x) => x.text) : savedTexts.slice(-1), lastPauReply: lastPau });
          if (earlier.length && !replyReturnsContent(draft, earlier)) {
            if (!path.includes("→retry")) path += "→retry";
            return {
              note: `The student asked to hear earlier content again. Give it back once, in the words already there: ${earlier.map((x) => `"${x}"`).join(" ")}`,
              salvage: (p: string[]) => p,
            };
          }
        }
        const g = ghost && draft.length ? ghostGate(draft) : { ok: true, rule: null as string | null, hits5: 0, hits8: 0, hitsFact: 0 };
        if (!ghostInfo.first) ghostInfo.first = { rule: g.rule, hits5: g.hits5, hits8: g.hits8, hitsFact: g.hitsFact };
        if (!g.ok) {
          ghostInfo.blocked = true;
          ghostInfo.rule = g.rule;
          if (!path.includes("→retry")) path += "→retry";
          return { note: RETRY_INSTRUCTION, salvage: () => [] as string[] };
        }
        if (turn.intent === "write_request" && gateParas(draft, { afterWriteRequest: true, context: `${body.message} ${body.section ?? ""}`, seed: started, echo: body.message }).blocked) {
          if (!path.includes("→retry")) path += "→retry";
          return {
            note: "Your draft contained sentences the student could paste into their paper. Teach what that part has to do and ask for their own words instead.",
            salvage: (p: string[]) => gateParas(p, { afterWriteRequest: true, context: `${body.message} ${body.section ?? ""}`, seed: started, echo: body.message }).paras,
          };
        }
        return null;
      };
      // P1 #436: the structured turn runs at "none" so it finishes inside the budget.
      const contEffort: typeof effort = effort === "high" ? "low" : "none";
      const turnInput = {
          section,
          ask: body.ask ?? "",
          message: body.message,
          block,
          skeleton: skeletonForPau,
          progress: activeDoc ? progressForPau({ doc: activeDoc, turns: memoryTurns, message: body.message, sectionHint: body.section ?? null }) : null,
          turns: memoryTurns,
          ...(requestClientTurnId ? { clientTurnId: requestClientTurnId } : {}),
        };
      // Pau's words go to the student as they are written, except where a paste check could still pull them back.
      // With a ghost script they go out sentence by sentence, each only after the text so far passes the copy
      // check and states no thesis for them, so a reply that needs redoing never shows the part that failed.
      const streamWords = streaming && turn.intent !== "write_request";
      const gate = streamWords && ghost
        ? createStreamGate({
            send: (text) => sendEvent({ type: "delta", text }),
            sendReset: () => sendEvent({ type: "reset" }),
            allows: (soFar) =>
              passesGhost(soFar) &&
              !soFar.split(/(?<=[.!?])\s+/).some((x) => THESIS_FOR_THEM.test(x)) &&
              !offeredPasteReadyClaim(soFar, { studentTexts: [body.message, ...priorStudentTexts], topicText: `${block}\n${body.section ?? ""}` }),
          })
        : null;
      prepMs = Date.now() - started;
      const run = await runContinuousTurn({
        call: (a) =>
          a.schema
            ? grokChatJson({ model: MODEL_FAST, system: a.system, user: a.user, reasoningEffort: a.effort, jsonSchema: a.schema, timeoutMs: a.timeoutMs, conversationId: paperId })
            : a.onDelta
              ? grokChatTextStream({ model: MODEL_FAST, system: a.system, user: a.user, reasoningEffort: a.effort, timeoutMs: a.timeoutMs, conversationId: paperId, onDelta: a.onDelta })
              : grokChatText({ model: MODEL_FAST, system: a.system, user: a.user, reasoningEffort: a.effort, timeoutMs: a.timeoutMs, conversationId: paperId }),
        replySystem: contSys,
        captureSystem: buildContinuousCaptureSystem(),
        replyUser: replyInputFor(turnInput),
        captureUser: captureInputFor(turnInput),
        doc: activeDoc,
        message: body.message,
        priorStudentTexts,
        effort: contEffort,
        replyMs: effort === "high" ? 20_000 : 12_000,
        retryMs: 9_000,
        review: reviewReply,
        ...(streamWords
          ? {
              onDelta: (text: string) => {
                firstTextMs ??= Date.now() - started;
                if (gate) gate.push(text);
                else sendEvent({ type: "delta", text });
              },
              onReset: () => (gate ? gate.reset() : sendEvent({ type: "reset" })),
            }
          : {}),
        // Only words the student already saw stream are announced; a reply held back for a check goes out in `done`.
        ...(streamWords
          ? {
              onReply: (final: string[]) => {
                // Her final reply has passed every check, so whatever was held back goes out now.
                gate?.flush();
                repliedToChat = final;
                // The page address can follow the section as soon as her words are final, not when the bookkeeping is done.
                sendEvent({ type: "reply", paras: final, activeSectionId: activeSectionIdFor(final) });
              },
            }
          : {}),
        onCapture: (saved: ContinuousTurnPayload) => {
          applying = applyTurn(saved).catch(() => undefined);
        },
        stats: contStats,
      });
      continuousPayload = run.payload;
      paras = run.paras;
      if (ghostInfo.blocked) ghostInfo.regen = { ok: !run.failed, rule: run.failed ? "empty" : null };
    } else if (!paras.length) {
      if (path !== "chat") path += "→chat";
      // #79 (QA 6:15 PM): content answers ("answer") come back structured (readings, background facts, one question).
      const structured = mode === "answer";
      const baseSys = structured ? `${coachAnswerSystem("answer")}\n\n${COACH_ANSWER_STRUCTURED}` : coachAnswerSystem(mode);
      const chatSys = ghost ? `${baseSys}\n\n${ghostGuidance(ghost)}` : baseSys;
      const chatUser = structured
        ? JSON.stringify({ ...JSON.parse(userJson), student_leader: askedLeader ?? "", student_style: style ?? "", readings: readings.map((r) => ({ id: r.id, title: r.title, author: r.author, key_points: r.points })) })
        : userJson;
      const schema = structured
        ? {
            type: "object",
            additionalProperties: false,
            properties: {
              explain: { type: "string" },
              readingPoints: {
                type: "array",
                items: { type: "object", additionalProperties: false, properties: { text: { type: "string" }, readingId: { type: "string" } }, required: ["text", "readingId"] },
              },
              leaderFacts: { type: "array", items: { type: "string" } },
              question: { type: "string" },
            },
            required: ["explain", "readingPoints", "leaderFacts", "question"],
          }
        : { type: "object", additionalProperties: false, properties: { paras: { type: "array", items: { type: "string" } } }, required: ["paras"] };
      const chatOnce = async (eff: typeof effort, timeoutMs: number, extra = "") => {
        const res = await grokChatJson({
          model: MODEL_FAST,
          system: extra ? `${chatSys}\n\n${extra}` : chatSys,
          user: chatUser,
          reasoningEffort: eff,
          jsonSchema: { name: "coach_answer", schema },
          timeoutMs,
        });
        if (!res.ok) return [];
        try {
          const j = JSON.parse(res.text) as Record<string, unknown>;
          if (structured) {
            const shaped = shapeStructuredAnswer({ raw: j, readings, leader: askedLeader, message: body.message });
            lastShape = shaped;
            return shaped.paras.map((p) => cleanCoachAnswer([p], { mode: "answer", message: body.message })[0] ?? "").filter(Boolean);
          }
          // Never their thesis stated for them ("Your paper will argue…").
          return cleanPauParas(j.paras)
            .map((p) => p.split(/(?<=[.!?])\s+/).filter((x) => !THESIS_FOR_THEM.test(x)).join(" "))
            .filter(Boolean);
        } catch {
          return [];
        }
      };
      // Probing turns (low): ~8-10 s usually, but some ran past 15 s on the preview. Give low 11 s, then
      // one quick pass at none (7 s) instead of the canned fallback.
      const chatMs = effort === "high" ? 20_000 : effort === "low" ? 11_000 : 7_000;
      paras = await chatOnce(effort, chatMs);
      if (!paras.length && effort === "low") {
        path += "→none";
        paras = await chatOnce("none", 7_000);
      }
      // #79: never the ghost's sentences (distinctive runs only); a structured answer keeps its clean parts;
      // one retry after a block, or when a question about their leader came back with no leader facts.
      const first = ghost && paras.length ? ghostGate(paras) : { ok: true, rule: null as string | null, hits5: 0, hits8: 0, hitsFact: 0 };
      ghostInfo.first = { rule: first.rule, hits5: first.hits5, hits8: first.hits8, hitsFact: first.hitsFact };
      let blockedG = !first.ok;
      if (blockedG) {
        ghostInfo.blocked = true;
        ghostInfo.rule = first.rule;
        const pr = structured ? salvage(paras) : null;
        if (pr) {
          paras = pr;
          ghostInfo.pruned = true;
          blockedG = false;
        }
      }
      const shape1 = lastShape as { leaderFacts: number; aboutLeader: boolean } | null;
      const hasFacts = (ps: string[]) => ps.some((p) => p.startsWith(BACKGROUND_LABEL));
      const noFacts = Boolean(structured && shape1?.aboutLeader && (shape1.leaderFacts === 0 || !hasFacts(paras)));
      if (blockedG || noFacts) {
        path += "→retry";
        let again = await chatOnce(effort === "high" ? "low" : effort, chatMs, [blockedG ? RETRY_INSTRUCTION : "", noFacts ? FACTS_RETRY_INSTRUCTION : ""].filter(Boolean).join("\n\n"));
        const shape2 = lastShape as { leaderFacts: number; aboutLeader: boolean } | null;
        const g2 = again.length && ghost ? ghostGate(again) : null;
        let regenOk = again.length > 0 && (!g2 || g2.ok);
        let regenRule: string | null = again.length ? (g2?.rule ?? null) : "empty";
        if (!regenOk && again.length && structured) {
          const pr = salvage(again);
          if (pr) {
            again = pr;
            regenOk = true;
            regenRule = `${regenRule}:pruned`;
          }
        }
        ghostInfo.regen = { ok: regenOk, rule: regenRule };
        const retryFacts = (shape2?.leaderFacts ?? 0) > 0 && hasFacts(again);
        if (noFacts) ghostInfo.factsRetry = { leaderFacts: retryFacts ? (shape2?.leaderFacts ?? 0) : 0 };
        if (regenOk && (!noFacts || retryFacts)) paras = again;
        else if (noFacts && askedLeader && (regenOk || !blockedG)) paras = noFactsReply(askedLeader);
        else if (blockedG) paras = [];
      }
    }

    // #79: research and summary replies never carry the ghost's sentences either (failing paragraphs drop).
    if (ghost && path !== "chat" && !path.includes("→chat") && paras.length && !ghostGate(paras).ok) {
      ghostInfo.blocked = true;
      paras = paras.filter(passesGhost);
      ghostInfo.pruned = true;
    }

    // An unlabeled submission after "write it for me" is set aside. Teaching and labeled examples stay.
    const names = [paperCtx?.leader?.pick, ...(body.message.match(/\b[A-Z][a-z]{2,}\b/g) ?? [])].filter((n): n is string => Boolean(n));
    // Grounding (side answers): requirement counts only from the assignment; reading claims labeled when we lack the text.
    let grounded = { fixedCounts: [] as string[], labeled: 0 };
    // Her streamed words are final: the grounding relabel and the domain respacing never rewrite a chat reply.
    const chatReplyAsWritten = isContinuous && path.startsWith("continuous");
    if (mode !== "research" && mode !== "reframe" && paras.length && !chatReplyAsWritten) {
      const g = groundParas(paras, {
        source: `${block}\n${body.section ?? ""}`,
        unreadRefs: unread.titles,
      });
      paras = g.paras;
      grounded = { fixedCounts: g.fixedCounts, labeled: g.labeled };
      // In the chat, a line built from the assignment and the student's own words needs no "I don't have your copy" label.
      if (isContinuous) {
        const skeletonText = (activeDoc?.sections ?? []).flatMap((x) => [...x.sentences.map((y) => y.text), ...x.notes.map((y) => y.text)]).join("\n");
        paras = dropGroundedReadingLabel(paras, `${block}\n${body.message}\n${skeletonText}\n${memoryTurns.filter((t) => t.who === "student").map((t) => t.text).join("\n")}`);
      }
    }
    const gate = gateParas(paras, {
      afterWriteRequest: turn.intent === "write_request",
      context: `${body.message} ${body.section ?? ""}`,
      names,
      seed: started,
      echo: body.message,
    });
    paras = gate.paras;
    if (paras.some((p) => !assertCoachingOnly(p).ok)) paras = [];

    // t213u #4: no pirated copies; a reading reply always invites their own scan or PDF.
    let blocked = 0;
    if (search) {
      const d = dropBlocked(sources, paras);
      sources = d.sources;
      paras = d.paras;
      blocked = d.dropped;
    }
    if (mode === "reading" && paras.length) paras = withUploadInvite(paras);
    if (!chatReplyAsWritten) paras = paras.map(joinSpacedDomains);

    // Only links that resolve (the same checker the voice relay uses for show_sources).
    if (sources.length) {
      if (!quality) emit(CHECKING_LINE);
      try {
        sources = (await Promise.race([checkLinks(sources.slice(0, 5)), new Promise<ResearchSource[]>((res) => setTimeout(() => res(sources.slice(0, 4)), 2500))])).slice(0, 4);
      } catch {
        sources = sources.slice(0, 4);
      }
    }

    const paperSearches = wantsSearch ? await addPaperSearches(paperId, paperUsed, searches).catch(() => paperUsed + searches) : null;
    if (quality?.checks.length) console.info("[coach-answer] attribution", JSON.stringify({ paper: paperId.slice(0, 8), mode, checks: quality.checks }));
    console.info("[coach-answer]", {
      mode,
      asked: body.mode,
      intent: turn.intent,
      effort,
      path,
      searches,
      searchCap: wantsSearch ? searchCap : undefined,
      quality,
      cited: sources.map((s) => sourceHost(s.url)),
      paperSearches: paperSearches ?? undefined,
      cache,
      blocked,
      sources: sources.length,
      // #79's log keys (ghost gate) next to the prose gate.
      gate: { prose: gate.blocked ? gate.reason : "pass", rule: ghostInfo.first?.rule ?? null, hits5: ghostInfo.first?.hits5 ?? 0, hits8: ghostInfo.first?.hits8 ?? 0, hitsFact: ghostInfo.first?.hitsFact ?? 0 },
      ghostBlocked: ghostInfo.blocked,
      pruned: ghostInfo.pruned,
      regen: ghostInfo.regen,
      factsRetry: ghostInfo.factsRetry,
      grounded: grounded.fixedCounts.length || grounded.labeled ? { counts: grounded.fixedCounts.length, labeled: grounded.labeled } : "ok",
      asksDropped: 0,
      stage: body.stage,
      ms: Date.now() - started,
      ok: paras.length > 0,
      streamed: streaming,
      ghost: ghostInfo.on,
      ...(path.startsWith("continuous")
        ? continuousLogFields(contStats)
        : continuousLogFields({ usedFallback: false, retried: false, modelMs: 0, calls: 0, promptChars: 0, failure: null })),
      ...(prepMs !== null ? { prepMs, firstTextMs, ...(clientPrev ? { clientPrev } : {}) } : {}),
      // Words the chat already showed that a later check changed (they are cleared and shown again): logged so a walk shows why (#474).
      ...(repliedToChat && (repliedToChat as string[]).join("\n\n") !== paras.join("\n\n") ? { changedAfterReply: true } : {}),
      // Every request logs its path and total time, so a slow turn outside the chat path is visible too.
      requestPath: path,
      totalMs: Date.now() - started,
    });
    if (path.startsWith("continuous")) {
      serverTimingHeader = formatContinuousServerTiming({ authMs, loadMs, modelMs: contStats.modelMs, totalMs: Date.now() - started });
    }
    if (isContinuous) await (applying ?? applyTurn(continuousPayload));

    // If a later check changed words the chat already showed, show the final words, so the chat, the saved turn and the answer match.
    const shownInChat = repliedToChat as string[] | null;
    if (shownInChat && shownInChat.join("\n\n") !== paras.join("\n\n")) {
      sendEvent({ type: "reset" });
      sendEvent({ type: "delta", text: paras.join("\n\n") });
      sendEvent({ type: "reply", paras, activeSectionId: activeSectionIdFor(paras) });
    }
    const persistRes = await persistTypedTurns(paras, null, true);
    if (!persistRes.saved) {
      sendEvent({
        type: "save_error",
        code: persistRes.errorCode ?? "write_failed",
        message: persistRes.errorMessage ?? "Pau's reply was generated, but this exchange could not be saved.",
      });
    }
    // Voice on: the relay speaks exactly these words (signed for this paper), so research turns run here with tools and the voice says the result.
    const spokenText = paras.length ? spokenFrom(paras) : "";
    const spoken = spokenText ? { text: spokenText, sig: signSpoken(paperId, spokenText) } : null;
    const continuousExtra = isContinuous
      ? {
          docUpdated,
          ...(turnDocument ? { document: turnDocument } : {}),
          updatedTitle,
          correctedFields,
          readyForFlowCheck:
            forceFlowCheck ||
            (continuousPayload?.readyForFlowCheck === true && (activeDoc?.sections.every(sectionHasStudentText) ?? false)),
          activeSectionId: activeSectionIdFor(paras),
          ...(demoOps ? { demoOps } : {}),
        }
      : {};
    return { paras, sources, mode, effort, gated: gate.blocked, spoken, conversationSaved: persistRes.saved, ...(persistRes.saved ? {} : { conversationSaveError: { code: persistRes.errorCode ?? "write_failed", message: persistRes.errorMessage ?? "Pau's reply was generated, but this exchange could not be saved." } }), ...(paperSearches !== null ? { searches, paperSearches, cited: sources.map((s) => sourceHost(s.url)) } : {}), ...continuousExtra };
  };

  if (!streaming && !body.flagContext) {
    try {
      return NextResponse.json(await compute(() => undefined));
    } catch (err) {
      console.error("[coach-answer] turn error", {
        paperId,
        name: err instanceof Error ? err.name : "Error",
        message: err instanceof Error ? err.message : "turn failure",
      });
      const studentSave = await persistTypedTurns([], null, true);
      return NextResponse.json(
        {
          paras: [],
          sources: [],
          mode: body.mode,
          effort: "none",
          gated: false,
          spoken: null,
          generationFailed: true,
          studentSaved: studentSave.saved,
          conversationSaved: studentSave.saved,
          ...(studentSave.saved
            ? {}
            : {
                conversationSaveError: {
                  code: studentSave.errorCode ?? "write_failed",
                  message: studentSave.errorMessage ?? "Your message could not be saved.",
                },
              }),
        },
        { status: 500 },
      );
    }
  }
  if (!streaming) {
    try {
      const payload = await compute(() => undefined);
      return NextResponse.json(
        payload,
        serverTimingHeader ? { headers: { "Server-Timing": serverTimingHeader } } : undefined,
      );
    } catch (err) {
      console.error("[coach-answer] flag turn error", {
        paperId,
        name: err instanceof Error ? err.name : "Error",
        message: err instanceof Error ? err.message : "flag turn failure",
      });
      const studentSave = await persistTypedTurns([], body.flagContext?.id?.trim() || null, true);
      return NextResponse.json(
        {
          paras: [],
          sources: [],
          mode: body.mode,
          effort: "none",
          gated: false,
          spoken: null,
          generationFailed: true,
          studentSaved: studentSave.saved,
          conversationSaved: studentSave.saved,
          ...(studentSave.saved
            ? {}
            : {
                conversationSaveError: {
                  code: studentSave.errorCode ?? "write_failed",
                  message: studentSave.errorMessage ?? "Your message could not be saved.",
                },
              }),
        },
        { status: 500 },
      );
    }
  }
  // NDJSON: {"type":"status","text":"Searching for …"} lines while she works, then {"type":"done", ...answer}.
  const enc = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let last = "";
      const send = (o: unknown) => controller.enqueue(enc.encode(`${JSON.stringify(o)}\n`));
      const emit = (text: string) => {
        if (!text || text === last) return;
        last = text;
        send({ type: "status", text });
      };
      // Heartbeat: a long think between steps never looks like a dead connection to the browser.
      const beat = setInterval(() => send({ type: "tick" }), 5_000);
      try {
        send({ type: "done", ...(await compute(emit, send)) });
      } catch (err) {
        console.error("[coach-answer] stream error", {
          paperId,
          name: err instanceof Error ? err.name : "Error",
          message: err instanceof Error ? err.message : "stream failure",
        });
        const studentSave = await persistTypedTurns([], body.flagContext?.id?.trim() || null, true);
        if (!studentSave.saved) {
          send({
            type: "save_error",
            code: studentSave.errorCode ?? "write_failed",
            message: studentSave.errorMessage ?? "Your message could not be saved.",
          });
        }
        send({
          type: "done",
          paras: [],
          sources: [],
          mode: body.mode,
          effort: "none",
          gated: false,
          spoken: null,
          generationFailed: true,
          studentSaved: studentSave.saved,
          conversationSaved: studentSave.saved,
          ...(studentSave.saved
            ? {}
            : {
                conversationSaveError: {
                  code: studentSave.errorCode ?? "write_failed",
                  message: studentSave.errorMessage ?? "Your message could not be saved.",
                },
              }),
        });
      }
      clearInterval(beat);
      controller.close();
    },
  });
  return new Response(stream, {
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      // #466: no CDN compression or transform, which held small lines back and sent some replies whole at the end.
      "cache-control": "no-store, no-transform",
      "content-encoding": "none",
      "x-accel-buffering": "no",
    },
  });
}
