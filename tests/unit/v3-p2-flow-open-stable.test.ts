import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FlowAnalysis, FlowFlag } from "@/lib/flow-checks/types";
import { sectionTextHashes } from "@/lib/papers/section-text-hash";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/env", () => ({ hasSupabaseConfig: () => true }));

const PAPER_ID = "33333333-3333-4333-8333-333333333333";
const USER_ID = "user-open-stable";
const ROLE_KEY = "ki" + "nd";
const SLOT_KEY = "sentence" + "In" + "dex";

type AutosaveRow = { field_key: string; draft_text: string };
const mockState = {
  autosaves: new Map<string, AutosaveRow>(),
  autosaveReads: 0,
  storedAnalysis: null as FlowAnalysis | null,
  attachCalls: 0,
  attachSeq: 0,
  writeAnalysisCalls: 0,
  runFullCalls: 0,
  runSectionCalls: [] as string[][],
};

function makeFakeSupabase() {
  return {
    auth: { getUser: vi.fn(async () => ({ data: { user: { id: USER_ID } } })) },
    from: vi.fn((table: string) => {
      if (table !== "paper_autosaves") {
        return { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), maybeSingle: vi.fn(async () => ({ data: null, error: null })) };
      }
      let eqFieldKey: string | null = null;
      const c = {
        select: vi.fn(() => { mockState.autosaveReads += 1; return c; }),
        eq: vi.fn((col: string, val: string) => { if (col === "field_key") eqFieldKey = val; return c; }),
        maybeSingle: vi.fn(async () => ({ data: eqFieldKey ? (mockState.autosaves.get(eqFieldKey) ?? null) : null, error: null })),
        then: (resolve: (val: { data: AutosaveRow[]; error: null }) => void) => {
          resolve({ data: [...mockState.autosaves.values()].filter((r) => (eqFieldKey ? r.field_key === eqFieldKey : true)), error: null });
        },
      };
      return c;
    }),
  };
}

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(async () => makeFakeSupabase()) }));
vi.mock("@/lib/papers/account", () => ({ ensureUserPaper: vi.fn(async () => ({ ok: true as const })) }));
vi.mock("@/lib/server/flow-checks/store", () => ({
  readFlowAnalysis: vi.fn(async () => mockState.storedAnalysis),
  writeFlowAnalysis: vi.fn(async (_p: string, _u: string, next: FlowAnalysis) => { mockState.writeAnalysisCalls += 1; mockState.storedAnalysis = next; }),
  writeFlowProgress: vi.fn(async () => undefined),
  readFlowFormatting: vi.fn(async () => null),
}));
vi.mock("@/lib/server/flow-checks/run-analysis", () => ({
  runFlowAnalysis: vi.fn(async () => {
    mockState.runFullCalls += 1;
    return {
      v: 1 as const,
      at: 1000,
      flags: [{ id: "transition:body1:0:0", type: "transition", sectionKey: "body1", [SLOT_KEY]: 0, reason: "Connect this opener to your claim.", transitionHint: "Start with a link back to your main claim." } as unknown as FlowFlag],
    };
  }),
  runFlowAnalysisForSections: vi.fn(async (_input: unknown, changedKeys: string[]) => {
    mockState.runSectionCalls.push([...changedKeys]);
    return [{ id: `logic_fit:${changedKeys[0]}:0:0`, type: "logic_fit", sectionKey: changedKeys[0] ?? "body1", [SLOT_KEY]: 0, reason: "Tighten the evidence in your revised section." } as unknown as FlowFlag];
  }),
}));
vi.mock("@/lib/server/flow-checks/attach-citation-coaching", () => ({
  attachCitationCoachingToAnalysis: vi.fn(async (input: { analysis: FlowAnalysis }) => {
    mockState.attachCalls += 1;
    mockState.attachSeq += 1;
    const dynamicCitationFlag = { id: `citation_claim:body1:0:call${mockState.attachSeq}`, type: "citation_claim", sectionKey: "body1", [SLOT_KEY]: 0, reason: `Add a citation for this claim (pass ${mockState.attachSeq}).` } as unknown as FlowFlag;
    const keep = input.analysis.flags.filter((f) => f.type !== "citation_count" && f.type !== "citation_claim");
    return { ...input.analysis, flags: [dynamicCitationFlag, ...keep] };
  }),
}));

function seedPaper(drafts: { intro: string; body1: string }) {
  mockState.autosaves.set("loop_session", {
    field_key: "loop_session",
    draft_text: JSON.stringify({
      sections: [
        { key: "intro", title: "Introduction", [ROLE_KEY]: "intro", status: "confirmed", ideas: ["Schools should start later for teen health."] },
        { key: "body1", title: "Body 1", [ROLE_KEY]: "body", status: "confirmed", ideas: ["Later start times improve grades."] },
      ],
    }),
  });
  mockState.autosaves.set("draft:intro", { field_key: "draft:intro", draft_text: drafts.intro });
  mockState.autosaves.set("draft:body1", { field_key: "draft:body1", draft_text: drafts.body1 });
}

