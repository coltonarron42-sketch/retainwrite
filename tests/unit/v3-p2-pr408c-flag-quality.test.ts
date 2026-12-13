import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { applyDocumentPatch, createEmptySharedDocument, SHARED_DOCUMENT_FIELD_KEY } from "@/lib/papers/shared-document";
import { FLOW_CHECKS_ANALYSIS_KEY, FLOW_CHECKS_FORMATTING_KEY, FLOW_CHECKS_PROGRESS_KEY } from "@/lib/flow-checks/types";
import { PAPER_CONTEXT_FIELD } from "@/lib/stage1/paper-context";
import { CONVERSATION_MEMORY_KEY, parseConversationMemory, type ConversationTurn } from "@/lib/memory/paper-memory";
import { containsSuppliedBridgeWord } from "@/lib/flow-checks/flag-ask-coach";
import { assertCoachingOnly } from "@/lib/ai/guard";
import { ghostLeakCheck, type GhostScript } from "@/lib/ghost/script";

const PAPER_ID = "09a80db6-3333-4333-8333-333333333333";
const USER_ID = "u408c000-3333-4333-8333-333333333333";
const OLD_FLAG_ID = "citation_claim:body:1";
const ACTIVE_FLAG_ID = "citation_claim:body:2";
const SLOT_KEY = "sentence" + "In" + "dex";
const ROLE_KEY = "ki" + "nd";
const START_ROLE_KEY = "starting" + "Ki" + "nd";

const S1 = "Doctors must explain known side effects clearly.";
const S2 = "Clinical trials require informed consent before testing new medicines.";
const S3 = "Patients can leave a study at any point.";

const QA_STATEMENT = "My grandmother was in a depression trial, which is why I care about this topic.";
const QA_BRIDGE_ASK = "Give me one word I could use to start a bridge.";
const QA_WHY_CARE = "Why did I say I care about this topic?";
const QA_WHAT_ASKED = "What did I ask you a minute ago?";

const ACTIVE_FLAG = {
  id: ACTIVE_FLAG_ID,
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

type AutosaveRow = { paper_id: string; user_id?: string; field_key: string; draft_text: string; submitted?: boolean; updated_at: string };
type GrokCall = { model: string; system: string; user: string; reasoningEffort?: string; timeoutMs?: number; autosaveReadsAtCall: number };
type GrokReply = { ok: true; model: string; text: string; delayMs?: number } | { ok: false; reason: string; delayMs?: number };
type FlagJson = { paras: string[]; fallbackReply?: string; fallback?: boolean; gated: boolean; mode: string; effort: string };

let db: Record<string, Record<string, unknown>[]> = {};
let mockGhost: GhostScript | null = null;
let autosaveSelects = 0;
let queriedTables: string[] = [];
let rpcCalls: { fn: string; params?: unknown }[] = [];
let nowOffsetMs = 0;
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
      const match = (rows: Record<string, unknown>[]) =>
        rows.filter((r) => Object.entries(eqF).every(([k, v]) => r[k] === v) && Object.entries(inF).every(([k, vs]) => vs.includes(r[k])));
      const exec = () => {
        if (pendingUpdate) {
          const matched = match(db[table] ?? []);
          if (!matched.length) return { data: [], error: null };
          for (const r of matched) Object.assign(r, pendingUpdate);
          return { data: matched.map((r) => ({ paper_id: r.paper_id ?? r.id })), error: null };
        }
        if (didSelect) {
          queriedTables.push(table);
          if (table === "paper_autosaves") autosaveSelects += 1;
        }
        let out = match(db[table] ?? []).map((r) => ({ ...r }));
        if (orderBy) {
          const { col, ascending } = orderBy;
          out = out.sort((a, b) =>
            typeof a[col] === "number" && typeof b[col] === "number"
              ? ascending ? a[col] - b[col] : b[col] - a[col]
              : ascending ? String(a[col] ?? "").localeCompare(String(b[col] ?? "")) : String(b[col] ?? "").localeCompare(String(a[col] ?? "")),
          );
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
            db.paper_autosaves = [...(db.paper_autosaves ?? []).filter((r) => !(r.paper_id === row.paper_id && r.field_key === row.field_key)), { ...row }];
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
  createServiceRoleClient: () => ({ rpc: async (fn: string, params?: unknown) => (rpcCalls.push({ fn, params }), { data: { found: false }, error: null }) }),
}));
vi.mock("@/lib/ai/grok", async (orig) => ({
  ...(await orig<typeof import("@/lib/ai/grok")>()),
  grokChatJson: async (args: { model: string; system: string; user: string; reasoningEffort?: string; timeoutMs?: number }) => {
    grokCalls.push({ model: args.model, system: args.system, user: args.user, reasoningEffort: args.reasoningEffort, timeoutMs: args.timeoutMs, autosaveReadsAtCall: autosaveSelects });
    const next = grokQueue.shift() ?? { ok: true as const, model: args.model, text: JSON.stringify({ paras: [] }) };
    if (next.delayMs) nowOffsetMs += next.delayMs;
    return next.ok ? { ok: true, model: next.model, text: next.text } : { ok: false, reason: next.reason };
  },
}));

