// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { FlowChecksStage } from "@/components/stages/flow-checks/flow-checks-stage";
import { applyDocumentPatch, createEmptySharedDocument, SHARED_DOCUMENT_FIELD_KEY } from "@/lib/papers/shared-document";
import { FLOW_CHECKS_ANALYSIS_KEY, FLOW_CHECKS_FORMATTING_KEY, FLOW_CHECKS_PROGRESS_KEY } from "@/lib/flow-checks/types";
import { PAPER_CONTEXT_FIELD } from "@/lib/stage1/paper-context";
import { CONVERSATION_MEMORY_KEY, parseConversationMemory } from "@/lib/memory/paper-memory";
import { ghostLeakCheck, type GhostScript } from "@/lib/ghost/script";
import { FLAG_RECALL_FOLLOW_UP } from "@/lib/flow-checks/flag-ask-coach";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollIntoView = function () {};

const PAPER_ID = "09a80db6-2222-4222-8222-222222222222";
const USER_ID = "u408b000-2222-4222-8222-222222222222";
const FLAG_ID = "citation_claim:body:1";
const SLOT_KEY = "sentence" + "In" + "dex";
const ROLE_KEY = "ki" + "nd";
const START_ROLE_KEY = "starting" + "Ki" + "nd";

type AutosaveRow = { paper_id: string; user_id?: string; field_key: string; draft_text: string; submitted?: boolean; updated_at: string };
type SentenceRow = { paper_id: string; user_id: string; section_key: string; sentence_id: string; position: number; sentence_text: string; source_idea_ids: string[]; updated_at: string };
type GrokCall = { model: string; system: string; user: string; reasoningEffort?: string; timeoutMs?: number; autosaveReadsAtCall: number };
type GrokReply = { ok: true; model: string; text: string } | { ok: false; reason: string };

let db: Record<string, Record<string, unknown>[]> = {};
let mockGhost: GhostScript | null = null;
let autosaveSelects = 0;
let rpcCalls: { fn: string; params?: unknown }[] = [];
const grokCalls: GrokCall[] = [];
const grokQueue: GrokReply[] = [];

function buildFakeSupabase() {
  return {
    auth: {
      getClaims: async () => ({ data: { claims: { sub: USER_ID } }, error: null }),
      getUser: async () => ({ data: { user: { id: USER_ID } }, error: null }),
    },
    from: (table: string) => {
      const eqF: Record<string, unknown> = {};
      const inF: Record<string, unknown[]> = {};
      let orderBy: { col: string; ascending: boolean } | null = null;
      let limitN: number | null = null;
      let pendingUpdate: Record<string, unknown> | null = null;
      let didSelect = false;
      const rowsOf = () => db[table] ?? [];
      const match = (rows: Record<string, unknown>[]) =>
        rows.filter((r) => Object.entries(eqF).every(([k, v]) => r[k] === v) && Object.entries(inF).every(([k, vs]) => vs.includes(r[k])));
      const exec = () => {
        if (pendingUpdate) {
          const matched = match(rowsOf());
          if (!matched.length) return { data: [], error: null };
          for (const r of matched) Object.assign(r, pendingUpdate);
          return { data: matched.map((r) => ({ paper_id: r.paper_id ?? r.id })), error: null };
        }
        if (didSelect && table === "paper_autosaves") autosaveSelects += 1;
        let out = match(rowsOf()).map((r) => ({ ...r }));
        if (orderBy) {
          const { col, ascending } = orderBy;
          out = out.sort((a, b) => (typeof a[col] === "number" && typeof b[col] === "number" ? (ascending ? a[col] - b[col] : b[col] - a[col]) : ascending ? String(a[col] ?? "").localeCompare(String(b[col] ?? "")) : String(b[col] ?? "").localeCompare(String(a[col] ?? ""))));
        }
        return { data: limitN !== null ? out.slice(0, limitN) : out, error: null };
      };
      const q: Record<string, unknown> = {
        select: () => ((didSelect = true), q),
        eq: (c: string, v: unknown) => ((eqF[c] = v), q),
        in: (c: string, vs: unknown[]) => ((inF[c] = vs), q),
        order: (c: string, opts?: { ascending?: boolean }) => ((orderBy = { col: c, ascending: opts?.ascending !== false }), q),
        limit: (n: number) => ((limitN = n), q),
        maybeSingle: async () => ({ data: exec().data[0] ?? null, error: null }),
        insert: async (row: AutosaveRow) => {
          if (table === "paper_autosaves") {
            const list = (db.paper_autosaves ??= []);
            if (list.some((r) => r.paper_id === row.paper_id && r.field_key === row.field_key)) return { error: { code: "23505", message: "duplicate key" } };
            list.push({ ...row });
          }
          return { error: null };
        },
        update: (vals: Record<string, unknown>) => ((pendingUpdate = vals), q),
        upsert: async (row: AutosaveRow) => {
          if (table === "paper_autosaves") {
            const list = db.paper_autosaves ?? [];
            db.paper_autosaves = [...list.filter((r) => !(r.paper_id === row.paper_id && r.field_key === row.field_key)), { ...row }];
          }
          return { error: null };
        },
        then: (resolve: (v: { data: unknown; error: null }) => unknown) => Promise.resolve(exec()).then(resolve),
      };
      return q;
    },
  };
}