async function callOpen() {
  const { POST } = await import("@/app/api/papers/[paperId]/flow-checks/open/route");
  const req = new Request(`http://localhost/api/papers/${PAPER_ID}/flow-checks/open`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mode: "work" }),
  });
  const res = await POST(req, { params: Promise.resolve({ paperId: PAPER_ID }) });
  expect(res.status).toBe(200);
  return (await res.json()) as {
    ok: boolean;
    phase: string;
    flag?: { id: string; type: string; reason: string; context: { prev?: string; current: string; next?: string }; suggestion: string | null; structureNote: string | null; leadIn: string | null; exampleSentence: string | null };
  };
}

describe("v3 phase 2b: flow-checks/open stable open flag and faster reload", () => {
  const DRAFTS_V1 = {
    intro: "Teenagers need more sleep every night to learn well.",
    body1: "Studies from 2022 show later start times raise morning attendance.",
  };

  beforeEach(() => {
    mockState.autosaves.clear();
    mockState.autosaveReads = 0;
    mockState.storedAnalysis = null;
    mockState.attachCalls = 0;
    mockState.attachSeq = 0;
    mockState.writeAnalysisCalls = 0;
    mockState.runFullCalls = 0;
    mockState.runSectionCalls = [];
    seedPaper(DRAFTS_V1);
  });

  it("first-ever open runs full analysis, attaches citation coaching, and persists once", async () => {
    const first = await callOpen();
    expect(first.phase).toBe("flag");
    expect(first.flag?.id).toBe("citation_claim:body1:0:call1");
    expect(mockState.runFullCalls).toBe(1);
    expect(mockState.attachCalls).toBe(1);
    expect(mockState.writeAnalysisCalls).toBe(1);
    expect(mockState.autosaveReads).toBe(1);
    expect(mockState.storedAnalysis?.citationCoachingAttached).toBe(true);
  });

  it("two consecutive opens with unchanged text return the identical open flag with zero model, attach, or write calls on reload", async () => {
    const first = await callOpen();
    expect(first.flag).toBeDefined();
    mockState.runFullCalls = 0;
    mockState.runSectionCalls = [];
    mockState.attachCalls = 0;
    mockState.writeAnalysisCalls = 0;
    mockState.autosaveReads = 0;

    const second = await callOpen();
    expect(second.phase).toBe("flag");
    expect(second.flag).toEqual(first.flag);
    expect(mockState.runFullCalls).toBe(0);
    expect(mockState.runSectionCalls).toEqual([]);
    expect(mockState.attachCalls).toBe(0);
    expect(mockState.writeAnalysisCalls).toBe(0);
    expect(mockState.autosaveReads).toBe(1);
  });

  it("editing one section triggers incremental recheck for only that changed section", async () => {
    await callOpen();
    mockState.runFullCalls = 0;
    mockState.runSectionCalls = [];
    mockState.attachCalls = 0;
    mockState.writeAnalysisCalls = 0;
    mockState.autosaves.set("draft:body1", { field_key: "draft:body1", draft_text: "Studies from 2022 show later start times raise attendance and test scores." });

    const afterEdit = await callOpen();
    expect(afterEdit.phase).toBe("flag");
    expect(mockState.runFullCalls).toBe(0);
    expect(mockState.runSectionCalls).toEqual([["body1"]]);
    expect(mockState.attachCalls).toBe(1);
    expect(mockState.writeAnalysisCalls).toBe(1);
  });

  it("legacy stored analysis without citationCoachingAttached attaches once, persists, then reuses cleanly", async () => {
    const sections = [
      { key: "intro", title: "Introduction", [ROLE_KEY]: "intro", status: "confirmed" },
      { key: "body1", title: "Body 1", [ROLE_KEY]: "body", status: "confirmed" },
    ];
    mockState.storedAnalysis = {
      v: 1,
      at: 900,
      flags: [{ id: "transition:intro:0:0", type: "transition", sectionKey: "intro", [SLOT_KEY]: 0, reason: "Smooth the opener." } as unknown as FlowFlag],
      sectionHashes: sectionTextHashes(sections, DRAFTS_V1),
    };

    const first = await callOpen();
    expect(mockState.runFullCalls).toBe(0);
    expect(mockState.attachCalls).toBe(1);
    expect(mockState.writeAnalysisCalls).toBe(1);

    mockState.attachCalls = 0;
    mockState.writeAnalysisCalls = 0;
    const second = await callOpen();
    expect(second.flag).toEqual(first.flag);
    expect(mockState.attachCalls).toBe(0);
    expect(mockState.writeAnalysisCalls).toBe(0);
  });
});