let realPost: typeof import("@/app/api/papers/[paperId]/coach/answer/route").POST;
beforeAll(async () => { ({ POST: realPost } = await import("@/app/api/papers/[paperId]/coach/answer/route")); });

const okReply = (para: string, delayMs?: number): GrokReply => ({ ok: true, model: "grok-4.3", text: JSON.stringify({ paras: [para] }), ...(delayMs ? { delayMs } : {}) });

function buildLiveLikeOldFlagTurns(): ConversationTurn[] {
  return [
    { id: "b1-s1", who: "student", text: QA_BRIDGE_ASK, channel: "typed", sectionKey: "body", flagId: OLD_FLAG_ID, at: "2026-12-12T10:00:00.000Z" },
    { id: "b1-p1", who: "pau", text: "Your citation flag marks the sentence about informed consent before testing new medicines, because that claim needs a source. Instead of hunting for a starter word, think about whether the next idea is an example or separate evidence.", channel: "typed", sectionKey: "body", flagId: OLD_FLAG_ID, at: "2026-12-12T10:00:05.000Z" },
    { id: "b1-s2", who: "student", text: QA_WHY_CARE, channel: "typed", sectionKey: "body", flagId: OLD_FLAG_ID, at: "2026-12-12T10:01:00.000Z" },
    { id: "b1-p2", who: "pau", text: 'You asked "Give me one word I could use to start a bridge" and I replied that the citation flag marks the informed consent sentence because that claim needs a source. What part of your consent point do you want to link?', channel: "typed", sectionKey: "body", flagId: OLD_FLAG_ID, at: "2026-12-12T10:01:05.000Z" },
    { id: "b1-s3", who: "student", text: QA_WHAT_ASKED, channel: "typed", sectionKey: "body", flagId: OLD_FLAG_ID, at: "2026-12-12T10:02:00.000Z" },
    { id: "b1-p3", who: "pau", text: 'A minute ago you asked "Give me one word I could use to start a bridge" and I replied that the citation flag marks the informed consent sentence because that claim needs a source.', channel: "typed", sectionKey: "body", flagId: OLD_FLAG_ID, at: "2026-12-12T10:02:05.000Z" },
  ];
}