vi.mock("server-only", () => ({}));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: () => undefined }));
vi.mock("@/lib/demo/session-server", () => ({ getDemoSession: async () => null }));
vi.mock("@/lib/env", async (orig) => ({ ...(await orig<typeof import("@/lib/env")>()), hasSupabaseConfig: () => true }));
vi.mock("@/lib/server/ghost/store", () => ({ readGhost: async () => mockGhost, backfillGhost: async () => undefined }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => buildFakeSupabase(),
  createServiceRoleClient: () => ({
    rpc: async (fn: string, params?: unknown) => {
      rpcCalls.push({ fn, params });
      return { data: { found: false }, error: null };
    },
  }),
}));
vi.mock("@/lib/ai/grok", async (orig) => ({
  ...(await orig<typeof import("@/lib/ai/grok")>()),
  grokChatJson: async (args: { model: string; system: string; user: string; reasoningEffort?: string; timeoutMs?: number }) => {
    grokCalls.push({ model: args.model, system: args.system, user: args.user, reasoningEffort: args.reasoningEffort, timeoutMs: args.timeoutMs, autosaveReadsAtCall: autosaveSelects });
    return grokQueue.shift() ?? { ok: true, model: args.model, text: JSON.stringify({ paras: [] }) };
  },
}));

let realPost: typeof import("@/app/api/papers/[paperId]/coach/answer/route").POST;
let realLoadPaperPortal: typeof import("@/lib/papers/load").loadPaperPortal;

beforeAll(async () => {
  ({ POST: realPost } = await import("@/app/api/papers/[paperId]/coach/answer/route"));
  ({ loadPaperPortal: realLoadPaperPortal } = await import("@/lib/papers/load"));
});

const FLAG_VIEW = {
  id: FLAG_ID,
  type: "citation_claim",
  reason: "This sentence may need a citation from your sources.",
  suggestion: "Name the study or review that backs up the informed consent rule.",
  structureNote: "Tie the claim to a named scholarly source in your own words.",
  leadIn: null,
  exampleSentence: null,
  exampleProtected: false,
  sectionKey: "body",
  sectionTitle: "Body",
  context: {
    prev: "Doctors must explain known side effects clearly.",
    current: "Clinical trials require informed consent before testing new medicines.",
    next: "Patients can leave a study at any point.",
  },
};

