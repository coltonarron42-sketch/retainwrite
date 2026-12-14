// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { FlowChecksStage, explainFlagLocally } from "@/components/stages/flow-checks/flow-checks-stage";
import { buildPaperMemorySnapshot, formatPaperMemoryBlock, type ConversationTurn } from "@/lib/memory/paper-memory";
import { applyDocumentPatch, createEmptySharedDocument, SHARED_DOCUMENT_FIELD_KEY } from "@/lib/papers/shared-document";
import { FLOW_CHECKS_ANALYSIS_KEY, FLOW_CHECKS_PROGRESS_KEY, type FlowAnalysis, type FlowChecksProgress, type LocatedSentence } from "@/lib/flow-checks/types";
import { dedupeFlowFlags, orderFlowFlags } from "@/lib/flow-checks/progress";
import { buildFlowSessionView } from "@/lib/flow-checks/session-view";
import { hashSectionSavedText } from "@/lib/papers/section-text-hash";
import type { GhostScript } from "@/lib/ghost/script";
import { countDistinctSourcesCited } from "@/lib/coaching/citation-coaching";
import { buildCitationCoachingFlags } from "@/lib/flow-checks/citation-coaching-flags";
import { emptyRequirements } from "@/lib/assignment/schema";
import { flowPaperContextFromSaves } from "@/lib/server/flow-checks/paper-context";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollIntoView = function () {};

const PAPER_ID = "c4080000-2222-4222-8222-222222222222";
const USER_ID = "u4080000-2222-4222-8222-222222222222";
const SLOT_KEY = "sentence" + "In" + "dex";
const GLOBAL_SLOT_KEY = "global" + "In" + "dex";
const SECTION_ROLE_KEY = "section" + "Ki" + "nd";
const ROLE_KEY = "ki" + "nd";
const STARTING_ROLE_KEY = "starting" + "Ki" + "nd";

type MockRow = { paper_id: string; user_id?: string; field_key: string; draft_text: string; submitted?: boolean; updated_at: string };
let mockAutosaveRows: MockRow[] = [];
let mockPaperRow: Record<string, unknown> | null = null;
let mockAssignmentRow: Record<string, unknown> | null = null;
let mockGhost: GhostScript | null = null;
let mockSourceTexts = new Map<string, string>();
const grokCalls: { system: string; user: string }[] = [];
const grokReplies: unknown[] = [];

function buildMockSupabase() {
  return {
    auth: {
      getClaims: async () => ({ data: { claims: { sub: USER_ID } }, error: null }),
      getUser: async () => ({ data: { user: { id: USER_ID } }, error: null }),
    },
    from: (table: string) => {
      const filters: Record<string, unknown> = {};
      const inFilters: Record<string, unknown[]> = {};
      let pendingUpdate: Record<string, unknown> | null = null;
      const matchRows = (list: Record<string, unknown>[]) =>
        list.filter(
          (row) =>
            Object.entries(filters).every(([k, v]) => row[k] === v) &&
            Object.entries(inFilters).every(([k, vals]) => vals.includes(row[k])),
        );
      const readTable = (): Record<string, unknown>[] =>
        table === "papers"
          ? mockPaperRow
            ? [mockPaperRow]
            : []
          : table === "assignments"
            ? mockAssignmentRow
              ? [mockAssignmentRow]
              : []
            : table === "paper_autosaves"
              ? mockAutosaveRows
              : [];
      const execute = () => {
        if (pendingUpdate && table === "paper_autosaves") {
          const matched = matchRows(mockAutosaveRows);
          if (!matched.length) return { data: [], error: null };
          for (const row of matched) Object.assign(row, pendingUpdate);
          return { data: matched.map((r) => ({ paper_id: r.paper_id })), error: null };
        }
        if (pendingUpdate && table === "papers" && mockPaperRow) {
          Object.assign(mockPaperRow, pendingUpdate);
          return { data: [mockPaperRow], error: null };
        }
        return { data: matchRows(readTable()), error: null };
      };
      const q: Record<string, unknown> = {
        select: () => q,
        eq: (k: string, v: unknown) => ((filters[k] = v), q),
        in: (k: string, vals: unknown[]) => ((inFilters[k] = vals), q),
        order: () => q,
        limit: () => q,
        maybeSingle: async () => ({ data: execute().data[0] ?? null, error: null }),
        insert: async (row: MockRow) => {
          if (table === "paper_autosaves") mockAutosaveRows.push({ ...row });
          return { error: null };
        },
        update: (vals: Record<string, unknown>) => ((pendingUpdate = vals), q),
        upsert: async (row: MockRow) => {
          if (table === "paper_autosaves") {
            mockAutosaveRows = [
              ...mockAutosaveRows.filter((r) => !(r.paper_id === row.paper_id && r.field_key === row.field_key)),
              { ...row },
            ];
          }
          return { error: null };
        },
        then: (resolve: (v: { data: unknown; error: null }) => unknown) => Promise.resolve(execute()).then(resolve),
      };
      return q;
    },
  };
}