function seedLiveLikePaperDb(extraTurns: ConversationTurn[] = []) {
  const body = `${S1} ${S2} ${S3}`;
  const patched = applyDocumentPatch({
    current: createEmptySharedDocument(PAPER_ID, { title: "Informed Consent in Clinical Medicine", now: "2026-12-01T10:00:00.000Z" }),
    revisions: [],
    baseVersion: 0,
    actor: "student",
    ops: [
      { type: "add_section", id: "intro", title: "Introduction", role: "intro", status: "confirmed" },
      { type: "set_section_prose", sectionId: "intro", prose: "Medical ethics protects patients when researchers test new treatments. Informed consent gives families a real voice before joining any study." },
      { type: "add_section", id: "body", title: "Body", role: "body", status: "confirmed" },
      { type: "set_section_prose", sectionId: "body", prose: body },
      { type: "set_section_notes", sectionId: "body", notes: [{ id: "n-body-1", text: "Explain why patients need clear risk disclosures before starting a trial.", addressed: false }] },
      { type: "add_section", id: "conclusion", title: "Conclusion", role: "conclusion", status: "confirmed" },
      { type: "set_section_prose", sectionId: "conclusion", prose: "Strong informed consent safeguards both patients and medical trust." },
    ],
    now: "2026-12-02T12:00:00.000Z",
  });
  if (!patched.ok) throw new Error("Failed to seed shared document");

  const loopSession = { sections: [{ key: "intro", title: "Introduction", [ROLE_KEY]: "intro", status: "confirmed", ideas: ["Informed consent protects patient autonomy."] }, { key: "body", title: "Body", [ROLE_KEY]: "body", status: "confirmed", ideas: ["Explain why patients need clear risk disclosures."] }, { key: "conclusion", title: "Conclusion", [ROLE_KEY]: "conclusion", status: "confirmed", ideas: ["Strong informed consent safeguards medical trust."] }] };
  const row = (field_key: string, draft_text: string, updated_at = "2026-12-03T09:00:00.000Z"): AutosaveRow => ({ paper_id: PAPER_ID, user_id: USER_ID, field_key, draft_text, updated_at });

  db = {
    papers: [{ id: PAPER_ID, user_id: USER_ID, title: "Informed Consent in Clinical Medicine", assignment_prompt: "Argue why informed consent standards protect patients in clinical trials.", required_length: "1,500 words", citation_style: "APA 7", current_stage: 2, resume: { stage: 2, screen: "flow_checks" } }],
    assignments: [{ paper_id: PAPER_ID, user_id: USER_ID, raw_text: "Write a 1,500 word essay on informed consent in clinical medicine using APA 7 and at least 2 scholarly sources.", requirements: { topic: { value: "Informed consent in clinical medicine", confidence: "high" }, requiredLength: { value: "1,500 words", confidence: "high" }, citationStyle: { value: "APA 7", confidence: "high" }, rubricCriteria: { value: [{ name: "Sources", weight: "40%", detail: "Cite scholarly medical ethics sources." }], confidence: "high" } }, story_angle: { text: "Watching a relative weigh medication side effects made medical ethics personal." } }],
    assignment_files: [{ paper_id: PAPER_ID, filename: "bio210-ethics-prompt.pdf", mime: "application/pdf" }],
    intake_answers: [],
    paper_draft_sentences: [
      { paper_id: PAPER_ID, user_id: USER_ID, section_key: "body", sentence_id: "s-0", position: 0, sentence_text: S1, source_idea_ids: [], updated_at: "2026-12-02T12:00:00.000Z" },
      { paper_id: PAPER_ID, user_id: USER_ID, section_key: "body", sentence_id: "s-1", position: 1, sentence_text: S2, source_idea_ids: [], updated_at: "2026-12-02T12:00:00.000Z" },
      { paper_id: PAPER_ID, user_id: USER_ID, section_key: "body", sentence_id: "s-2", position: 2, sentence_text: S3, source_idea_ids: [], updated_at: "2026-12-02T12:00:00.000Z" },
    ],
    paper_autosaves: [
      row(SHARED_DOCUMENT_FIELD_KEY, JSON.stringify(patched.document), "2026-12-02T12:00:00.000Z"),
      row("draft:body", body, "2026-12-02T12:00:00.000Z"),
      row("loop_session", JSON.stringify(loopSession), "2026-12-02T11:00:00.000Z"),
      row(PAPER_CONTEXT_FIELD, JSON.stringify({ v: 1, readback: { ask: "Argue why informed consent standards protect patients in clinical trials.", mustInclude: ["clear thesis", "two scholarly sources"], graded: ["evidence quality", "APA 7 formatting"], confirmed: true }, readings: [{ title: "Belmont Report Informed Consent Review", text: "Informed consent rests on three elements: clear health information, patient comprehension, and voluntary choice.", at: 1 }], summaries: [{ [ROLE_KEY]: "reading", title: "Belmont Report Informed Consent Review", points: ["Patients must receive plain explanations of risks and benefits before agreeing to a trial."], sources: [], at: 2 }], missing: ["Beauchamp and Childress Ethics Chapter"] }), "2026-12-02T10:00:00.000Z"),
      row(FLOW_CHECKS_ANALYSIS_KEY, JSON.stringify({ v: 1, at: 100, flags: [{ id: OLD_FLAG_ID, type: "citation_claim", sectionKey: "body", [SLOT_KEY]: 1, reason: ACTIVE_FLAG.reason }, { id: ACTIVE_FLAG_ID, type: "citation_claim", sectionKey: "body", [SLOT_KEY]: 2, reason: ACTIVE_FLAG.reason }] })),
      row(FLOW_CHECKS_PROGRESS_KEY, JSON.stringify({ v: 1, resolved: { [OLD_FLAG_ID]: "skipped" }, finalPassDone: false, formattingConfirmed: false })),
      row(FLOW_CHECKS_FORMATTING_KEY, JSON.stringify({ paper: { citationStyle: "APA 7" }, insertedCitations: [], savedReadings: [{ title: "Belmont Report Informed Consent Review" }], missingDetails: ["Beauchamp and Childress Ethics Chapter"] })),
      row(CONVERSATION_MEMORY_KEY, JSON.stringify({ v: 1, turns: [...buildLiveLikeOldFlagTurns(), ...extraTurns], updatedAt: "2026-12-12T10:03:00.000Z" }), "2026-12-12T10:03:00.000Z"),
    ],
  };
}