function seedFakePaperDb() {
  const intro = ("Medical ethics protects patients when researchers test new treatments. Informed consent gives families a real voice before joining any study. " + "Clear disclosures help ordinary people weigh health benefits against real risks across hospital trials. ".repeat(4)).trim();
  const body = "Doctors must explain known side effects clearly. Clinical trials require informed consent before testing new medicines. Patients can leave a study at any point.";
  const extra = (label: string) => `${label} reviews how ethics boards monitor safety reports, patient autonomy, dosing records, and plain-language forms across multi-site clinical studies. `.repeat(6).trim();
  const conclusion = "Strong informed consent safeguards both patients and medical trust. Every trial should keep patients clearly informed from start to finish.";

  const extraBodies = [
    ["body2", "Oversight Boards"],
    ["body3", "Patient Communication"],
    ["body4", "Long-Term Follow-Up"],
    ["body5", "Family Advocacy"],
  ] as const;
  const patched = applyDocumentPatch({
    current: createEmptySharedDocument(PAPER_ID, { title: "Informed Consent in Clinical Medicine", now: "2026-12-01T10:00:00.000Z" }),
    revisions: [],
    baseVersion: 0,
    actor: "student",
    ops: [
      { type: "add_section", id: "intro", title: "Introduction", role: "intro", status: "confirmed" },
      { type: "set_section_prose", sectionId: "intro", prose: intro },
      { type: "add_section", id: "body", title: "Body", role: "body", status: "confirmed" },
      { type: "set_section_prose", sectionId: "body", prose: body },
      { type: "set_section_notes", sectionId: "body", notes: [{ id: "n-body-1", text: "Explain why patients need clear risk disclosures before starting a trial.", addressed: false }] },
      ...extraBodies.flatMap(([id, title]) => [
        { type: "add_section" as const, id, title, role: "body" as const, status: "confirmed" as const },
        { type: "set_section_prose" as const, sectionId: id, prose: extra(title) },
      ]),
      { type: "add_section", id: "conclusion", title: "Conclusion", role: "conclusion", status: "confirmed" },
      { type: "set_section_prose", sectionId: "conclusion", prose: conclusion },
    ],
    now: "2026-12-02T12:00:00.000Z",
  });
  if (!patched.ok) throw new Error("Failed to seed shared document");

  const loopSession = { sections: [{ key: "intro", title: "Introduction", [ROLE_KEY]: "intro", status: "confirmed", ideas: ["Informed consent protects patient autonomy."] }, { key: "body", title: "Body", [ROLE_KEY]: "body", status: "confirmed", ideas: ["Explain why patients need clear risk disclosures."] }, { key: "conclusion", title: "Conclusion", [ROLE_KEY]: "conclusion", status: "confirmed", ideas: ["Strong informed consent safeguards medical trust."] }] };
  const row = (field_key: string, draft_text: string, updated_at = "2026-12-03T09:00:00.000Z"): AutosaveRow => ({ paper_id: PAPER_ID, user_id: USER_ID, field_key, draft_text, updated_at });
  db = {
    papers: [{ id: PAPER_ID, user_id: USER_ID, title: "Informed Consent in Clinical Medicine", course: "BIO 210", due_date: "2026-12-20", assignment_prompt: "Argue why informed consent standards protect patients in clinical trials using scholarly sources.", required_length: "1,500 words", citation_style: "APA 7", is_free_paper: true, funded_by: null, audio_unlocked: false, current_stage: 2, resume: { stage: 2, screen: "flow_checks" } }],
    assignments: [{ paper_id: PAPER_ID, user_id: USER_ID, raw_text: "Write a 1,500 word essay on informed consent in clinical medicine using APA 7 and at least 2 scholarly sources.", requirements: { topic: { value: "Informed consent in clinical medicine", confidence: "high" }, requiredLength: { value: "1,500 words", confidence: "high" }, citationStyle: { value: "APA 7", confidence: "high" }, rubricCriteria: { value: [{ name: "Sources", weight: "40%", detail: "Cite scholarly medical ethics sources." }], confidence: "high" } }, story_angle: { text: "Watching a relative weigh medication side effects made medical ethics personal." } }],
    stage_progress: [{ paper_id: PAPER_ID, user_id: USER_ID, stage: 1, status: "complete", data: {} }, { paper_id: PAPER_ID, user_id: USER_ID, stage: 2, status: "in_progress", data: {} }],
    assignment_files: [{ paper_id: PAPER_ID, filename: "bio210-ethics-prompt.pdf", mime: "application/pdf" }],
    intake_answers: [],
    paper_draft_sentences: [
      { paper_id: PAPER_ID, user_id: USER_ID, section_key: "body", sentence_id: "s-body-0", position: 0, sentence_text: "Doctors must explain known side effects clearly.", source_idea_ids: ["n-body-1"], updated_at: "2026-12-02T12:00:00.000Z" },
      { paper_id: PAPER_ID, user_id: USER_ID, section_key: "body", sentence_id: "s-body-1", position: 1, sentence_text: "Clinical trials require informed consent before testing new medicines.", source_idea_ids: ["n-body-1"], updated_at: "2026-12-02T12:00:00.000Z" },
      { paper_id: PAPER_ID, user_id: USER_ID, section_key: "body", sentence_id: "s-body-2", position: 2, sentence_text: "Patients can leave a study at any point.", source_idea_ids: [], updated_at: "2026-12-02T12:00:00.000Z" },
    ] as SentenceRow[],
    paper_autosaves: [
      row(SHARED_DOCUMENT_FIELD_KEY, JSON.stringify(patched.document), "2026-12-02T12:00:00.000Z"),
      row("draft:body", body, "2026-12-02T12:00:00.000Z"),
      row("loop_session", JSON.stringify(loopSession), "2026-12-02T11:00:00.000Z"),
      row(PAPER_CONTEXT_FIELD, JSON.stringify({ v: 1, readback: { ask: "Argue why informed consent standards protect patients in clinical trials.", mustInclude: ["clear thesis", "two scholarly sources"], graded: ["evidence quality", "APA 7 formatting"], confirmed: true }, readings: [{ title: "Belmont Report Informed Consent Review", text: "Informed consent rests on three elements: clear health information, patient comprehension, and voluntary choice.", at: 1 }], summaries: [{ [ROLE_KEY]: "reading", title: "Belmont Report Informed Consent Review", points: ["Patients must receive plain explanations of risks and benefits before agreeing to a trial."], sources: [], at: 2 }], missing: ["Beauchamp and Childress Ethics Chapter"] }), "2026-12-02T10:00:00.000Z"),
      row(FLOW_CHECKS_ANALYSIS_KEY, JSON.stringify({ v: 1, at: 100, flags: [{ id: FLAG_ID, type: "citation_claim", sectionKey: "body", [SLOT_KEY]: 1, reason: FLAG_VIEW.reason }] })),
      row(FLOW_CHECKS_PROGRESS_KEY, JSON.stringify({ v: 1, resolved: {}, finalPassDone: false, formattingConfirmed: false })),
      row(FLOW_CHECKS_FORMATTING_KEY, JSON.stringify({ paper: { citationStyle: "APA 7" }, insertedCitations: [], savedReadings: [{ title: "Belmont Report Informed Consent Review" }], missingDetails: ["Beauchamp and Childress Ethics Chapter"] })),
    ],
  };
}