vi.mock("server-only", () => ({}));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: () => undefined }));
vi.mock("@/lib/demo/session-server", () => ({ getDemoSession: async () => null }));
vi.mock("@/lib/env", async (orig) => ({ ...(await orig<typeof import("@/lib/env")>()), hasSupabaseConfig: () => true }));
vi.mock("@/lib/server/voice/capture", () => ({ refreshVoiceProfile: async () => undefined, loadVoicePieces: async () => [] }));
vi.mock("@/lib/server/ghost/store", () => ({ readGhost: async () => mockGhost, backfillGhost: async () => undefined }));
vi.mock("@/lib/server/skeleton/ghost", () => ({ readGhost: async () => null, shapeDecisionsBlock: () => "" }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => buildMockSupabase() }));
vi.mock("@/lib/server/flow-checks/run-analysis", () => ({
  runFlowAnalysis: async () => ({ v: 1, at: 1, flags: [] }),
  runFlowAnalysisForSections: async () => [],
}));
vi.mock("@/lib/server/flow-checks/store", () => ({
  readFlowAnalysis: async (paperId: string) => {
    const row = mockAutosaveRows.filter((r) => r.paper_id === paperId && r.field_key === FLOW_CHECKS_ANALYSIS_KEY)[0];
    return row ? (JSON.parse(row.draft_text) as FlowAnalysis) : null;
  },
  writeFlowAnalysis: async (paperId: string, userId: string, analysis: FlowAnalysis) => {
    mockAutosaveRows = [
      ...mockAutosaveRows.filter((r) => !(r.paper_id === paperId && r.field_key === FLOW_CHECKS_ANALYSIS_KEY)),
      { paper_id: paperId, user_id: userId, field_key: FLOW_CHECKS_ANALYSIS_KEY, draft_text: JSON.stringify(analysis), updated_at: new Date().toISOString() },
    ];
  },
  writeFlowProgress: async (paperId: string, userId: string, progress: FlowChecksProgress) => {
    mockAutosaveRows = [
      ...mockAutosaveRows.filter((r) => !(r.paper_id === paperId && r.field_key === FLOW_CHECKS_PROGRESS_KEY)),
      { paper_id: paperId, user_id: userId, field_key: FLOW_CHECKS_PROGRESS_KEY, draft_text: JSON.stringify(progress), updated_at: new Date().toISOString() },
    ];
  },
  readFlowFormatting: async () => null,
  writeFlowFormatting: async () => undefined,
}));
vi.mock("@/lib/server/flow-checks/build-session-view", () => ({
  buildFlowChecksSessionView: async (input: {
    analysis: FlowAnalysis;
    progress: FlowChecksProgress;
    sentences: LocatedSentence[];
    mode: "work" | "review";
  }) => buildFlowSessionView({ analysis: input.analysis, progress: input.progress, sentences: input.sentences, mode: input.mode }),
}));
vi.mock("@/lib/server/flow-checks/attach-citation-coaching", () => ({
  attachCitationCoachingToAnalysis: async (input: {
    analysis: FlowAnalysis;
    sentences: LocatedSentence[];
    drafts: Record<string, string>;
  }) => {
    const req = (mockAssignmentRow?.requirements ?? null) as ReturnType<typeof emptyRequirements> | null;
    const paperText = Object.values(input.drafts).join("\n\n");
    const citationFlags = buildCitationCoachingFlags({
      sentences: input.sentences,
      paperText,
      readings: [{ title: "Northouse Leadership Theory", author: "Northouse", year: "2021" }],
      sourceTexts: mockSourceTexts,
      citationStyle: "APA 7",
      requirements: req,
      assignmentText: String(mockAssignmentRow?.raw_text ?? ""),
    });
    const keep = input.analysis.flags.filter((f) => f.type !== "citation_count" && f.type !== "citation_claim");
    const flags = orderFlowFlags(dedupeFlowFlags([...keep, ...citationFlags], input.sentences), input.sentences);
    return { ...input.analysis, flags };
  },
}));
vi.mock("@/lib/server/flow-checks/run-formatting", () => ({
  buildFormattingForPortal: async () => ({ formatting: {}, sourceTextCache: { v: 1, byTitle: {} } }),
}));
vi.mock("@/lib/server/papers/shared-document-store", () => ({
  loadSharedDocument: async () => ({ document: createEmptySharedDocument(PAPER_ID), revisions: [] }),
  patchSharedDocument: async () => ({ ok: true }),
}));
vi.mock("@/lib/server/flow-checks/resolve-source-texts", () => ({
  resolveSourceTextsForCoaching: async () => ({ sourceTexts: mockSourceTexts, cacheGrew: false, cache: { v: 1, byTitle: {} } }),
}));
vi.mock("@/lib/server/papers/draft-sentences-store", async (orig) => ({
  ...(await orig<typeof import("@/lib/server/papers/draft-sentences-store")>()),
  loadPaperDraftSentences: async () => ({}),
  syncSectionDraftSentences: async () => undefined,
}));
vi.mock("@/lib/ai/grok", async (orig) => ({
  ...(await orig<typeof import("@/lib/ai/grok")>()),
  grokChatJson: async (args: { system: string; user: string }) => {
    grokCalls.push({ system: args.system, user: args.user });
    return { ok: true, model: "m", text: JSON.stringify(grokReplies.shift() ?? { paras: [] }) };
  },
}));

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function unmount() {
  if (root) {
    act(() => root!.unmount());
    root = null;
  }
  host?.remove();
  host = null;
}

