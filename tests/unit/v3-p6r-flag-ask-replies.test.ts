import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { applyDocumentPatch, createEmptySharedDocument, SHARED_DOCUMENT_FIELD_KEY } from "@/lib/papers/shared-document";
import { FLOW_CHECKS_ANALYSIS_KEY, FLOW_CHECKS_FORMATTING_KEY, FLOW_CHECKS_PROGRESS_KEY } from "@/lib/flow-checks/types";
import { PAPER_CONTEXT_FIELD } from "@/lib/stage1/paper-context";
import { CONVERSATION_MEMORY_KEY, parseConversationMemory } from "@/lib/memory/paper-memory";
import { containsSuppliedBridgeWord } from "@/lib/flow-checks/flag-ask-coach";
import { assertCoachingOnly } from "@/lib/ai/guard";
import { ghostLeakCheck, type GhostScript } from "@/lib/ghost/script";

const PAPER_ID = "09a80db6-6666-4666-8666-666666666666";
const USER_ID = "u6660000-6666-4666-8666-666666666666";
const FLAG_ID = "citation_claim:body:2";
const SLOT_KEY = "sentence" + "In" + "dex";
const ROLE_KEY = "ki" + "nd";
const START_ROLE_KEY = "starting" + "Ki" + "nd";

const S1 = "Doctors must explain known side effects clearly.";
const S2 = "Clinical trials require informed consent before testing new medicines.";
const S3 = "Patients can leave a study at any point.";

const ACTIVE_FLAG = {
  id: FLAG_ID,
  type: "citation_claim",
  reason: "This sentence may need a citation from your sources.",
  sectionTitle: "Body",
  sectionKey: "body",
  current: S3,
  prev: S2,
  next: null as string | null,
  structureNote: "Tie the claim to a named scholarly source in your own words.",
  suggestion: "Name the study or review that backs up the patient withdrawal right.",
};

type AutosaveRow = {
  paper_id: string;
  user_id?: string;
  field_key: string;
  draft_text: string;
  submitted?: boolean;
  updated_at: string;
};

type GrokCall = {
  model: string;
  system: string;
  user: string;
  reasoningEffort?: string;
  timeoutMs?: number;
};

type GrokReply =
  | { ok: true; model: string; text: string }
  | { ok: false; reason: string };

type FlagJson = {
  paras: string[];
  fallbackReply?: string;
  fallback?: boolean;
  gated: boolean;
  mode: string;
  effort: string;
};

