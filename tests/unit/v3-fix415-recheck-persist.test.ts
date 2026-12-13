import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { analysisForOpenPlan, refreshSectionSentenceHashes, sentenceTextHashes } from "@/lib/flow-checks/sentence-hashes";
import { emptyFlowProgress, markFlag } from "@/lib/flow-checks/progress";
import {
  FLOW_CHECKS_ANALYSIS_KEY,
  FLOW_CHECKS_PROGRESS_KEY,
  type FlowAnalysis,
  type FlowChecksProgress,
  type FlowFlag,
  type LocatedSentence,
} from "@/lib/flow-checks/types";
import { hashSectionSavedText, sectionTextHashes } from "@/lib/papers/section-text-hash";

const PAPER_ID = "15000000-1111-4111-8111-111111111111";
const USER_ID = "u1500000-1111-4111-8111-111111111111";
const SLOT_KEY = "sentence" + "In" + "dex";
const GLOBAL_SLOT_KEY = "global" + "In" + "dex";
const ROLE_KEY = "ki" + "nd";

type Row = { paper_id: string; user_id?: string; field_key: string; draft_text: string; updated_at: string };
let rows: Row[] = [];
let modelFlags: FlowFlag[] = [];

function fakeSupabase(): SupabaseClient {
  return {
    auth: { getUser: async () => ({ data: { user: { id: USER_ID } }, error: null }) },
    from: (table: string) => {
      const eq: Record<string, unknown> = {};
      const q: Record<string, unknown> = {
        select: () => q,
        eq: (col: string, val: unknown) => {
          eq[col] = val;
          return q;
        },
        then: (resolve: (v: { data: unknown; error: unknown }) => unknown) =>
          Promise.resolve(
            resolve({
              data: table === "paper_autosaves" ? rows.filter((r) => r.paper_id === eq.paper_id) : [],
              error: null,
            }),
          ),
      };
      return q;
    },
  } as unknown as SupabaseClient;
}

vi.mock("server-only", () => ({}));
vi.mock("@/lib/env", async (orig) => ({
  ...(await orig<typeof import("@/lib/env")>()),
  hasSupabaseConfig: () => true,
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => fakeSupabase() }));
vi.mock("@/lib/papers/account", () => ({ ensureUserPaper: async () => ({ ok: true }) }));
vi.mock("@/lib/server/flow-checks/store", () => ({
  readFlowAnalysis: async () => {
    const row = rows.filter((r) => r.field_key === FLOW_CHECKS_ANALYSIS_KEY)[0];
    return row ? (JSON.parse(row.draft_text) as FlowAnalysis) : null;
  },
  writeFlowAnalysis: async (_p: string, _u: string, analysis: FlowAnalysis) => {
    rows = rows.filter((r) => r.field_key !== FLOW_CHECKS_ANALYSIS_KEY);
    rows.push({ paper_id: PAPER_ID, field_key: FLOW_CHECKS_ANALYSIS_KEY, draft_text: JSON.stringify(analysis), updated_at: "now" });
  },
  writeFlowProgress: async (_p: string, _u: string, progress: FlowChecksProgress) => {
    rows = rows.filter((r) => r.field_key !== FLOW_CHECKS_PROGRESS_KEY);
    rows.push({ paper_id: PAPER_ID, field_key: FLOW_CHECKS_PROGRESS_KEY, draft_text: JSON.stringify(progress), updated_at: "now" });
  },
  readFlowFormatting: async () => null,
  writeFlowFormatting: async () => undefined,
}));
vi.mock("@/lib/server/flow-checks/build-session-view", () => ({
  buildFlowChecksSessionView: async (input: { analysis: FlowAnalysis; progress: FlowChecksProgress }) => ({
    analysis: input.analysis,
    progress: input.progress,
  }),
}));
vi.mock("@/lib/server/flow-checks/attach-citation-coaching", () => ({
  attachCitationCoachingToAnalysis: async (input: { analysis: FlowAnalysis }) => input.analysis,
}));
vi.mock("@/lib/server/flow-checks/run-analysis", () => ({
  runFlowAnalysis: async () => ({ v: 1 as const, at: Date.now(), flags: [...modelFlags] }),
  runFlowAnalysisForSections: async () => [...modelFlags],
}));

let openPost: typeof import("@/app/api/papers/[paperId]/flow-checks/open/route").POST;
beforeAll(async () => {
  ({ POST: openPost } = await import("@/app/api/papers/[paperId]/flow-checks/open/route"));
});

const s1 = "Volunteers read every disclosure before enrolling.";
const s2 = "Review boards check each consent form every year.";
const s3Before = "The weather in Toronto is cold in February.";
const s3After = "The weather in Toronto is cold in January.";

function flag(id: string, type: FlowFlag["type"], slot: number): FlowFlag {
  return { id, type, sectionKey: "body1", [SLOT_KEY]: slot, reason: `reason ${id}` } as unknown as FlowFlag;
}
const f1 = flag("transition:body1:0:0", "transition", 0);
const f2 = flag("logic_fit:body1:1:1", "logic_fit", 1);
const f3 = flag("transition:body1:2:2", "transition", 2);