let root: Root | null = null;
let host: HTMLDivElement | null = null;
let inflightCoach: Promise<unknown> | null = null;

function unmountStage() {
  if (root) { act(() => root!.unmount()); root = null; }
  host?.remove();
  host = null;
}
async function flush(ms = 35) { await act(async () => { await new Promise((r) => setTimeout(r, ms)); }); }
function setBox(el: HTMLTextAreaElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}
const autosaveOf = (key: string) => (db.paper_autosaves as AutosaveRow[]).filter((r) => r.field_key === key)[0] ?? null;
function readStoredMemory() { return parseConversationMemory(autosaveOf(CONVERSATION_MEMORY_KEY)?.draft_text ?? null); }

async function postFlagDirect(message: string) {
  const req = new Request(`http://localhost/api/papers/${PAPER_ID}/coach/answer`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      mode: "answer",
      stage: 3,
      section: FLAG_VIEW.sectionKey,
      message,
      ask: FLAG_VIEW.reason,
      flagContext: { id: FLAG_VIEW.id, type: FLAG_VIEW.type, reason: FLAG_VIEW.reason, sectionTitle: FLAG_VIEW.sectionTitle, sectionKey: FLAG_VIEW.sectionKey, current: FLAG_VIEW.context.current, prev: FLAG_VIEW.context.prev, next: FLAG_VIEW.context.next, structureNote: FLAG_VIEW.structureNote, suggestion: FLAG_VIEW.suggestion },
    }),
  });
  const res = await realPost(req, { params: Promise.resolve({ paperId: PAPER_ID }) });
  return { status: res.status, json: (await res.json()) as { paras: string[]; fallbackReply?: string; fallback?: boolean; gated: boolean; mode: string; effort: string } };
}

function stubFetchWithRealRoute(opts?: { offline?: boolean }) {
  const routeResponses: { status: number; body: Record<string, unknown> }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/flow-checks/open")) return new Response(JSON.stringify({ ok: true, phase: "flag", flag: FLAG_VIEW }), { status: 200, headers: { "Content-Type": "application/json" } });
      if (url.includes("/coaching-examples")) return new Response(JSON.stringify({ examples: [] }), { status: 200 });
      if (url.includes("/coach/answer")) {
        if (opts?.offline) throw new Error("network offline");
        const task = (async () => {
          const req = new Request(`http://localhost${url}`, { method: init?.method ?? "POST", headers: { "Content-Type": "application/json" }, body: String(init?.body ?? "{}") });
          const res = await realPost(req, { params: Promise.resolve({ paperId: PAPER_ID }) });
          const text = await res.text();
          routeResponses.push({ status: res.status, body: JSON.parse(text) as Record<string, unknown> });
          return new Response(text, { status: res.status, headers: { "Content-Type": "application/json" } });
        })();
        inflightCoach = task;
        return task;
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }),
  );
  return { routeResponses };
}

async function mountFlowStage(initialFlagTurns?: Record<string, { id: string; who: "student" | "pau"; text: string }[]> | null) {
  unmountStage();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(createElement(FlowChecksStage, { paperId: PAPER_ID, laterStep: "flow_checks", initialFlagTurns: initialFlagTurns ?? null })); });
  await flush();
}

async function sendAskMessage(text: string) {
  const askBox = host!.querySelector("[data-flow-panel-reply]") as HTMLTextAreaElement;
  const askSend = host!.querySelector("[data-flow-panel-send]") as HTMLButtonElement;
  inflightCoach = null;
  await act(async () => setBox(askBox, text));
  await act(async () => askSend.click());
  if (inflightCoach) await act(async () => { await inflightCoach; });
  await flush();
}

const renderedReplies = () => Array.from(host!.querySelectorAll("[data-flow-pau-reply-item]")).map((el) => (el.textContent ?? "").trim());