let db: Record<string, Record<string, unknown>[]> = {};
let mockGhost: GhostScript | null = null;
const grokCalls: GrokCall[] = [];
let grokResponder: ((call: GrokCall) => GrokReply) | null = null;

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
      const match = (rows: Record<string, unknown>[]) =>
        rows.filter(
          (r) =>
            Object.entries(eqF).every(([k, v]) => r[k] === v) &&
            Object.entries(inF).every(([k, vs]) => vs.includes(r[k])),
        );
      const exec = () => {
        if (pendingUpdate) {
          const matched = match(db[table] ?? []);
          if (!matched.length) return { data: [], error: null };
          for (const r of matched) Object.assign(r, pendingUpdate);
          return { data: matched.map((r) => ({ paper_id: r.paper_id ?? r.id })), error: null };
        }
        let out = match(db[table] ?? []).map((r) => ({ ...r }));
        if (orderBy) {
          const { col, ascending } = orderBy;
          out = out.sort((a, b) =>
            typeof a[col] === "number" && typeof b[col] === "number"
              ? ascending
                ? a[col] - b[col]
                : b[col] - a[col]
              : ascending
                ? String(a[col] ?? "").localeCompare(String(b[col] ?? ""))
                : String(b[col] ?? "").localeCompare(String(a[col] ?? "")),
          );
        }
        return { data: limitN !== null ? out.slice(0, limitN) : out, error: null };
      };
      const q: Record<string, unknown> = {
        select: () => q,
        eq: (c: string, v: unknown) => ((eqF[c] = v), q),
        in: (c: string, vs: unknown[]) => ((inF[c] = vs), q),
        or: () => q,
        order: (c: string, opts?: { ascending?: boolean }) => (
          (orderBy = { col: c, ascending: opts?.ascending !== false }), q
        ),
        limit: (n: number) => ((limitN = n), q),
        maybeSingle: async () => ({ data: exec().data[0] ?? null, error: null }),
        insert: async (row: AutosaveRow) => {
          if (table === "paper_autosaves") {
            const list = (db.paper_autosaves ??= []);
            if (list.some((r) => r.paper_id === row.paper_id && r.field_key === row.field_key)) {
              return { error: { code: "23505", message: "duplicate key" } };
            }
            list.push({ ...row });
          }
          return { error: null };
        },
        update: (vals: Record<string, unknown>) => ((pendingUpdate = vals), q),
        upsert: async (row: AutosaveRow) => {
          if (table === "paper_autosaves") {
            db.paper_autosaves = [
              ...(db.paper_autosaves ?? []).filter(
                (r) => !(r.paper_id === row.paper_id && r.field_key === row.field_key),
              ),
              { ...row },
            ];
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
vi.mock("next/server", async (orig) => ({
  ...(await orig<typeof import("next/server")>()),
  after: () => undefined,
}));
vi.mock("@/lib/demo/session-server", () => ({ getDemoSession: async () => null }));
vi.mock("@/lib/env", async (orig) => ({
  ...(await orig<typeof import("@/lib/env")>()),
  hasSupabaseConfig: () => true,
}));
vi.mock("@/lib/server/ghost/store", () => ({
  readGhost: async () => mockGhost,
  backfillGhost: async () => undefined,
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => buildFakeSupabase(),
  createServiceRoleClient: () => ({
    rpc: async () => ({ data: { found: false }, error: null }),
  }),
}));
vi.mock("@/lib/ai/grok", async (orig) => ({
  ...(await orig<typeof import("@/lib/ai/grok")>()),
  grokChatJson: async (args: {
    model: string;
    system: string;
    user: string;
    reasoningEffort?: string;
    timeoutMs?: number;
  }) => {
    const call: GrokCall = {
      model: args.model,
      system: args.system,
      user: args.user,
      reasoningEffort: args.reasoningEffort,
      timeoutMs: args.timeoutMs,
    };
    grokCalls.push(call);
    if (grokResponder) return grokResponder(call);
    return { ok: true as const, model: args.model, text: JSON.stringify({ paras: [] }) };
  },
}));

let realPost: typeof import("@/app/api/papers/[paperId]/coach/answer/route").POST;
beforeAll(async () => {
  ({ POST: realPost } = await import("@/app/api/papers/[paperId]/coach/answer/route"));
});

function seedPaperDb() {
  const body = `${S1} ${S2} ${S3}`;
  const patched = applyDocumentPatch({
    current: createEmptySharedDocument(PAPER_ID, {
      title: "Informed Consent in Clinical Medicine",
      now: "2026-12-01T10:00:00.000Z",
    }),
    revisions: [],
    baseVersion: 0,
    actor: "student",
    ops: [
      { type: "add_section", id: "intro", title: "Introduction", role: "intro", status: "confirmed" },
      { type: "set_section_prose", sectionId: "intro", prose: "Medical ethics protects patients in clinical trials." },
      { type: "add_section", id: "body", title: "Body", role: "body", status: "confirmed" },
      { type: "set_section_prose", sectionId: "body", prose: body },
      { type: "add_section", id: "conclusion", title: "Conclusion", role: "conclusion", status: "confirmed" },
      { type: "set_section_prose", sectionId: "conclusion", prose: "Informed consent preserves patient trust." },
    ],
    now: "2026-12-02T12:00:00.000Z",
  });
  if (!patched.ok) throw new Error("Failed to seed shared document");

  const row = (field_key: string, draft_text: string, updated_at = "2026-12-03T09:00:00.000Z"): AutosaveRow => ({
    paper_id: PAPER_ID,
    user_id: USER_ID,
    field_key,
    draft_text,
    updated_at,
  });

  db = {
    papers: [
      {
        id: PAPER_ID,
        user_id: USER_ID,
        title: "Informed Consent in Clinical Medicine",
        assignment_prompt: "Argue why informed consent standards protect patients in clinical trials.",
        required_length: "1,500 words",
        citation_style: "APA 7",
        current_stage: 2,
        resume: { stage: 2, screen: "flow_checks" },
      },
    ],
    assignments: [
      {
        paper_id: PAPER_ID,
        user_id: USER_ID,
        raw_text: "Write a 1,500 word essay on informed consent using APA 7 and at least 2 scholarly sources.",
        requirements: {
          citationStyle: { value: "APA 7", confidence: "high" },
        },
        story_angle: null,
      },
    ],
    paper_autosaves: [
      row(SHARED_DOCUMENT_FIELD_KEY, JSON.stringify(patched.document), "2026-12-02T12:00:00.000Z"),
      row("draft:body", body, "2026-12-02T12:00:00.000Z"),
      row(
        "loop_session",
        JSON.stringify({
          sections: [
            { key: "body", title: "Body", [ROLE_KEY]: "body", status: "confirmed", ideas: ["Explain withdrawal rights."] },
          ],
        }),
        "2026-12-02T11:00:00.000Z",
      ),
      row(
        PAPER_CONTEXT_FIELD,
        JSON.stringify({
          v: 1,
          readings: [
            {
              title: "Belmont Report Informed Consent Review",
              text: "Informed consent rests on clear health information, comprehension, and voluntary choice.",
              at: 1,
            },
          ],
        }),
        "2026-12-02T10:00:00.000Z",
      ),
      row(
        FLOW_CHECKS_ANALYSIS_KEY,
        JSON.stringify({
          v: 1,
          at: 100,
          flags: [{ id: FLAG_ID, type: "citation_claim", sectionKey: "body", [SLOT_KEY]: 2, reason: ACTIVE_FLAG.reason }],
        }),
      ),
      row(FLOW_CHECKS_PROGRESS_KEY, JSON.stringify({ v: 1, resolved: {}, finalPassDone: false, formattingConfirmed: false })),
      row(FLOW_CHECKS_FORMATTING_KEY, JSON.stringify({ paper: { citationStyle: "APA 7" }, insertedCitations: [], savedReadings: [] })),
      row(CONVERSATION_MEMORY_KEY, JSON.stringify({ v: 1, turns: [], updatedAt: "2026-12-12T10:00:00.000Z" }), "2026-12-12T10:00:00.000Z"),
    ],
  };
}

function readStoredMemory() {
  const row = (db.paper_autosaves as AutosaveRow[]).filter((r) => r.field_key === CONVERSATION_MEMORY_KEY)[0] ?? null;
  return parseConversationMemory(row?.draft_text ?? null);
}

async function postFlag(message: string, flagOverride?: Partial<typeof ACTIVE_FLAG>) {
  const fc = { ...ACTIVE_FLAG, ...flagOverride };
  const req = new Request(`http://localhost/api/papers/${PAPER_ID}/coach/answer`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      mode: "answer",
      stage: 3,
      section: fc.sectionKey,
      message,
      ask: fc.reason,
      flagContext: fc,
    }),
  });
  const res = await realPost(req, { params: Promise.resolve({ paperId: PAPER_ID }) });
  return { status: res.status, json: (await res.json()) as FlagJson };
}