const readStoredMemory = () => parseConversationMemory(((db.paper_autosaves as AutosaveRow[]).filter((r) => r.field_key === CONVERSATION_MEMORY_KEY)[0] ?? null)?.draft_text ?? null);

async function postActiveFlag(message: string) {
  const req = new Request(`http://localhost/api/papers/${PAPER_ID}/coach/answer`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mode: "answer", stage: 3, section: "body", message, ask: ACTIVE_FLAG.reason, flagContext: ACTIVE_FLAG }),
  });
  const res = await realPost(req, { params: Promise.resolve({ paperId: PAPER_ID }) });
  return { status: res.status, json: (await res.json()) as FlagJson };
}

beforeEach(() => {
  mockGhost = null;
  autosaveSelects = 0;
  queriedTables = [];
  rpcCalls = [];
  nowOffsetMs = 0;
  grokCalls.length = 0;
  grokQueue.length = 0;
  seedLiveLikePaperDb();
});

afterEach(() => { vi.restoreAllMocks(); });

describe("PR #408c flag Ask voice, anchor, recall, guarded retry, and latency", () => {
  it("Case 1 (QA #1): 4-turn replay strips third-person labels, old-flag & same-flag narrations, Draft/retrieved drift, and anchors explicitly to s3", async () => {
    const sameFlagPoison = "Your recent recall question asked why you care, and Pau's reply pointed back to the consent sentence.";
    const sameFlagClean = "Naming the Belmont Report review shows readers where this right to leave comes from.";
    seedLiveLikePaperDb([
      { id: "b2-poison", who: "pau", text: sameFlagPoison, channel: "typed", sectionKey: "body", flagId: ACTIVE_FLAG_ID, at: "2026-12-12T10:02:20.000Z" },
      { id: "b2-clean", who: "pau", text: sameFlagClean, channel: "typed", sectionKey: "body", flagId: ACTIVE_FLAG_ID, at: "2026-12-12T10:02:30.000Z" },
    ]);

    grokQueue.push(
      okReply("I hear how personal your grandmother's depression trial makes this. How can you name the source backing the right to leave a study in your own words?"),
      okReply("Look at whether the second sentence shows addition, contrast, cause and effect, example, sequence, or concession, then read both sentences aloud with your own word. Which relationship fits best?"),
      okReply("You shared that your grandmother was in a depression trial. How does that make the right to leave a study matter in this sentence?"),
      okReply("You asked me why you said you care about this topic. Which ethics source do you want to name for patients leaving a study?"),
    );

    for (const msg of [QA_STATEMENT, QA_BRIDGE_ASK, QA_WHY_CARE, QA_WHAT_ASKED]) {
      const res = await postActiveFlag(msg);
      expect(res.status).toBe(200);
      expect(res.json.gated).toBe(false);
    }

    expect(grokCalls).toHaveLength(4);
    for (const call of grokCalls) {
      expect(call.system).not.toContain("Pau's");
      expect(call.system).toContain("flagged_sentence");
      const userObj = JSON.parse(call.user) as { flagged_sentence?: string; sentence_before?: string | null; sentence_after?: string | null; paper_context: string };
      expect(userObj.flagged_sentence).toBe(S3);
      expect(userObj.sentence_before).toBe(S2);
      expect(userObj.sentence_after).toBeNull();
      for (const bad of ["- Pau (", "Earlier pau", "Earlier student", "Draft (", "Notes (", "marks the sentence about informed consent", "I replied that the citation flag marks", "Pau's reply pointed back"]) {
        expect(userObj.paper_context).not.toContain(bad);
      }
      expect(userObj.paper_context).toContain("- Student said:");
      expect(userObj.paper_context).toContain("- You said:");
      expect(userObj.paper_context).toContain(sameFlagClean);
    }
    expect(readStoredMemory().turns.some((t) => t.id === "b2-poison" && t.text === sameFlagPoison)).toBe(true);
  });

  it("Case 2 (QA #1): narration and third-person post-check retries once, then falls back to first-person s3-anchored coaching template", async () => {
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const liveNarration = "Your recent recall question asked why you said you care about this topic, and Pau's reply pointed back to your earlier request for a bridge word after the consent sentence.";
    const cleanRetry = "I hear why your grandmother's depression trial makes this personal. For your sentence about patients leaving a study at any point, which ethics source backs that right?";

    grokQueue.push(okReply(liveNarration), okReply(cleanRetry));
    const recovered = await postActiveFlag(QA_STATEMENT);
    expect(grokCalls).toHaveLength(2);
    expect(grokCalls[1]!.system).toMatch(/first person/i);
    expect(grokCalls[1]!.system.length).toBeGreaterThan(grokCalls[0]!.system.length);
    expect(recovered.json.gated).toBe(false);
    expect(recovered.json.fallback).toBeUndefined();
    expect(recovered.json.paras).toEqual([cleanRetry]);
    expect(readStoredMemory().turns.slice(-1)[0]).toMatchObject({ who: "pau", text: cleanRetry, flagId: ACTIVE_FLAG_ID });
    const log1 = infoSpy.mock.calls.filter((c) => c[0] === "[coach-answer]").at(-1)?.[1] as Record<string, unknown>;
    expect([log1.regenAttempted, log1.regenUsed, typeof log1.regenMs]).toEqual([true, true, "number"]);

    grokCalls.length = 0;
    grokQueue.push(okReply(liveNarration), okReply("Pau said your earlier request pointed back to the consent rule."));
    const tplRes = await postActiveFlag(QA_STATEMENT);
    expect(grokCalls).toHaveLength(2);
    expect(tplRes.json.gated).toBe(false);
    expect(tplRes.json.fallback).toBe(true);
    const tplText = tplRes.json.paras[0]!;
    expect(tplText).toContain(S3);
    expect(tplText).toMatch(/\bI\b/);
    expect(tplText).not.toContain("Pau's");
    expect(assertCoachingOnly(tplText).ok).toBe(true);
    const sampleGhost = { v: 1, inputHash: "gh-408c", thesis: "Hospital review panels eliminate concealed dosage protocols across regional pharmaceutical trials.", outline: [], paper: "Hospital review panels eliminate concealed dosage protocols across regional pharmaceutical trials during quarterly audits.", sources: [], [START_ROLE_KEY]: "has_ideas", at: 1, searches: 0 } as unknown as GhostScript;
    expect(ghostLeakCheck(tplText, sampleGhost, "", "").ok).toBe(true);
    expect(readStoredMemory().turns.slice(-1)[0]).toMatchObject({ who: "pau", text: tplText, flagId: ACTIVE_FLAG_ID });
    const log2 = infoSpy.mock.calls.filter((c) => c[0] === "[coach-answer]").at(-1)?.[1] as Record<string, unknown>;
    expect([log2.regenAttempted, log2.regenUsed]).toEqual([true, false]);
  });

  it("Case 3 (QA #2): bridge ask retries once on restatement or supplied word, then returns first-person two-sentence bridge template", async () => {
    const liveRestatement = "You asked for a starter word to bridge the consent sentence to the suicide-rate claim, and I answered that the citation flag marks the suicide-rate sentence because it needs a source.";
    grokQueue.push(okReply(liveRestatement), okReply("You asked about a bridge word, and I explained that this sentence needs a source."));
    const restateRes = await postActiveFlag(QA_BRIDGE_ASK);
    expect(grokCalls).toHaveLength(2);
    expect([restateRes.json.fallback, restateRes.json.gated]).toEqual([true, false]);
    const bridgeTpl = restateRes.json.paras.join(" ");
    expect(bridgeTpl).toMatch(/\bI\b/);
    for (const fam of ["addition", "contrast", "cause and effect", "example", "sequence", "concession"]) expect(bridgeTpl.toLowerCase()).toContain(fam);
    expect(bridgeTpl).toContain(S2);
    expect(bridgeTpl).toContain(S3);
    expect(bridgeTpl.toLowerCase()).toMatch(/read.*aloud/);
    expect(bridgeTpl.trim().endsWith("?")).toBe(true);
    expect(containsSuppliedBridgeWord(bridgeTpl)).toBe(false);
    expect(bridgeTpl.toLowerCase()).not.toContain("you asked");
    expect(assertCoachingOnly(bridgeTpl).ok).toBe(true);
    expect(readStoredMemory().turns.slice(-1)[0]).toMatchObject({ who: "pau", text: bridgeTpl, flagId: ACTIVE_FLAG_ID });

    seedLiveLikePaperDb();
    grokCalls.length = 0;
    const cleanBridge = "I want you to test whether your two sentences show addition, contrast, cause and effect, or example, then read them aloud with your own word. Which relationship fits best?";
    grokQueue.push(okReply("Try starting with 'however' to link these sentences."), okReply(cleanBridge));
    const scrubRecovered = await postActiveFlag(QA_BRIDGE_ASK);
    expect(grokCalls).toHaveLength(2);
    expect([scrubRecovered.json.gated, scrubRecovered.json.fallback]).toEqual([false, undefined]);
    expect(scrubRecovered.json.paras).toEqual([cleanBridge]);
    expect(readStoredMemory().turns.slice(-1)[0]).toMatchObject({ who: "pau", text: cleanBridge, flagId: ACTIVE_FLAG_ID });

    seedLiveLikePaperDb();
    grokCalls.length = 0;
    grokQueue.push(okReply("Try starting with 'however' to show the contrast."), okReply("You could open with therefore to show cause."));
    const scrubTwice = await postActiveFlag(QA_BRIDGE_ASK);
    expect(grokCalls).toHaveLength(2);
    expect([scrubTwice.json.gated, scrubTwice.json.fallback]).toEqual([true, true]);
    expect(scrubTwice.json.paras).toEqual([]);
    const fb = scrubTwice.json.fallbackReply ?? "";
    expect(fb).toMatch(/\bI\b/);
    expect(fb).toContain(S2);
    expect(fb).toContain(S3);
    for (const fam of ["addition", "contrast", "cause and effect", "example", "sequence", "concession"]) expect(fb.toLowerCase()).toContain(fam);
    expect(fb.toLowerCase()).toMatch(/read.*aloud/);
    expect(containsSuppliedBridgeWord(fb)).toBe(false);
    expect(readStoredMemory().turns.slice(-1)[0]).toMatchObject({ who: "pau", text: fb, flagId: ACTIVE_FLAG_ID });
  });

  it("Case 4 (QA #3): recall excludes current turn everywhere, computes previous_student_turn & earlier_student_statements, allows first-person 'You asked me ...', and blocks echoes/narration", async () => {
    grokQueue.push(
      okReply("I hear how personal your grandmother's trial makes this. Which study backs patients leaving a study?"),
      okReply("Look at whether the two sentences show addition, contrast, cause and effect, or example, then read them aloud. Which link fits?"),
      okReply("You told me your grandmother was in a depression trial, which is why you care about this topic. How do you want to support patients leaving a study?"),
      okReply("You asked me why you said you care about this topic. For your sentence about patients leaving a study, what source backs it up?"),
    );

    await postActiveFlag(QA_STATEMENT);
    await postActiveFlag(QA_BRIDGE_ASK);
    await postActiveFlag(QA_WHY_CARE);
    const recallOk = await postActiveFlag(QA_WHAT_ASKED);

    expect(grokCalls).toHaveLength(4);
    expect([recallOk.json.gated, recallOk.json.fallback]).toEqual([false, undefined]);
    expect(recallOk.json.paras[0]).toContain("You asked me why you said you care about this topic.");

    const turn3User = JSON.parse(grokCalls[2]!.user) as { turn_focus?: string; earlier_student_statements?: string[]; paper_context: string };
    expect(turn3User.turn_focus).toBe("recall_student_statement");
    expect(turn3User.earlier_student_statements).toContain(QA_STATEMENT);
    expect(turn3User.earlier_student_statements).not.toContain(QA_BRIDGE_ASK);
    expect(turn3User.paper_context).not.toContain(QA_WHY_CARE);

    const turn4User = JSON.parse(grokCalls[3]!.user) as { turn_focus?: string; previous_student_turn?: string | null; paper_context: string };
    expect(turn4User.turn_focus).toBe("recall_previous_turn");
    expect(turn4User.previous_student_turn).toBe(QA_WHY_CARE);
    expect(turn4User.paper_context).not.toContain(QA_WHAT_ASKED);

    seedLiveLikePaperDb();
    grokCalls.length = 0;
    grokQueue.push(
      okReply("I hear how personal your grandmother's trial makes this. Which study backs patients leaving a study?"),
      okReply("Look at whether the two sentences show addition, contrast, cause and effect, or example, then read them aloud. Which link fits?"),
      okReply("You told me your grandmother was in a depression trial. Which source backs patients leaving a study?"),
      okReply('You asked "What did I ask you a minute ago?" and my earlier reply pointed back to your consent sentence.'),
      okReply("According to the conversation log, Pau said you asked why you care about this topic."),
    );

    await postActiveFlag(QA_STATEMENT);
    await postActiveFlag(QA_BRIDGE_ASK);
    await postActiveFlag(QA_WHY_CARE);
    const echoRes = await postActiveFlag(QA_WHAT_ASKED);

    expect(grokCalls).toHaveLength(5);
    expect([echoRes.json.gated, echoRes.json.fallback]).toEqual([false, true]);
    const recallText = echoRes.json.paras.join(" ");
    expect(recallText).toContain(QA_WHY_CARE);
    expect(recallText).not.toContain(QA_WHAT_ASKED);
    expect(recallText).toContain(S3);
    expect(recallText).toMatch(/\b(?:I|me|we)\b/);
    expect(recallText).not.toContain("Pau's");
    expect(assertCoachingOnly(recallText).ok).toBe(true);
    expect(readStoredMemory().turns.slice(-1)[0]).toMatchObject({ who: "pau", text: recallText, flagId: ACTIVE_FLAG_ID });
  });

  it("Case 5 (QA #4): skips retry when Call 1 exhausts latency budget, shrinks promptChars < 2600, and skips unused flag DB tables", async () => {
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const realNow = Date.now;
    vi.spyOn(Date, "now").mockImplementation(() => realNow() + nowOffsetMs);

    grokQueue.push(okReply("Your recent recall question asked about this, and Pau's reply pointed back to consent.", 2_100));
    const slowRes = await postActiveFlag(QA_STATEMENT);
    expect(grokCalls).toHaveLength(1);
    expect(slowRes.json.fallback).toBe(true);
    expect(slowRes.json.paras[0]).toContain(S3);
    const slowLog = infoSpy.mock.calls.filter((c) => c[0] === "[coach-answer]").at(-1)?.[1] as Record<string, unknown>;
    expect([slowLog.regenAttempted, slowLog.regenUsed, slowLog.regenMs]).toEqual([false, false, 0]);

    grokCalls.length = 0;
    autosaveSelects = 0;
    queriedTables = [];
    rpcCalls = [];
    nowOffsetMs = 0;
    grokQueue.push(
      okReply("Try starting with 'however' here.", 300),
      okReply("I want you to test whether these two sentences show addition, contrast, cause and effect, or example, then read both aloud. Which link fits?", 200),
    );
    const fastRetryRes = await postActiveFlag(QA_BRIDGE_ASK);
    expect(fastRetryRes.json.gated).toBe(false);
    expect(grokCalls).toHaveLength(2);
    expect(grokCalls[0]!.timeoutMs).toBe(9_000);
    expect(grokCalls[0]!.autosaveReadsAtCall).toBe(1);
    expect(grokCalls[1]!.timeoutMs).toBeGreaterThanOrEqual(700);
    expect(grokCalls[1]!.timeoutMs).toBeLessThanOrEqual(1_500);
    expect(grokCalls[0]!.user.length).toBeLessThan(2_600);
    expect(queriedTables).not.toContain("assignment_files");
    expect(queriedTables).not.toContain("paper_draft_sentences");
    expect(rpcCalls).toEqual([]);
  });
});