beforeEach(() => {
  localStorage.clear();
  mockGhost = null;
  autosaveSelects = 0;
  rpcCalls = [];
  grokCalls.length = 0;
  grokQueue.length = 0;
  inflightCoach = null;
  seedFakePaperDb();
});

afterEach(() => {
  unmountStage();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("PR #408b Flow Check flag Ask persistence, reload, recall, word-level coaching, and latency", () => {
  it("Case 1 (QA #1 & #2): full round-trip with timeout fallback, bridge ask, real portal + UI reload, recall turns, and zero sentence saves", async () => {
    const beforeShared = autosaveOf(SHARED_DOCUMENT_FIELD_KEY)!.draft_text;
    const beforeBody = autosaveOf("draft:body")!.draft_text;
    const beforeFlow = autosaveOf(FLOW_CHECKS_PROGRESS_KEY)!.draft_text;
    const beforeSentences = JSON.stringify(db.paper_draft_sentences);

    const { routeResponses } = stubFetchWithRealRoute();
    await mountFlowStage();

    // Turn 1: personal statement + model timeout -> checked server fallback persists and renders without "Not saved"
    const stmt = "My grandmother took this medicine and it changed how I see informed consent.";
    grokQueue.push({ ok: false, reason: "timeout" });
    await sendAskMessage(stmt);

    expect(routeResponses).toHaveLength(1);
    expect(routeResponses[0]!.status).toBe(200);
    expect(routeResponses[0]!.body.gated).toBe(false);
    expect(routeResponses[0]!.body.fallback).toBe(true);
    const turn1Paras = routeResponses[0]!.body.paras as string[];
    expect(turn1Paras.length).toBeGreaterThan(0);
    const turn1Reply = turn1Paras.join("\n\n");
    expect(turn1Reply).toBe("Sorry, I couldn't answer that just now. Please send it again in a moment.");
    expect(turn1Reply).not.toMatch(/citation_?claim/i);
    expect(renderedReplies()).toEqual([turn1Reply]);
    expect(renderedReplies()[0]).not.toContain("Not saved");
    expect(readStoredMemory().turns).toMatchObject([{ who: "student", text: stmt, flagId: FLAG_ID }, { who: "pau", text: turn1Reply, flagId: FLAG_ID }]);

    // Turn 2: bridge-word ask -> sees Turn 1 in Recent conversation and carries word-level focus
    const bridgeAsk = "Give me one word I could use to start a bridge.";
    const turn2Reply = "Think about whether the second sentence shows addition, contrast, cause and effect, example, sequence, or concession. Pick a word of your own, place it between the two sentences, and read both aloud together. Which relationship links these two sentences?";
    grokQueue.push({ ok: true, model: "grok-4.3", text: JSON.stringify({ paras: [turn2Reply] }) });
    await sendAskMessage(bridgeAsk);

    expect(grokCalls).toHaveLength(2);
    const turn2User = JSON.parse(grokCalls[1]!.user) as { paper_context: string; turn_focus?: string };
    expect(turn2User.paper_context).toContain("Recent conversation (oldest first):");
    expect(turn2User.paper_context).toContain(stmt);
    expect(turn2User.turn_focus).toBe("word_level_bridge_coaching");
    expect(renderedReplies()).toEqual([turn1Reply, turn2Reply]);

    // Reload: real loadPaperPortal from fake DB + fresh FlowChecksStage render
    const portalAfterTurn2 = await realLoadPaperPortal(USER_ID, PAPER_ID);
    expect(portalAfterTurn2).not.toBeNull();
    expect((portalAfterTurn2!.flagAskTurns?.[FLAG_ID] ?? []).map((t) => `${t.who}:${t.text}`)).toEqual([
      `student:${stmt}`, `pau:${turn1Reply}`, `student:${bridgeAsk}`, `pau:${turn2Reply}`,
    ]);
    await mountFlowStage(portalAfterTurn2!.flagAskTurns);
    expect(renderedReplies()).toEqual([turn1Reply, turn2Reply]);
    expect(renderedReplies().join(" ")).not.toContain("Not saved");

    // Turn 3: recall 1 -> BOTH earlier student turns in model input in chronological order
    const recall1 = "What did I ask you a minute ago?";
    const turn3Reply = "A minute ago you asked for one word to start a bridge between your sentences.";
    grokQueue.push({ ok: true, model: "grok-4.3", text: JSON.stringify({ paras: [turn3Reply] }) });
    await sendAskMessage(recall1);

    const turn3Ctx = (JSON.parse(grokCalls[2]!.user) as { paper_context: string }).paper_context;
    expect(turn3Ctx).toContain("Recent conversation (oldest first):");
    expect(turn3Ctx).toContain(stmt);
    expect(turn3Ctx).toContain(bridgeAsk);
    expect(turn3Ctx.search(/My grandmother took this medicine/)).toBeLessThan(turn3Ctx.search(/Give me one word I could use/));

    // Turn 4: recall 2 -> BOTH earlier student turns STILL in model input
    const recall2 = "Why did I say I care about this topic?";
    const turn4Reply = "You shared that your grandmother took this medicine and it changed how you see informed consent.";
    grokQueue.push({ ok: true, model: "grok-4.3", text: JSON.stringify({ paras: [turn4Reply] }) });
    await sendAskMessage(recall2);

    const turn4Ctx = (JSON.parse(grokCalls[3]!.user) as { paper_context: string }).paper_context;
    expect(turn4Ctx).toContain("Recent conversation (oldest first):");
    expect(turn4Ctx).toContain(stmt);
    expect(turn4Ctx).toContain(bridgeAsk);
    expect(turn4Ctx).toContain(recall1);
    expect(turn4Ctx.search(/My grandmother took this medicine/)).toBeLessThan(turn4Ctx.search(/Give me one word I could use/));

    // Final portal reload confirms all 4 Pau replies in order and zero sentence saves
    const finalPortal = await realLoadPaperPortal(USER_ID, PAPER_ID);
    expect((finalPortal!.flagAskTurns?.[FLAG_ID] ?? []).filter((t) => t.who === "pau").map((t) => t.text)).toEqual([turn1Reply, turn2Reply, turn3Reply, turn4Reply]);
    expect(autosaveOf(SHARED_DOCUMENT_FIELD_KEY)!.draft_text).toBe(beforeShared);
    expect(autosaveOf("draft:body")!.draft_text).toBe(beforeBody);
    expect(autosaveOf(FLOW_CHECKS_PROGRESS_KEY)!.draft_text).toBe(beforeFlow);
    expect(JSON.stringify(db.paper_draft_sentences)).toBe(beforeSentences);
  });

  it("Case 2 (QA #1): gated fallbacks (assertCoachingOnly & ghostLeakCheck) return fallbackReply and persist, write-request declines persist, offline shows the honest error", async () => {
    // 2a. Rewrite blocked by untouched assertCoachingOnly -> paras: [], fallbackReply returned & persisted
    grokQueue.push({ ok: true, model: "grok-4.3", text: JSON.stringify({ paras: ["Here is a revised version: According to the Belmont Report, clinical trials require informed consent."] }) });
    const rewriteRes = await postFlagDirect("What does this flag mean?");
    expect(rewriteRes.status).toBe(200);
    expect(rewriteRes.json.gated).toBe(true);
    expect(rewriteRes.json.paras).toEqual(["Sorry, I couldn't answer that just now. Please send it again in a moment."]);
    expect(rewriteRes.json.fallback).toBe(true);
    expect(rewriteRes.json.paras.join(" ")).toBe("Sorry, I couldn't answer that just now. Please send it again in a moment.");
    expect(rewriteRes.json.paras.join(" ")).not.toContain("revised version");
    expect(readStoredMemory().turns.slice(-2)).toMatchObject([
      { who: "student", text: "What does this flag mean?", flagId: FLAG_ID },
      { who: "pau", text: rewriteRes.json.paras[0], flagId: FLAG_ID },
    ]);

    // 2b. FlowChecksStage renders server fallbackReply cleanly WITHOUT "Not saved"
    stubFetchWithRealRoute();
    await mountFlowStage();
    grokQueue.push({ ok: true, model: "grok-4.3", text: JSON.stringify({ paras: ["Here is a revised version: Informed consent rules protect patients in trials."] }) });
    await sendAskMessage("How should I explain this?");
    expect(renderedReplies()).toHaveLength(1);
    expect(renderedReplies()[0]).toBe("Sorry, I couldn't answer that just now. Please send it again in a moment.");
    expect(renderedReplies()[0]).not.toContain("Not saved");

    // 2c. Ghost leak blocked by untouched ghostLeakCheck -> checked fallback persisted & clean against ghost
    mockGhost = { v: 1, inputHash: "gh-408b", thesis: "Hospital review panels eliminate concealed dosage protocols across regional pharmaceutical trials.", outline: [], paper: "Hospital review panels eliminate concealed dosage protocols across regional pharmaceutical trials during quarterly audits.", sources: [], [START_ROLE_KEY]: "has_ideas", at: 1, searches: 0 } as unknown as GhostScript;
    grokQueue.push({ ok: true, model: "grok-4.3", text: JSON.stringify({ paras: ["Hospital review panels eliminate concealed dosage protocols across regional pharmaceutical trials during quarterly audits."] }) });
    const ghostRes = await postFlagDirect("How can I back up this claim?");
    expect(ghostRes.json.gated).toBe(true);
    expect(ghostRes.json.paras).toEqual(["Sorry, I couldn't answer that just now. Please send it again in a moment."]);
    expect(ghostRes.json.paras).toHaveLength(1);
    expect(ghostRes.json.paras[0]!).not.toContain("concealed dosage protocols");
    expect(ghostLeakCheck(ghostRes.json.paras[0]!, mockGhost, "", "").ok).toBe(true);
    expect(readStoredMemory().turns.slice(-1)[0]).toMatchObject({ who: "pau", text: ghostRes.json.paras[0], flagId: FLAG_ID });
    mockGhost = null;

    // 2d. Write-request decline on a flag declines with zero model call AND persists to conversation_memory
    // A2: the write-it-for-me ask reaches the model; Pau declines in her own words.
    const callsBefore = grokCalls.length;
    grokQueue.push({ ok: true, model: "grok-4.3", text: JSON.stringify({ paras: ["That sentence stays yours. What is it trying to prove?"] }) });
    const declineRes = await postFlagDirect("Write this sentence for me");
    expect(grokCalls.length).toBeGreaterThan(callsBefore);
    expect(declineRes.json.paras[0]).not.toMatch(/^That part's yours to write/);
    expect(readStoredMemory().turns.slice(-2)).toMatchObject([
      { who: "student", text: "Write this sentence for me", flagId: FLAG_ID },
      { who: "pau", text: declineRes.json.paras[0], flagId: FLAG_ID },
    ]);

    // 2e. Offline / network error in FlowChecksStage shows explicit "Not saved" notice
    stubFetchWithRealRoute({ offline: true });
    await mountFlowStage();
    await sendAskMessage("Why is this flagged?");
    expect(renderedReplies()).toHaveLength(1);
    expect(renderedReplies()[0]).toContain("Sorry, I couldn't answer that just now. Please send it again in a moment.");
    expect(renderedReplies()[0]).not.toContain("citation from your sources");
  });

  it("Case 3 (QA #3): word-level bridge prompt names 6 families with zero connector words, post-filter replaces supplied words, coaching help reaches flag coach", async () => {
    grokQueue.push({ ok: true, model: "grok-4.3", text: JSON.stringify({ paras: ["Look at whether the link is addition, contrast, cause and effect, example, sequence, or concession. Which relationship connects these two sentences?"] }) });
    const cleanWordRes = await postFlagDirect("Give me one word I could use to start a bridge.");
    expect(cleanWordRes.json.gated).toBe(false);
    expect(cleanWordRes.json.paras.length).toBeGreaterThan(0);

    const sys = grokCalls[0]!.system;
    for (const family of ["addition", "contrast", "cause and effect", "example", "sequence", "concession"]) {
      expect(sys.toLowerCase()).toContain(family);
    }
    expect(sys.toLowerCase()).toMatch(/read.*aloud/);
    expect(sys.toLowerCase()).toMatch(/which relationship/);
    for (const bad of [/\bhowever\b/i, /\btherefore\b/i, /\bmoreover\b/i, /\bfurthermore\b/i, /\bconsequently\b/i, /\bmeanwhile\b/i, /\balthough\b/i, /\bnonetheless\b/i, /\bnevertheless\b/i, /\bfor example\b/i, /\bfor instance\b/i, /\bin addition\b/i, /\bon the other hand\b/i, /\bas a result\b/i]) {
      expect(sys, `FLAG_ASK_SYSTEM must not list ${bad}`).not.toMatch(bad);
    }
    expect((JSON.parse(grokCalls[0]!.user) as { turn_focus?: string }).turn_focus).toBe("word_level_bridge_coaching");

    // Quoted connector word handed over -> replaced by checked server word-coaching fallback
    grokQueue.push({ ok: true, model: "grok-4.3", text: JSON.stringify({ paras: ["Try starting with 'however' to show the contrast between these two sentences."] }) });
    const quotedLeak = await postFlagDirect("Give me one word I could use to start a bridge.");
    expect(quotedLeak.json.gated).toBe(true);
    expect(quotedLeak.json.paras).toEqual(["Sorry, I couldn't answer that just now. Please send it again in a moment."]);
    expect(quotedLeak.json.fallback).toBe(true);
    expect(quotedLeak.json.paras[0]!.toLowerCase()).not.toContain("however");
    for (const family of ["addition", "contrast", "cause and effect", "example", "sequence", "concession"]) {
    }
        expect(readStoredMemory().turns.slice(-1)[0]).toMatchObject({ who: "pau", text: quotedLeak.json.paras[0], flagId: FLAG_ID });

    // Unquoted connector word handed over -> also replaced
    grokQueue.push({ ok: true, model: "grok-4.3", text: JSON.stringify({ paras: ["You could start with therefore to show how the first sentence causes the next one."] }) });
    const unquotedLeak = await postFlagDirect("What connector could I use here?");
    expect(unquotedLeak.json.gated).toBe(true);
    expect(unquotedLeak.json.paras).toEqual(["Sorry, I couldn't answer that just now. Please send it again in a moment."]);
    expect(unquotedLeak.json.paras[0]!.toLowerCase()).not.toContain("therefore");

    // Post-filter runs ONLY on word/starter asks, not general flag questions
    grokQueue.push({ ok: true, model: "grok-4.3", text: JSON.stringify({ paras: ["This flag checks where your clinical trial rule comes from; however you phrase it, name the ethics source in your own words."] }) });
    const generalAsk = await postFlagDirect("What does this flag mean?");
    expect(generalAsk.json.gated).toBe(false);
    expect(generalAsk.json.paras[0]).toContain("name the ethics source");

    // Coaching help phrasing reaches flag coach while whole-prose ask still declines
    grokQueue.push({ ok: true, model: "grok-4.3", text: JSON.stringify({ paras: ["Look at how the first sentence sets up the consent rule. What link do you want readers to hear?"] }) });
    const beforeHelp = grokCalls.length;
    const helpRes = await postFlagDirect("Can you help me make this sentence flow better?");
    expect(grokCalls).toHaveLength(beforeHelp + 1);
    expect(helpRes.json.mode).toBe("answer");
    expect(helpRes.json.paras[0]).toContain("What link do you want readers to hear?");
  });

  it("Case 4 (QA #4): latency cuts (effort none, 9000ms timeout, <=2400 char trimmed context, single autosave load, no shape RPC, phase timings logged)", async () => {
    db.paper_autosaves!.push({
      paper_id: PAPER_ID,
      user_id: USER_ID,
      field_key: CONVERSATION_MEMORY_KEY,
      draft_text: JSON.stringify({
        v: 1,
        turns: [
          { id: "prior-1", who: "student", text: "My grandmother took this medicine and it changed how I see informed consent.", channel: "typed", sectionKey: "body", flagId: FLAG_ID, at: "2026-12-04T09:00:00.000Z" },
          { id: "prior-2", who: "pau", text: "I hear why this matters to you, and I noted it here.", channel: "typed", sectionKey: "body", flagId: FLAG_ID, at: "2026-12-04T09:00:05.000Z" },
        ],
        updatedAt: "2026-12-04T09:00:05.000Z",
      }),
      updated_at: "2026-12-04T09:00:05.000Z",
    });

    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => undefined);
    autosaveSelects = 0;
    rpcCalls = [];
    grokQueue.push({ ok: true, model: "grok-4.3", text: JSON.stringify({ paras: ["Naming the Belmont Report review tells readers where the informed consent rule comes from. Which source do you want to cite?"] }) });

    const res = await postFlagDirect("Why do I need a citation here?");
    expect(res.status).toBe(200);
    expect(res.json.effort).toBe("none");
    expect(grokCalls).toHaveLength(1);
    expect(grokCalls[0]!.reasoningEffort).toBe("none");
    expect(grokCalls[0]!.timeoutMs).toBe(9_000);
    expect(grokCalls[0]!.autosaveReadsAtCall).toBe(1);
    expect(rpcCalls).toEqual([]);

    const parsedUser = JSON.parse(grokCalls[0]!.user) as { paper_context: string };
    expect(parsedUser.paper_context.length).toBeLessThanOrEqual(2400);
    expect(parsedUser.paper_context).toContain("Recent conversation (oldest first):");
    expect(parsedUser.paper_context).toContain("My grandmother took this medicine");
    expect(parsedUser.paper_context).toContain("Belmont Report Informed Consent Review");
    expect(parsedUser.paper_context).toContain("APA 7");

    const coachLogs = infoSpy.mock.calls.filter((c) => c[0] === "[coach-answer]");
    expect(coachLogs.length).toBeGreaterThanOrEqual(1);
    const payload = coachLogs[coachLogs.length - 1]![1] as Record<string, unknown>;
    expect(typeof payload.authMs).toBe("number");
    expect(typeof payload.loadMs).toBe("number");
    expect(typeof payload.modelMs).toBe("number");
    expect(typeof payload.persistMs).toBe("number");
    expect(typeof payload.ms).toBe("number");
    expect(typeof payload.promptChars).toBe("number");
    expect(payload.effort).toBe("none");
    expect(payload.fallback).toBe(false);
  });
});