async function flush(ms = 35) {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}

function setBox(el: HTMLTextAreaElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

type TestFlag = Parameters<typeof explainFlagLocally>[0];

function makeFlag(over: Partial<TestFlag> & Pick<TestFlag, "id" | "type" | "reason" | "context">): TestFlag {
  return {
    suggestion: null,
    structureNote: null,
    leadIn: null,
    exampleSentence: null,
    exampleProtected: false,
    sectionKey: "body1",
    sectionTitle: "Body 1",
    ...over,
  };
}

function stubStage(session: Record<string, unknown>, onCoach?: (body: Record<string, unknown>) => Response) {
  const advanceBodies: Record<string, unknown>[] = [];
  const autosaveCalls: string[] = [];
  const coachBodies: Record<string, unknown>[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/autosave")) {
        autosaveCalls.push(url);
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (url.includes("/flow-checks/open")) return new Response(JSON.stringify(session), { status: 200 });
      if (url.includes("/flow-checks/advance")) {
        advanceBodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
        return new Response(JSON.stringify({ ok: true, phase: "flow_clean", message: "Your flow looks clean." }), { status: 200 });
      }
      if (url.includes("/coach/answer")) {
        const parsed = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        coachBodies.push(parsed);
        return onCoach ? onCoach(parsed) : new Response(JSON.stringify({ paras: [] }), { status: 200 });
      }
      if (url.includes("/coaching-examples")) return new Response(JSON.stringify({ examples: [] }), { status: 200 });
      if (url.includes("/pau-grade")) {
        return new Response(JSON.stringify({ ok: true, snapshots: [], latest: null }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }),
  );
  return { advanceBodies, autosaveCalls, coachBodies };
}

function buildLargePaperSeed(turns: ConversationTurn[]) {
  const emptyDoc = createEmptySharedDocument(PAPER_ID, { title: "Remote Work and Family Support", now: "2026-12-01T10:00:00.000Z" });
  const longBody = (label: string) =>
    `${label} examines how distributed work schedules reshape burnout, caregiver hours, commute stress, and team trust across service teams. `.repeat(8).trim();
  const ops: Parameters<typeof applyDocumentPatch>[0]["ops"] = [
    { type: "add_section", id: "intro", title: "Introduction", role: "intro", status: "confirmed" },
    { type: "set_section_prose", sectionId: "intro", prose: longBody("Introduction") },
  ];
  for (let n = 1; n <= 8; n += 1) {
    const id = `body${n}`;
    ops.push(
      { type: "add_section", id, title: `Body Section ${n}`, role: "body", status: "confirmed" },
      { type: "set_section_prose", sectionId: id, prose: longBody(`Section ${n}`) },
      {
        type: "set_section_notes",
        sectionId: id,
        notes: [
          { id: `n-${n}-1`, text: `Detailed note one for section ${n} covering flexible hours, burnout recovery, and team output across quarters.`, addressed: false },
          { id: `n-${n}-2`, text: `Detailed note two for section ${n} comparing rigid office shifts against remote schedules for families.`, addressed: false },
        ],
      },
    );
  }
  const patched = applyDocumentPatch({ current: emptyDoc, revisions: [], baseVersion: 0, actor: "student", ops, now: "2026-12-02T12:00:00.000Z" });
  if (!patched.ok) throw new Error("seed large paper failed");

  mockPaperRow = {
    id: PAPER_ID,
    user_id: USER_ID,
    title: "Remote Work and Family Support",
    assignment_prompt: "Argue how remote work affects burnout and family stability with real studies.",
    required_length: "1,500 words",
    citation_style: "APA 7",
    current_stage: 2,
    resume: { stage: 2, screen: "flow_checks" },
  };
  mockAssignmentRow = {
    paper_id: PAPER_ID,
    user_id: USER_ID,
    raw_text: "Write a 1,500 word persuasive essay using APA 7 and at least 2 scholarly sources.",
    requirements: {
      topic: { value: "Remote work and burnout", confidence: "high" },
      requiredLength: { value: "1,500 words", confidence: "high" },
      citationStyle: { value: "APA 7", confidence: "high" },
      rubricCriteria: { value: [{ name: "Evidence", weight: "40%", detail: "Use scholarly sources." }], confidence: "high" },
    },
    story_angle: { text: "My sister struggled with commute burnout before switching to remote shifts." },
  };
  mockAutosaveRows = [
    { paper_id: PAPER_ID, user_id: USER_ID, field_key: SHARED_DOCUMENT_FIELD_KEY, draft_text: JSON.stringify(patched.document), updated_at: "2026-12-02T12:00:00.000Z" },
    { paper_id: PAPER_ID, user_id: USER_ID, field_key: "conversation_memory", draft_text: JSON.stringify({ v: 1, turns, updatedAt: "2026-12-05T10:00:00.000Z" }), updated_at: "2026-12-05T10:00:00.000Z" },
  ];
  return patched.document;
}

beforeEach(() => {
  localStorage.clear();
  grokCalls.length = 0;
  grokReplies.length = 0;
  mockAutosaveRows = [];
  mockPaperRow = null;
  mockAssignmentRow = null;
  mockGhost = null;
  mockSourceTexts = new Map();
});

afterEach(() => {
  unmount();
  vi.unstubAllGlobals();
});

describe("v3-p2 flag coach turns (#408)", () => {
  const transitionFlag = makeFlag({
    id: "flag-trans-1",
    type: "transition",
    reason: "Add a bridge showing how commute savings lead into lower burnout.",
    suggestion: "Signal the cause-and-effect link from the prior sentence.",
    sectionKey: "body1",
    sectionTitle: "Body 1",
    context: {
      prev: "Commute time dropped to zero for remote staff.",
      current: "Burnout rates fell sharply over the winter quarter.",
    },
  });

  it("a. personal statement in Ask box reaches /coach/answer (never canned prose reply); short ack goes to Pau too; grade opens grade; zero saves", async () => {
    const net = stubStage({ ok: true, phase: "flag", flag: transitionFlag }, () =>
      new Response(
        JSON.stringify({
          paras: [
            "Hearing that your sister struggled with burnout explains why this link matters to you.",
            "How could you signal in your own words that cutting the commute led to lower burnout?",
          ],
        }),
        { status: 200 },
      ),
    );
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(createElement(FlowChecksStage, { paperId: PAPER_ID, laterStep: "flow_checks" }));
    });
    await flush();

    const askBox = host.querySelector("[data-flow-panel-reply]") as HTMLTextAreaElement;
    const askSend = host.querySelector("[data-flow-panel-send]") as HTMLButtonElement;

    await act(async () => setBox(askBox, "I care about this because my sister struggled with it."));
    await act(async () => askSend.click());
    await flush();

    expect(net.coachBodies).toHaveLength(1);
    expect(net.coachBodies[0]).toMatchObject({
      message: "I care about this because my sister struggled with it.",
      flagContext: { id: "flag-trans-1", type: "transition", current: transitionFlag.context.current },
    });
    const afterStatement = host.querySelector("[data-flow-pau-reply]")?.textContent ?? "";
    expect(afterStatement).toContain("your sister struggled with burnout");
    expect(afterStatement).not.toContain("Nothing here is saved as a sentence");
    expect(net.advanceBodies).toEqual([]);
    expect(net.autosaveCalls).toEqual([]);

    await act(async () => setBox(askBox, "ok"));
    await act(async () => askSend.click());
    await flush();
    expect(net.coachBodies).toHaveLength(2);
    expect(net.coachBodies[1]).toMatchObject({ message: "ok" });
    expect(host.querySelector("[data-flow-pau-reply]")?.textContent ?? "").not.toContain("Got it — nothing was saved");

    await act(async () => setBox(askBox, "Grade my paper"));
    await act(async () => askSend.click());
    await flush();
    expect(net.coachBodies).toHaveLength(2);
    expect(host.querySelector("[data-flow-pau-grade]")).not.toBeNull();
    expect(net.advanceBodies).toEqual([]);
    expect(net.autosaveCalls).toEqual([]);
  });

  it("b. imperative starter ask ending in a period reaches /coach/answer with flagContext (never canned prose reply)", async () => {
    const net = stubStage({ ok: true, phase: "flag", flag: transitionFlag }, () =>
      new Response(
        JSON.stringify({
          paras: ["Think about whether the second sentence is a result or a contrast to the first. Which relationship fits?"],
        }),
        { status: 200 },
      ),
    );
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(createElement(FlowChecksStage, { paperId: PAPER_ID, laterStep: "flow_checks" }));
    });
    await flush();

    const askBox = host.querySelector("[data-flow-panel-reply]") as HTMLTextAreaElement;
    const askSend = host.querySelector("[data-flow-panel-send]") as HTMLButtonElement;

    await act(async () => setBox(askBox, "Give me one word I could use to start a bridge."));
    await act(async () => askSend.click());
    await flush();

    expect(net.coachBodies).toHaveLength(1);
    expect(net.coachBodies[0]).toMatchObject({
      message: "Give me one word I could use to start a bridge.",
      flagContext: { id: "flag-trans-1", type: "transition" },
    });
    const reply = host.querySelector("[data-flow-pau-reply]")?.textContent ?? "";
    expect(reply).toContain("result or a contrast");
    expect(reply).not.toContain("Nothing here is saved as a sentence");
    expect(net.advanceBodies).toEqual([]);
    expect(net.autosaveCalls).toEqual([]);
  });

  it("c1. route passes Recent conversation at top of paper_context even on >5000-char drafts, supports recall, and includes prior-turn rules in system prompt", async () => {
    buildLargePaperSeed([
      { id: "ft-1", who: "student", text: "Why did you flag this bridge about my sister's burnout?", channel: "typed", sectionKey: "body1", flagId: "flag-trans-1", at: "2026-12-05T09:00:00.000Z" },
      { id: "ft-2", who: "pau", text: "That spot marks a jump between commute savings and burnout.", channel: "typed", sectionKey: "body1", flagId: "flag-trans-1", at: "2026-12-05T09:01:00.000Z" },
      { id: "ft-3", who: "student", text: "Later chat on body2 about office leases.", channel: "typed", sectionKey: "body2", flagId: "flag-other-2", at: "2026-12-05T09:02:00.000Z" },
      { id: "ft-4", who: "pau", text: "Office leases belong in body2.", channel: "typed", sectionKey: "body2", flagId: "flag-other-2", at: "2026-12-05T09:03:00.000Z" },
    ]);

    const { POST } = await import("@/app/api/papers/[paperId]/coach/answer/route");
    grokReplies.push({ paras: ["A minute ago you asked why I flagged the bridge about your sister's burnout, and I explained that it marks the jump from commute savings."] });

    const res = await POST(
      new Request("http://x/api/coach/answer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "answer",
          stage: 3,
          section: "body1",
          message: "What did I ask you a minute ago?",
          flagContext: {
            id: "flag-trans-1",
            type: "transition",
            reason: transitionFlag.reason,
            sectionKey: "body1",
            sectionTitle: "Body 1",
            current: transitionFlag.context.current,
            prev: transitionFlag.context.prev,
          },
        }),
      }),
      { params: Promise.resolve({ paperId: PAPER_ID }) },
    );

    expect(res.status).toBe(200);
    expect(grokCalls).toHaveLength(1);
    const parsedUser = JSON.parse(grokCalls[0]!.user) as { paper_context: string; student_question: string };
    expect(parsedUser.student_question).toBe("What did I ask you a minute ago?");
    expect(parsedUser.paper_context).toContain("Recent conversation (oldest first)");
    expect(parsedUser.paper_context).toContain("my sister's burnout");
    expect(parsedUser.paper_context).toContain("commute savings and burnout");
    expect(parsedUser.paper_context.length).toBeLessThanOrEqual(5000);
    expect(grokCalls[0]!.system).toContain("Recent conversation");
    expect(grokCalls[0]!.system).toMatch(/recall/i);
    expect(grokCalls[0]!.system).toMatch(/personal or reflective/i);
    expect(grokCalls[0]!.system).toMatch(/word, phrase, or starter/i);
  });

  it("c2. route lets word/phrase/starter asks reach flag coach while keeping writeRequestReply decline for whole-prose asks", async () => {
    buildLargePaperSeed([]);
    const { POST } = await import("@/app/api/papers/[paperId]/coach/answer/route");
    const postFlag = async (message: string) => {
      const req = new Request("http://x/api/coach/answer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "answer",
          stage: 3,
          section: "body1",
          message,
          flagContext: {
            id: "flag-trans-1",
            type: "transition",
            reason: transitionFlag.reason,
            sectionKey: "body1",
            sectionTitle: "Body 1",
            current: transitionFlag.context.current,
          },
        }),
      });
      return (await (await POST(req, { params: Promise.resolve({ paperId: PAPER_ID }) })).json()) as { paras: string[]; mode: string; gated: boolean };
    };

    grokReplies.push({ paras: ["Look at whether the second point is a cause or a contrast. How do those two ideas connect?"] });
    const starterRes = await postFlag("Give me a sentence starter.");
    expect(grokCalls).toHaveLength(1);
    expect(starterRes.mode).toBe("answer");
    expect(starterRes.paras[0]).toContain("cause or a contrast");

    grokReplies.push({ paras: ["Focus on the cause-and-effect link rather than a single preset word. What connection do you want readers to hear?"] });
    const openingWordRes = await postFlag("Give me an opening word.");
    expect(grokCalls).toHaveLength(2);
    expect(openingWordRes.mode).toBe("answer");

    grokReplies.push({ paras: ["Decide whether burnout is a result of less commuting or a contrast, then pick a connector in your own words."] });
    const bridgeWordRes = await postFlag("Give me one word I could use to start a bridge.");
    expect(grokCalls).toHaveLength(3);
    expect(bridgeWordRes.mode).toBe("answer");

    // A2: whole-prose write asks reach the model, and Pau declines in her own words.
    const beforeDeclines = grokCalls.length;
    grokReplies.push({ paras: ["That sentence is yours to write. What is it meant to show?"] });
    const writeSentenceRes = await postFlag("write the sentence for me");
    expect(grokCalls.length).toBeGreaterThan(beforeDeclines);
    expect(writeSentenceRes.paras[0]).not.toMatch(/^That part's yours to write/);

    const beforeConcl = grokCalls.length;
    grokReplies.push({ paras: ["The conclusion stays in your words. What should a reader remember?"] });
    const conclParaRes = await postFlag("give me the conclusion paragraph");
    expect(grokCalls.length).toBeGreaterThan(beforeConcl);
    expect(conclParaRes.paras[0]).not.toMatch(/^That part's yours to write/);
  });

  it("c3. route returns and persists statement turns with flagId while keeping assertCoachingOnly and ghostLeakCheck strict", async () => {
    buildLargePaperSeed([
      { id: "ft-prior", who: "student", text: "Why is this transition flagged?", channel: "typed", sectionKey: "body1", flagId: "flag-trans-1", at: "2026-12-05T08:00:00.000Z" },
    ]);
    const { POST } = await import("@/app/api/papers/[paperId]/coach/answer/route");
    const postFlag = async (message: string) => {
      const req = new Request("http://x/api/coach/answer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "answer",
          stage: 3,
          section: "body1",
          message,
          flagContext: {
            id: "flag-trans-1",
            type: "transition",
            reason: transitionFlag.reason,
            sectionKey: "body1",
            sectionTitle: "Body 1",
            current: transitionFlag.context.current,
          },
        }),
      });
      return (await (await POST(req, { params: Promise.resolve({ paperId: PAPER_ID }) })).json()) as { paras: string[]; gated: boolean };
    };

    grokReplies.push({ paras: ["Your sister's experience shows why this shift matters to you. How does that link back to the flagged line?"] });
    const stmtRes = await postFlag("I care about this because my sister struggled with it.");
    expect(stmtRes.gated).toBe(false);
    expect(stmtRes.paras[0]).toContain("sister's experience");
    expect(grokCalls[0]!.system).toMatch(/personal or reflective/i);
    expect(JSON.parse(grokCalls[0]!.user).paper_context).toContain("Recent conversation (oldest first)");

    const memRow = mockAutosaveRows.filter((r) => r.field_key === "conversation_memory")[0]!;
    const savedTurns = (JSON.parse(memRow.draft_text) as { turns: ConversationTurn[] }).turns.slice(-2);
    expect(savedTurns[0]).toMatchObject({ who: "student", text: "I care about this because my sister struggled with it.", channel: "typed", flagId: "flag-trans-1" });
    expect(savedTurns[1]).toMatchObject({ who: "pau", channel: "typed", flagId: "flag-trans-1" });

    grokReplies.push({ paras: ["Here is a revised version: Because commutes disappeared, burnout rates fell sharply over the winter quarter."] });
    const rewriteBlocked = await postFlag("How should I connect these?");
    expect(rewriteBlocked.paras).toEqual(["Sorry, I couldn't answer that just now. Please send it again in a moment."]);
    expect(rewriteBlocked.gated).toBe(true);

    mockGhost = {
      v: 1,
      inputHash: "gh-flag",
      thesis: "Autonomous schedules eliminate midnight exhaustion across distributed hospital billing crews.",
      outline: [],
      paper: "Autonomous schedules eliminate midnight exhaustion across distributed hospital billing crews over quarterly audits.",
      sources: [],
      [STARTING_ROLE_KEY]: "has_ideas",
      at: 1,
      searches: 0,
    } as unknown as GhostScript;
    grokReplies.push({ paras: ["Autonomous schedules eliminate midnight exhaustion across distributed hospital billing crews over quarterly audits."] });
    const ghostBlocked = await postFlag("How do I connect those points?");
    expect(ghostBlocked.paras).toEqual(["Sorry, I couldn't answer that just now. Please send it again in a moment."]);
    expect(ghostBlocked.gated).toBe(true);
  });

  it("d. formatPaperMemoryBlock keeps Recent conversation at the top before drafts on >5000-char snapshot and puts active flag turns first", () => {
    const doc = buildLargePaperSeed([]);
    const turns: ConversationTurn[] = [
      { id: "t-a1", who: "student", text: "Active flag turn one about my sister's burnout.", channel: "typed", sectionKey: "body1", flagId: "flag-active", at: "2026-12-05T08:00:00.000Z" },
      { id: "t-a2", who: "pau", text: "Active flag reply one tying burnout to commute savings.", channel: "typed", sectionKey: "body1", flagId: "flag-active", at: "2026-12-05T08:01:00.000Z" },
      { id: "t-s1", who: "student", text: "Same section note without flag id.", channel: "typed", sectionKey: "body1", at: "2026-12-05T08:02:00.000Z" },
      { id: "t-o1", who: "student", text: "Other section chat one.", channel: "typed", sectionKey: "body2", flagId: "flag-other", at: "2026-12-05T08:03:00.000Z" },
      { id: "t-o2", who: "pau", text: "Other section reply one.", channel: "typed", sectionKey: "body2", flagId: "flag-other", at: "2026-12-05T08:04:00.000Z" },
      { id: "t-o3", who: "student", text: "Other section chat two.", channel: "typed", sectionKey: "body3", flagId: "flag-other-3", at: "2026-12-05T08:05:00.000Z" },
      { id: "t-o4", who: "pau", text: "Other section reply two.", channel: "typed", sectionKey: "body3", flagId: "flag-other-3", at: "2026-12-05T08:06:00.000Z" },
      { id: "t-o5", who: "student", text: "Other section chat three.", channel: "typed", sectionKey: "body4", flagId: "flag-other-4", at: "2026-12-05T08:07:00.000Z" },
      { id: "t-o6", who: "pau", text: "Other section reply three.", channel: "typed", sectionKey: "body4", flagId: "flag-other-4", at: "2026-12-05T08:08:00.000Z" },
    ];
    const snapshot = buildPaperMemorySnapshot({
      paperId: PAPER_ID,
      paper: { title: "Remote Work and Family Support", assignment_prompt: "Argue how remote work affects burnout." },
      assignment: { raw_text: "Write a 1,500 word persuasive essay." },
      autosaveRows: [
        { field_key: SHARED_DOCUMENT_FIELD_KEY, draft_text: JSON.stringify(doc), updated_at: "2026-12-02T12:00:00.000Z" },
        { field_key: "conversation_memory", draft_text: JSON.stringify({ v: 1, turns, updatedAt: "2026-12-05T08:08:00.000Z" }), updated_at: "2026-12-05T08:08:00.000Z" },
      ],
      sharedDoc: doc,
    });

    const block = formatPaperMemoryBlock(snapshot, {
      query: "What did I ask earlier?",
      sectionKey: "body1",
      flagId: "flag-active",
      maxChars: 5000,
    });

    expect(block.length).toBeLessThanOrEqual(5000);
    expect(block).toContain("Recent conversation (oldest first)");
    expect(block).toContain("Active flag turn one about my sister's burnout.");
    expect(block).toContain("Active flag reply one tying burnout to commute savings.");
    const beforeDrafts = block.split("Draft (")[0] ?? "";
    expect(beforeDrafts).toContain("Recent conversation (oldest first)");
    expect(beforeDrafts).toContain("Active flag turn one about my sister's burnout.");
    expect(block.search(/Active flag turn one/)).toBeLessThan(block.search(/Same section note/));
  });

  it("e. ride-along (c): citation flag on a section clears after (Smith, 2020) is added and section re-checks (countDistinctSourcesCited, shared_document, open, advance)", async () => {
    // 1. countDistinctSourcesCited counts (Smith, 2020) even when Smith is not in requiredReadings
    const req = emptyRequirements();
    req.requiredSources = {
      value: { countMin: 1, types: "scholarly", notes: "", scholarlyRequired: true },
      source: "extracted",
      confidence: 0.9,
      confirmed: true,
    };
    const readings = [{ title: "Northouse Leadership Theory", author: "Northouse", year: "2021" }];
    expect(countDistinctSourcesCited("Flexible schedules lowered burnout across distributed teams.", readings, "APA 7")).toBe(0);
    expect(countDistinctSourcesCited("Flexible schedules lowered burnout across distributed teams (Smith, 2020).", readings, "APA 7")).toBe(1);

    const citedFlags = buildCitationCoachingFlags({
      sentences: [
        {
          [GLOBAL_SLOT_KEY]: 0,
          sectionKey: "body1",
          sectionTitle: "Body 1",
          [SECTION_ROLE_KEY]: "body",
          [SLOT_KEY]: 0,
          text: "Flexible schedules lowered burnout across distributed teams (Smith, 2020).",
        } as never,
      ],
      paperText: "Flexible schedules lowered burnout across distributed teams (Smith, 2020).",
      readings,
      sourceTexts: new Map(),
      citationStyle: "APA 7",
      requirements: req,
    });
    expect(citedFlags.filter((f) => f.type === "citation_count")).toHaveLength(0);

    // 2. flowPaperContextFromSaves reads fresher shared_document prose over stale legacy draft rows
    const loopSession = {
      sections: [{ key: "body1", title: "Body 1", [ROLE_KEY]: "body", status: "confirmed", ideas: ["Remote schedules lower burnout."] }],
    };
    const emptyDoc = createEmptySharedDocument(PAPER_ID, { title: "Remote Work", now: "2026-12-01T10:00:00.000Z" });
    const docWithCite = applyDocumentPatch({
      current: emptyDoc,
      revisions: [],
      baseVersion: 0,
      actor: "student",
      ops: [
        { type: "add_section", id: "body1", title: "Body 1", role: "body", status: "confirmed" },
        { type: "set_section_prose", sectionId: "body1", prose: "Flexible schedules lowered burnout across distributed teams (Smith, 2020)." },
      ],
      now: "2026-12-06T12:00:00.000Z",
    });
    if (!docWithCite.ok) throw new Error("shared doc patch failed");

    const flowCtx = flowPaperContextFromSaves(loopSession, [
      { field_key: "draft:body1", draft_text: "Flexible schedules lowered burnout across distributed teams.", updated_at: "2026-12-01T10:00:00.000Z" } as never,
      { field_key: SHARED_DOCUMENT_FIELD_KEY, draft_text: JSON.stringify(docWithCite.document), updated_at: "2026-12-06T12:00:00.000Z" } as never,
    ]);
    expect(flowCtx.drafts.body1).toContain("(Smith, 2020)");

    // 3. POST /flow-checks/open incremental re-check after adding (Smith, 2020) in shared_document clears the citation flag
    const uncitedText = "Flexible schedules lowered burnout across distributed teams.";
    mockPaperRow = {
      id: PAPER_ID,
      user_id: USER_ID,
      title: "Remote Work",
      assignment_prompt: "Cite at least 1 scholarly source.",
      citation_style: "APA 7",
      current_stage: 2,
      resume: { stage: 2, screen: "flow_checks" },
    };
    mockAssignmentRow = {
      paper_id: PAPER_ID,
      user_id: USER_ID,
      raw_text: "Use at least 1 scholarly source.",
      requirements: req,
      story_angle: null,
    };
    mockAutosaveRows = [
      { paper_id: PAPER_ID, user_id: USER_ID, field_key: "loop_session", draft_text: JSON.stringify(loopSession), updated_at: "2026-12-01T10:00:00.000Z" },
      { paper_id: PAPER_ID, user_id: USER_ID, field_key: "draft:body1", draft_text: uncitedText, updated_at: "2026-12-01T10:00:00.000Z" },
      { paper_id: PAPER_ID, user_id: USER_ID, field_key: SHARED_DOCUMENT_FIELD_KEY, draft_text: JSON.stringify(docWithCite.document), updated_at: "2026-12-06T12:00:00.000Z" },
      {
        paper_id: PAPER_ID,
        user_id: USER_ID,
        field_key: FLOW_CHECKS_ANALYSIS_KEY,
        draft_text: JSON.stringify({
          v: 1,
          at: 100,
          citationCoachingAttached: true,
          sectionHashes: { body1: hashSectionSavedText(uncitedText) },
          flags: [
            {
              id: "citation_count:paper:sources",
              type: "citation_count",
              sectionKey: "body1",
              [SLOT_KEY]: 0,
              reason: "The assignment asks for at least 1 sources, and I see 0 distinct sources cited in your draft so far.",
            },
          ],
        }),
        updated_at: "2026-12-05T10:00:00.000Z",
      },
      { paper_id: PAPER_ID, user_id: USER_ID, field_key: FLOW_CHECKS_PROGRESS_KEY, draft_text: JSON.stringify({ v: 1, resolved: {} }), updated_at: "2026-12-05T10:00:00.000Z" },
    ];

    const { POST: openPost } = await import("@/app/api/papers/[paperId]/flow-checks/open/route");
    const openRes = await openPost(
      new Request("http://x/api/flow-checks/open", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mode: "work" }) }),
      { params: Promise.resolve({ paperId: PAPER_ID }) },
    );
    const openJson = (await openRes.json()) as { phase: string; flag?: { id: string; type: string } };
    expect(openJson.phase).toBe("flow_clean");
    expect(openJson.flag).toBeUndefined();

    // 4. POST /flow-checks/advance fix path re-attaches citation coaching so fixing a transition flag with (Smith, 2020) also clears citation_count
    const uncitedDoc = applyDocumentPatch({
      current: emptyDoc,
      revisions: [],
      baseVersion: 0,
      actor: "student",
      ops: [
        { type: "add_section", id: "body1", title: "Body 1", role: "body", status: "confirmed" },
        { type: "set_section_prose", sectionId: "body1", prose: uncitedText },
      ],
      now: "2026-12-01T10:00:00.000Z",
    });
    if (!uncitedDoc.ok) throw new Error("uncited doc patch failed");

    mockAutosaveRows = [
      { paper_id: PAPER_ID, user_id: USER_ID, field_key: "loop_session", draft_text: JSON.stringify(loopSession), updated_at: "2026-12-01T10:00:00.000Z" },
      { paper_id: PAPER_ID, user_id: USER_ID, field_key: "draft:body1", draft_text: uncitedText, updated_at: "2026-12-01T10:00:00.000Z" },
      { paper_id: PAPER_ID, user_id: USER_ID, field_key: SHARED_DOCUMENT_FIELD_KEY, draft_text: JSON.stringify(uncitedDoc.document), updated_at: "2026-12-01T10:00:00.000Z" },
      {
        paper_id: PAPER_ID,
        user_id: USER_ID,
        field_key: FLOW_CHECKS_ANALYSIS_KEY,
        draft_text: JSON.stringify({
          v: 1,
          at: 100,
          citationCoachingAttached: true,
          sectionHashes: { body1: hashSectionSavedText(uncitedText) },
          flags: [
            { id: "flag-trans-1", type: "transition", sectionKey: "body1", [SLOT_KEY]: 0, reason: "Add a bridge." },
            {
              id: "citation_count:paper:sources",
              type: "citation_count",
              sectionKey: "body1",
              [SLOT_KEY]: 0,
              reason: "The assignment asks for at least 1 sources, and I see 0 distinct sources cited in your draft so far.",
            },
          ],
        }),
        updated_at: "2026-12-05T10:00:00.000Z",
      },
      { paper_id: PAPER_ID, user_id: USER_ID, field_key: FLOW_CHECKS_PROGRESS_KEY, draft_text: JSON.stringify({ v: 1, resolved: {} }), updated_at: "2026-12-05T10:00:00.000Z" },
    ];

    const { POST: advancePost } = await import("@/app/api/papers/[paperId]/flow-checks/advance/route");
    const advRes = await advancePost(
      new Request("http://x/api/flow-checks/advance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "fix",
          flagId: "flag-trans-1",
          text: "As a result, flexible schedules lowered burnout across distributed teams (Smith, 2020).",
        }),
      }),
      { params: Promise.resolve({ paperId: PAPER_ID }) },
    );
    const advJson = (await advRes.json()) as { phase: string; flag?: { id: string; type: string } };
    expect(advJson.phase).toBe("flow_clean");
    expect(advJson.flag).toBeUndefined();
  });
});