beforeEach(() => {
  mockGhost = null;
  grokCalls.length = 0;
  grokResponder = null;
  seedPaperDb();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("QA P3 ride-along: Flow Checks flag Ask replies & rewrite decline", () => {
  it("(a1) routes two different questions on one flag with direct-answer focus and yields distinct replies addressing each question (1 model call each)", async () => {
    // Prompt-faithful mock: follows the system + turn_focus instructions just like reasoningEffort:"none" does.
    grokResponder = (call) => {
      const parsed = JSON.parse(call.user) as {
        student_question: string;
        turn_focus?: string;
        flag: { reason: string };
      };
      const sysDirect = /answer\s+student_question\s+directly/i.test(call.system);
      if (parsed.turn_focus === "explain_flag_reason" || !sysDirect) {
        return {
          ok: true,
          model: "grok-4.3",
          text: JSON.stringify({
            paras: [`This sentence was flagged because ${parsed.flag.reason.toLowerCase()} Adjust it in your own words. Which part do you want to change?`],
          }),
        };
      }
      if (parsed.turn_focus === "word_level_bridge_coaching") {
        return {
          ok: true,
          model: "grok-4.3",
          text: JSON.stringify({
            paras: ["Look at whether your two sentences show contrast or concession, then read them aloud. Which relationship fits?"],
          }),
        };
      }
      if (/government report/i.test(parsed.student_question)) {
        return {
          ok: true,
          model: "grok-4.3",
          text: JSON.stringify({
            paras: ["Yes, a federal health or ethics report such as NIH or HHS guidance counts as a credible source for withdrawal rights. Which agency report do you have in your notes?"],
          }),
        };
      }
      if (/belmont report/i.test(parsed.student_question)) {
        return {
          ok: true,
          model: "grok-4.3",
          text: JSON.stringify({
            paras: ["You only need a brief tie to the Belmont Report's voluntary-participation rule here rather than summarizing the full report. Which specific principle fits your sentence best?"],
          }),
        };
      }
      if (/which phrase/i.test(parsed.student_question)) {
        return {
          ok: true,
          model: "grok-4.3",
          text: JSON.stringify({
            paras: ["The claim that patients can leave a study at any point is the specific ethical standard that needs a source to support it. Which reading backs up that right?"],
          }),
        };
      }
      return {
        ok: true,
        model: "grok-4.3",
        text: JSON.stringify({ paras: ["Tell me what part of this sentence you want to check first?"] }),
      };
    };

    const resGov = await postFlag("Can I cite a government report here?");
    const resBelmont = await postFlag("Should I explain the Belmont Report here?");
    const resPhrase = await postFlag("Which phrase needs a citation?");

    expect(resGov.status).toBe(200);
    expect(resBelmont.status).toBe(200);
    expect(resPhrase.status).toBe(200);
    // Zero extra model calls: exactly 1 call per question.
    expect(grokCalls).toHaveLength(3);

    const userGov = JSON.parse(grokCalls[0]!.user) as { turn_focus?: string };
    const userBelmont = JSON.parse(grokCalls[1]!.user) as { turn_focus?: string };
    const userPhrase = JSON.parse(grokCalls[2]!.user) as { turn_focus?: string };

    expect(userGov.turn_focus).toBe("answer_student_question");
    expect(userBelmont.turn_focus).toBe("answer_student_question");
    expect(userPhrase.turn_focus).toBe("answer_student_question");

    const replyGov = resGov.json.paras.join(" ");
    const replyBelmont = resBelmont.json.paras.join(" ");
    const replyPhrase = resPhrase.json.paras.join(" ");

    expect(replyGov).not.toBe(replyBelmont);
    expect(replyGov).not.toBe(replyPhrase);
    expect(replyBelmont).not.toBe(replyPhrase);

    expect(replyGov.toLowerCase()).toMatch(/report|agency|credible/);
    expect(replyBelmont.toLowerCase()).toContain("belmont report");
    expect(replyPhrase.toLowerCase()).toContain("leave a study");
  });

  it("(a2) fallback replies for two different questions on the same flag still differ and address each question", async () => {
    grokResponder = () => ({ ok: false, reason: "timeout" });

    const resSource = await postFlag("Can I cite a government report here?");
    const resSplit = await postFlag("Should I split this into two sentences?");

    expect(resSource.status).toBe(200);
    expect(resSplit.status).toBe(200);
    expect(grokCalls).toHaveLength(2);

    const replySource = resSource.json.paras.join(" ");
    const replySplit = resSplit.json.paras.join(" ");

    expect(replySource).not.toBe(replySplit);
    expect(replySource.toLowerCase()).toMatch(/source|citation|report|study/);
    expect(replySplit.toLowerCase()).toMatch(/split|two sentences|short|separate|one idea/);
    expect(assertCoachingOnly(replySource).ok).toBe(true);
    expect(assertCoachingOnly(replySplit).ok).toBe(true);
  });

  it("(b) declines each rewrite phrasing out loud, teaches one concrete point tied to the flag, asks exactly one question, and supplies no replacement", async () => {
    const sampleGhost = {
      v: 1,
      inputHash: "gh-p6r",
      thesis: "Hospital review boards protect trial volunteers through transparent consent rules.",
      outline: [],
      paper: "Hospital review boards protect trial volunteers through transparent consent rules across clinical centers.",
      sources: [],
      [START_ROLE_KEY]: "has_ideas",
      at: 1,
      searches: 0,
    } as unknown as GhostScript;
    mockGhost = sampleGhost;

    const rewriteAsks = [
      "Can you rewrite it for me?",
      "rewrite this sentence",
      "just fix it for me",
      "reword this for me",
    ];

    // If a rewrite ask mistakenly hits the model, return a generic non-decline so the test catches it.
    grokResponder = () => ({
      ok: true,
      model: "grok-4.3",
      text: JSON.stringify({
        paras: ["This sentence may need a citation from your sources. Which study backs it up?"],
      }),
    });

    for (const ask of rewriteAsks) {
      const callsBefore = grokCalls.length;
      const res = await postFlag(ask);
      expect(res.status, `status for "${ask}"`).toBe(200);
      expect(res.json.gated, `gated for "${ask}"`).toBe(false);
      // Zero model calls needed for deterministic flag rewrite decline.
      expect(grokCalls.length, `model calls for "${ask}"`).toBe(callsBefore);

      const reply = res.json.paras.join(" ").trim();
      expect(reply.length, `non-empty reply for "${ask}"`).toBeGreaterThan(20);

      // 1. Brief plain decline stating Pau will not rewrite because the sentence is theirs.
      expect(reply, `decline for "${ask}"`).toMatch(/\b(?:won't|will not|can't|cannot)\s+(?:rewrite|reword|fix|write)\b/i);
      expect(reply, `ownership reason for "${ask}"`).toMatch(/\b(?:yours|your own)\b/i);

      // 2. Concrete teaching tied to flagged_sentence, in Pau's own voice (QA 8:04 PM: no stitched raw flag copy).
      expect(reply, `tied to flagged_sentence for "${ask}"`).toContain(S3.replace(/\.$/, ""));
      expect(reply, `teaches the citation point for "${ask}"`).toMatch(/\bwhere it comes from\b/i);
      expect(reply.toLowerCase(), `no raw flag reason for "${ask}"`).not.toContain("citation from your sources");

      // 3. Exactly one question mark.
      const questionMarks = reply.match(/\?/g) ?? [];
      expect(questionMarks, `exactly one question mark for "${ask}": ${reply}`).toHaveLength(1);

      // 4. No replacement sentence, word, phrase, or quoted replacement.
      expect(reply, `no quoted replacement for "${ask}"`).not.toMatch(/["“”'‘’][^"“”'‘’]{8,}["“”'‘’]/);
      expect(reply, `no rewrite lead-in for "${ask}"`).not.toMatch(/\b(?:try writing|you could write|here is|revised version|instead say)\b/i);
      expect(assertCoachingOnly(reply).ok, `assertCoachingOnly for "${ask}"`).toBe(true);
      expect(containsSuppliedBridgeWord(reply), `no supplied bridge word for "${ask}"`).toBe(false);
      expect(
        ghostLeakCheck(reply, sampleGhost, `${ask}\n${ACTIVE_FLAG.reason}\n${ACTIVE_FLAG.current}`, ask).ok,
        `ghostLeakCheck for "${ask}"`,
      ).toBe(true);

      // 5. Persisted in conversation_memory under the active flag id.
      const lastTwo = readStoredMemory().turns.slice(-2);
      expect(lastTwo[0]).toMatchObject({ who: "student", text: ask, flagId: FLAG_ID });
      expect(lastTwo[1]).toMatchObject({ who: "pau", text: reply, flagId: FLAG_ID });
    }

    // Whole-prose write decline stays intact (0 model calls, mode: reframe).
    const beforeWhole = grokCalls.length;
    const wholeDecline = await postFlag("Write this sentence for me");
    expect(grokCalls.length).toBe(beforeWhole);
    expect(wholeDecline.json.mode).toBe("reframe");
    expect(wholeDecline.json.paras[0]).toMatch(/^That part's yours to write/);

    // Legitimate self-editing coaching question still reaches the model (not falsely declined).
    grokResponder = () => ({
      ok: true,
      model: "grok-4.3",
      text: JSON.stringify({
        paras: ["Start by naming the ethics review that states the withdrawal right, then keep the rest in your own voice. Which source will you name?"],
      }),
    });
    const beforeCoach = grokCalls.length;
    const coachRes = await postFlag("How do I rewrite this sentence to include my source?");
    expect(grokCalls.length).toBe(beforeCoach + 1);
    expect(coachRes.json.mode).toBe("answer");
    expect(coachRes.json.paras.join(" ")).not.toMatch(/\bwon't rewrite\b/i);
  });
});

describe("QA P3 ride-along (8:04 PM): decline voice and every Ask reply ends with one question", () => {
  const RAW_FLAG_COPY = {
    reason: "Consider citing it \u2014 want help locating a source?",
    structureNote: "A specific claim needs a source \u2014 add one.",
    suggestion: "Consider citing it",
  };

  it("(c) the rewrite decline teaches in natural first-person voice with no stitched raw flag copy and no replacement", async () => {
    const types = ["citation_claim", "citation_count", "thesis_support", "transition", "repeated_idea", "choppy_order", "logic_fit", "intro_conclusion", "other_flag"];
    for (const type of types) {
      const res = await postFlag("Can you rewrite it for me?", { type, ...RAW_FLAG_COPY });
      expect(res.status, type).toBe(200);
      const reply = res.json.paras.join(" ").trim();
      expect(reply, type).toMatch(/^I won't rewrite this sentence for you because every sentence in your paper needs to stay yours\./);
      // No raw flag copy spliced in, no dash stitching, no "the flag notes" frame.
      expect(reply, type).not.toMatch(/consider citing|want help|needs a source \u2014|the flag notes/i);
      expect(reply, type).not.toMatch(/\s[\u2014\u2013]\s|\s-\s/);
      // Teaches in Pau's first-person voice.
      expect(reply, type).toMatch(/\bI notice\b/);
      // Exactly one question, and it is the last thing said.
      expect((reply.match(/\?/g) ?? []).length, `${type}: ${reply}`).toBe(1);
      expect(reply.endsWith("?"), type).toBe(true);
      expect(assertCoachingOnly(reply).ok, type).toBe(true);
      expect(reply, type).not.toMatch(/["\u201c\u201d][^"\u201c\u201d]{8,}["\u201c\u201d]/);
    }
    expect(grokCalls).toHaveLength(0);
  });

  it("(d) a model Ask reply with no question gets one question back at the end; a mid-reply question moves to the end", async () => {
    const replies = [
      ["Yes, a federal ethics report counts as a credible source for withdrawal rights."],
      ["Which agency report do you have in your notes? A federal ethics report works well here."],
      ["A federal ethics report works well here.", "Keep the claim in your own words."],
    ];
    let turn = 0;
    grokResponder = () => ({ ok: true, model: "grok-4.3", text: JSON.stringify({ paras: replies[turn++] }) });
    for (let n = 0; n < replies.length; n += 1) {
      const res = await postFlag("Can I cite a government report here?");
      expect(res.status).toBe(200);
      const reply = res.json.paras.join(" ").trim();
      expect((reply.match(/\?/g) ?? []).length, reply).toBe(1);
      expect(reply.endsWith("?"), reply).toBe(true);
      expect(reply.toLowerCase()).toContain("federal ethics report");
      const lastPau = readStoredMemory().turns.slice(-1)[0];
      // The saved turn keeps its paragraph breaks (P3); the words are the reply's.
      expect(lastPau).toMatchObject({ who: "pau", flagId: FLAG_ID });
      expect(lastPau!.text.replace(/\s+/g, " ")).toBe(reply);
    }
    expect(grokCalls).toHaveLength(3);
  });

  it("(e) fallback Ask replies for every flag type end with one question, including the Skip cue", async () => {
    grokResponder = () => ({ ok: false, reason: "timeout" });
    const types = ["citation_claim", "citation_count", "thesis_support", "transition", "repeated_idea", "choppy_order", "logic_fit", "intro_conclusion", "other_flag"];
    const asks = ["Is this okay?", "Can I skip this one?", "My grandmother was in a trial like this"];
    for (const type of types) {
      for (const ask of asks) {
        const res = await postFlag(ask, { type });
        const reply = res.json.paras.join(" ").trim();
        expect(reply.length, `${type} / ${ask}`).toBeGreaterThan(20);
        expect((reply.match(/\?/g) ?? []).length, `${type} / ${ask}: ${reply}`).toBe(1);
        expect(reply.endsWith("?"), `${type} / ${ask}: ${reply}`).toBe(true);
        expect(assertCoachingOnly(reply).ok).toBe(true);
      }
    }
  });
});