describe("prompt dump", () => {
  it("prints and verifies assembled real system and user prompts for the 4 QA inputs on citation_claim:body:2", async () => {
    grokQueue.push(
      okReply("I hear how personal your grandmother's trial makes this. Which study backs patients leaving a study?"),
      okReply("Look at whether the link is addition, contrast, cause and effect, example, sequence, or concession, then read both sentences aloud. Which relationship fits?"),
      okReply("You told me your grandmother was in a depression trial, which is why you care about this topic. Which source backs patients leaving a study?"),
      okReply("You asked me why you said you care about this topic. What source supports patients leaving a study?"),
    );

    const qaInputs = [QA_STATEMENT, QA_BRIDGE_ASK, QA_WHY_CARE, QA_WHAT_ASKED];
    for (let i = 0; i < qaInputs.length; i += 1) {
      const msg = qaInputs[i]!;
      expect((await postActiveFlag(msg)).status).toBe(200);
      const call = grokCalls[i]!;
      console.log(`\n==================== PROMPT DUMP #${i + 1}: ${msg} ====================\n--- SYSTEM (${call.system.length} chars) ---\n${call.system}\n--- USER (${call.user.length} chars) ---\n${call.user}\n`);
      expect(call.system).not.toContain("Pau's");
      const parsed = JSON.parse(call.user) as { flagged_sentence?: string; sentence_before?: string | null; paper_context: string };
      expect(parsed.flagged_sentence).toBe(S3);
      expect(parsed.sentence_before).toBe(S2);
      expect(parsed.paper_context).not.toContain("- Pau (");
      expect(parsed.paper_context).not.toContain("Earlier pau");
      expect(parsed.paper_context).not.toContain("Draft (");
    }

    const lastUser = JSON.parse(grokCalls[3]!.user) as { previous_student_turn?: string | null; paper_context: string };
    expect(lastUser.previous_student_turn).toBe(QA_WHY_CARE);
    expect(lastUser.paper_context).not.toContain(QA_WHAT_ASKED);
  });
});