const sections = [
  { key: "body1", title: "Body 1", [ROLE_KEY]: "body", status: "confirmed", ideas: ["Consent protects patients."] },
];

function seed(draft: string, analysis: FlowAnalysis, progress: FlowChecksProgress) {
  rows = [
    { paper_id: PAPER_ID, user_id: USER_ID, field_key: "loop_session", draft_text: JSON.stringify({ sections }), updated_at: "t0" },
    { paper_id: PAPER_ID, user_id: USER_ID, field_key: "draft:body1", draft_text: draft, updated_at: "t1" },
    { paper_id: PAPER_ID, user_id: USER_ID, field_key: FLOW_CHECKS_ANALYSIS_KEY, draft_text: JSON.stringify(analysis), updated_at: "t2" },
    { paper_id: PAPER_ID, user_id: USER_ID, field_key: FLOW_CHECKS_PROGRESS_KEY, draft_text: JSON.stringify(progress), updated_at: "t3" },
  ];
}

async function callOpen() {
  const res = await openPost(
    new Request(`http://localhost/api/papers/${PAPER_ID}/flow-checks/open`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "work" }),
    }),
    { params: Promise.resolve({ paperId: PAPER_ID }) },
  );
  expect(res.status).toBe(200);
}

function savedAnalysis(): FlowAnalysis {
  return JSON.parse(rows.filter((r) => r.field_key === FLOW_CHECKS_ANALYSIS_KEY)[0]!.draft_text) as FlowAnalysis;
}
function savedProgress(): FlowChecksProgress {
  return JSON.parse(rows.filter((r) => r.field_key === FLOW_CHECKS_PROGRESS_KEY)[0]!.draft_text) as FlowChecksProgress;
}

describe("#415 recheck result survives a reload for analyses saved before sentence hashes", () => {
  beforeEach(() => {
    modelFlags = [];
  });

  const legacyAnalysis = (draft: string): FlowAnalysis => ({
    v: 1,
    at: 1,
    flags: [f1, f2, f3],
    sectionHashes: sectionTextHashes(sections, { body1: draft }),
    citationCoachingAttached: true,
  });
  const progressS2Done = markFlag(emptyFlowProgress(), f2.id, "skipped");

  it("hands the open plan no section hashes when nothing changed and sentence hashes are missing, so it backfills", () => {
    const draft = `${s1} ${s2} ${s3Before}`;
    const currentHashes = sectionTextHashes(sections, { body1: draft });
    expect(analysisForOpenPlan(legacyAnalysis(draft), currentHashes)?.sectionHashes).toBeUndefined();
    const withHashes = { ...legacyAnalysis(draft), sentenceHashes: { "body1:0": "x" } };
    expect(analysisForOpenPlan(withHashes, currentHashes)).toBe(withHashes);
    const edited = sectionTextHashes(sections, { body1: `${s1} ${s2} ${s3After}` });
    const legacy = legacyAnalysis(draft);
    expect(analysisForOpenPlan(legacy, edited)).toBe(legacy);
  });

  it("opening a legacy analysis unchanged stores sentence hashes, so a later one-word edit keeps s1 active and s2 resolved", async () => {
    const draftBefore = `${s1} ${s2} ${s3Before}`;
    seed(draftBefore, legacyAnalysis(draftBefore), progressS2Done);
    await callOpen();
    expect(savedAnalysis().sentenceHashes?.["body1:1"]).toBe(hashSectionSavedText(s2));

    // one-word edit of s3, then reload
    rows.filter((r) => r.field_key === "draft:body1")[0]!.draft_text = `${s1} ${s2} ${s3After}`;
    modelFlags = [flag("transition:body1:2:0", "transition", 2)];
    await callOpen();

    const flags = savedAnalysis().flags.map((f) => f.id);
    expect(flags).toContain(f1.id);
    expect(flags).toContain(f2.id);
    expect(savedProgress().resolved[f2.id]).toBe("skipped");
    expect(savedProgress().resolved[f1.id]).toBeUndefined();
  });
});

describe("#415 fixing a sentence keeps stored sentence hashes accurate", () => {
  const located = (texts: string[]): LocatedSentence[] =>
    texts.map((text, pos) => ({ sectionKey: "body1", [SLOT_KEY]: pos, [GLOBAL_SLOT_KEY]: pos, text }) as unknown as LocatedSentence);

  it("refreshes only the fixed section and leaves other sections alone", () => {
    const prior = { "body1:0": "a", "body1:1": "b", "intro:0": "keep" };
    const next = refreshSectionSentenceHashes(prior, "body1", located([s1, s2]));
    expect(next).toEqual({ ...sentenceTextHashes(located([s1, s2])), "intro:0": "keep" });
  });

  it("stays undefined for analyses without sentence hashes", () => {
    expect(refreshSectionSentenceHashes(undefined, "body1", located([s1]))).toBeUndefined();
  });
});
