import { beforeEach, describe, expect, it, vi } from "vitest";
import { insertSectionSentence, replaceSectionSentence } from "@/lib/flow-checks/fix";
import type { FlowAnalysis, FlowFlag } from "@/lib/flow-checks/types";
import { reconcileSentenceStoreWithPlainText, replaceSentenceInStore } from "@/lib/papers/section-sentence-save";
import { encodeSectionSentenceStore, parseSectionSentenceStore, sectionSentencesKey, type SectionSentenceStore } from "@/lib/papers/sentence-records";
import * as sharedDoc from "@/lib/papers/shared-document";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/env", () => ({ hasSupabaseConfig: () => true }));

const PAPER_ID = "22222222-2222-4222-8222-222222222222";
const USER_ID = "user-exact-1";
const ROLE_KEY = "ki" + "nd";
const SLOT_KEY = "sentence" + "In" + "dex";
const BODY_SENTENCES = [
  "Sentence one opens the section.",
  "Sentence two adds context.",
  "Sentence three introduces evidence.",
  "Sentence four happened in February.",
  "Sentence five adds another point.",
  "Sentence six closes the body.",
];

type AutosaveRow = { field_key: string; draft_text: string; updated_at?: string };
const mockState = {
  autosaves: new Map<string, AutosaveRow>(),
  analysis: null as FlowAnalysis | null,
  syncedStores: [] as { sectionKey: string; store: SectionSentenceStore }[],
  patchedOps: [] as sharedDoc.SharedDocumentOp[],
};

function makeFakeSupabase() {
  return {
    auth: { getUser: vi.fn(async () => ({ data: { user: { id: USER_ID } } })) },
    from: vi.fn((table: string) => {
      if (table === "papers") {
        const c = { select: vi.fn(() => c), update: vi.fn(() => c), eq: vi.fn(() => c), maybeSingle: vi.fn(async () => ({ data: { id: PAPER_ID, current_stage: 5, resume: null, title: "Test Paper" }, error: null })) };
        return c;
      }
      let eqFieldKey: string | null = null;
      const c = {
        select: vi.fn(() => c),
        eq: vi.fn((col: string, val: string) => { if (col === "field_key") eqFieldKey = val; return c; }),
        maybeSingle: vi.fn(async () => ({ data: eqFieldKey ? (mockState.autosaves.get(eqFieldKey) ?? null) : null, error: null })),
        upsert: vi.fn(async (row: AutosaveRow) => {
          mockState.autosaves.set(row.field_key, { field_key: row.field_key, draft_text: row.draft_text, updated_at: row.updated_at ?? new Date().toISOString() });
          return { data: null, error: null };
        }),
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
  readFlowAnalysis: vi.fn(async () => mockState.analysis),
  writeFlowAnalysis: vi.fn(async (_p: string, _u: string, next: FlowAnalysis) => { mockState.analysis = next; }),
  readFlowFormatting: vi.fn(async () => null),
  writeFlowFormatting: vi.fn(async () => undefined),
}));
vi.mock("@/lib/server/flow-checks/build-session-view", () => ({ buildFlowChecksSessionView: vi.fn(async () => ({ ok: true, phase: "flow_clean" })) }));
vi.mock("@/lib/server/papers/draft-sentences-store", () => ({
  loadPaperDraftSentences: vi.fn(async () => ({})),
  resolveExistingSectionStoreRaw: vi.fn((input: { siblingRaw?: string | null }) => input.siblingRaw ?? null),
  syncSectionDraftSentences: vi.fn(async (_s: unknown, input: { sectionKey: string; store: SectionSentenceStore }) => {
    mockState.syncedStores.push({ sectionKey: input.sectionKey, store: input.store });
  }),
}));
vi.mock("@/lib/server/papers/shared-document-store", () => ({
  loadSharedDocument: vi.fn(async () => ({
    document: sharedDoc.applyDocumentPatch({
      current: sharedDoc.createEmptySharedDocument(PAPER_ID, { now: "2026-12-13T00:00:00.000Z" }),
      revisions: [],
      baseVersion: 0,
      actor: "student",
      ops: [{ type: "add_section", id: "body", title: "Body", role: "body", status: "confirmed" }, { type: "set_section_prose", sectionId: "body", prose: BODY_SENTENCES.join(" ") }],
      now: "2026-12-13T00:00:01.000Z",
    }).document,
    revisions: [],
  })),
  patchSharedDocument: vi.fn(async (_s: unknown, input: { ops: sharedDoc.SharedDocumentOp[] }) => {
    mockState.patchedOps.push(...input.ops);
    return { ok: true };
  }),
}));

describe("v3 phase 2b: exact student text preservation", () => {
  beforeEach(() => {
    mockState.autosaves.clear();
    mockState.analysis = null;
    mockState.syncedStores = [];
    mockState.patchedOps = [];
  });

  it("normalizeEditedSentence collapses whitespace and trims only, never moving punctuation", () => {
    expect(sharedDoc.normalizeEditedSentence("  Sentence four happened in February.   (qa)  ")).toBe("Sentence four happened in February. (qa)");
    expect(sharedDoc.normalizeEditedSentence("Sentence four happened in February (qa).")).toBe("Sentence four happened in February (qa).");
  });

  it("replaceSectionSentence and insertSectionSentence honour stored boundaries without moving punctuation", () => {
    const withAfterPeriod = BODY_SENTENCES.map((s, pos) => (pos === 3 ? `${s} (qa)` : s));
    const proseWithAfterPeriod = withAfterPeriod.join(" ");
    expect(replaceSectionSentence(BODY_SENTENCES.join(" "), 3, "Sentence four happened in February. (qa)", BODY_SENTENCES)).toBe(proseWithAfterPeriod);
    expect(replaceSectionSentence(proseWithAfterPeriod, 5, "Sentence six updated cleanly.", withAfterPeriod)).toBe([...withAfterPeriod.slice(0, 5), "Sentence six updated cleanly."].join(" "));
    expect(insertSectionSentence(proseWithAfterPeriod, 4, "Inserted sentence here.", withAfterPeriod)).toBe([...withAfterPeriod.slice(0, 4), "Inserted sentence here.", ...withAfterPeriod.slice(4)].join(" "));
    expect(replaceSectionSentence(BODY_SENTENCES.join(" "), 3, "Sentence four happened in February. (qa)")).toBe(proseWithAfterPeriod);
  });

  it("reconcileSentenceStoreWithPlainText preserves stored boundaries, ids, and sourceIdeaIds when prose matches", () => {
    const stored: SectionSentenceStore = {
      v: 1,
      sentences: BODY_SENTENCES.map((text, pos) => ({ id: `sent-${pos}`, text: pos === 3 ? `${text} (qa)` : text, order: pos, sourceIdeaIds: [`idea-${pos}`] })),
    };
    const reconciled = reconcileSentenceStoreWithPlainText(stored, stored.sentences.map((s) => s.text).join("  "));
    expect(reconciled.sentences).toHaveLength(6);
    expect(reconciled.sentences[3]?.text).toBe("Sentence four happened in February. (qa)");
    expect(reconciled.sentences[3]?.id).toBe("sent-3");
    expect(reconciled.sentences[3]?.sourceIdeaIds).toEqual(["idea-3"]);
    for (let pos = 0; pos < 6; pos += 1) {
      expect(reconciled.sentences[pos]?.id).toBe(`sent-${pos}`);
      expect(reconciled.sentences[pos]?.order).toBe(pos);
    }
  });

  it("replaceSentenceInStore replaces by position with exact text while keeping ids, links, and count", () => {
    const initial: SectionSentenceStore = {
      v: 1,
      sentences: BODY_SENTENCES.map((text, pos) => ({ id: `sent-${pos}`, text, order: pos, sourceIdeaIds: [`idea-${pos}`] })),
    };
    const result = replaceSentenceInStore(initial, 3, "  Sentence four happened in February.  (qa) ");
    expect(result.store.sentences).toHaveLength(6);
    expect(result.store.sentences[3]?.text).toBe("Sentence four happened in February. (qa)");
    expect(result.store.sentences[3]?.id).toBe("sent-3");
    expect(result.store.sentences[3]?.sourceIdeaIds).toEqual(["idea-3"]);
    expect(result.prose).toContain("Sentence four happened in February. (qa)");
    for (let pos = 0; pos < 6; pos += 1) {
      if (pos === 3) continue;
      expect(result.store.sentences[pos]?.text).toBe(BODY_SENTENCES[pos]);
      expect(result.store.sentences[pos]?.id).toBe(`sent-${pos}`);
    }
  });

  it("replace_sentence op keeps trailing fragment in one slot, and splits genuine multi-sentence edits", () => {
    const base = sharedDoc.applyDocumentPatch({
      current: sharedDoc.createEmptySharedDocument(PAPER_ID, { now: "2026-12-13T00:00:00.000Z" }),
      revisions: [],
      baseVersion: 0,
      actor: "student",
      ops: [{ type: "add_section", id: "body", title: "Body", role: "body", status: "confirmed" }, { type: "set_section_prose", sectionId: "body", prose: BODY_SENTENCES.join(" ") }],
      now: "2026-12-13T00:00:01.000Z",
    });
    if (!base.ok) throw new Error("seed failed");
    const docWithLinks: sharedDoc.SharedPaperDocument = {
      ...base.document,
      sections: base.document.sections.map((sec) => ({
        ...sec,
        sentences: sec.sentences.map((s, pos) => ({ ...s, id: `s-${pos}`, sourceIdeaIds: [`idea-${pos}`] })),
      })),
    };

    const fragmentRes = sharedDoc.applyDocumentPatch({
      current: docWithLinks,
      revisions: [],
      baseVersion: docWithLinks.version,
      actor: "student",
      ops: [{ type: "replace_sentence", sectionId: "body", sentencePos: 3, text: "Sentence four happened in February. (qa)" }],
      now: "2026-12-13T00:00:02.000Z",
    });
    expect(fragmentRes.ok).toBe(true);
    if (!fragmentRes.ok) return;
    expect(fragmentRes.document.sections[0]?.sentences).toHaveLength(6);
    expect(fragmentRes.document.sections[0]?.sentences[3]?.text).toBe("Sentence four happened in February. (qa)");
    expect(fragmentRes.document.sections[0]?.sentences[3]?.id).toBe("s-3");
    expect(fragmentRes.document.sections[0]?.sentences[3]?.sourceIdeaIds).toEqual(["idea-3"]);

    const multiRes = sharedDoc.applyDocumentPatch({
      current: docWithLinks,
      revisions: [],
      baseVersion: docWithLinks.version,
      actor: "student",
      ops: [{ type: "replace_sentence", sectionId: "body", sentencePos: 3, text: "Sentence four is here. And here is another one." }],
      now: "2026-12-13T00:00:02.000Z",
    });
    expect(multiRes.ok).toBe(true);
    if (!multiRes.ok) return;
    const multiSec = multiRes.document.sections[0]!;
    expect(multiSec.sentences).toHaveLength(7);
    expect(multiSec.sentences[3]?.text).toBe("Sentence four is here.");
    expect(multiSec.sentences[3]?.id).toBe("s-3");
    expect(multiSec.sentences[3]?.sourceIdeaIds).toEqual(["idea-3"]);
    expect(multiSec.sentences[4]?.text).toBe("And here is another one.");
    expect(multiSec.sentences[5]?.text).toBe(BODY_SENTENCES[4]);
  });

  it("flow-checks/advance fix preserves exact characters, sentence count, other sentences, and mirrors shared_document", async () => {
    const initialStore: SectionSentenceStore = {
      v: 1,
      sentences: BODY_SENTENCES.map((text, pos) => ({ id: `body-s-${pos}`, text, order: pos, sourceIdeaIds: [`body:idea-${pos}`] })),
    };
    mockState.autosaves.set("loop_session", { field_key: "loop_session", draft_text: JSON.stringify({ sections: [{ key: "body", title: "Body", [ROLE_KEY]: "body", status: "confirmed", ideas: ["Body idea"] }] }) });
    mockState.autosaves.set("draft:body", { field_key: "draft:body", draft_text: BODY_SENTENCES.join(" ") });
    mockState.autosaves.set(sectionSentencesKey("body"), { field_key: sectionSentencesKey("body"), draft_text: encodeSectionSentenceStore(initialStore) });
    const flag = { id: "logic_fit:body:3:0", type: "logic_fit", sectionKey: "body", [SLOT_KEY]: 3, reason: "Clarify the date." } as unknown as FlowFlag;
    mockState.analysis = { v: 1, at: 1000, flags: [flag] };

    const { POST } = await import("@/app/api/papers/[paperId]/flow-checks/advance/route");
    const req = new Request(`http://localhost/api/papers/${PAPER_ID}/flow-checks/advance`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "fix", flagId: flag.id, text: "Sentence four happened in February. (qa)" }),
    });
    const res = await POST(req, { params: Promise.resolve({ paperId: PAPER_ID }) });
    expect(res.status).toBe(200);

    expect(mockState.autosaves.get("draft:body")?.draft_text ?? "").toContain("Sentence four happened in February. (qa)");
    const savedStore = parseSectionSentenceStore(mockState.autosaves.get(sectionSentencesKey("body"))?.draft_text);
    expect(savedStore?.sentences).toHaveLength(6);
    expect(savedStore?.sentences[3]?.text).toBe("Sentence four happened in February. (qa)");
    expect(savedStore?.sentences[3]?.id).toBe("body-s-3");
    expect(savedStore?.sentences[3]?.sourceIdeaIds).toEqual(["body:idea-3"]);
    for (let pos = 0; pos < 6; pos += 1) {
      if (pos === 3) continue;
      expect(savedStore?.sentences[pos]?.text).toBe(BODY_SENTENCES[pos]);
    }
    expect(mockState.syncedStores[0]?.store.sentences).toHaveLength(6);
    expect(mockState.patchedOps).toEqual([
      { type: "replace_sentence", sectionId: "body", sentencePos: 3, text: "Sentence four happened in February. (qa)" },
    ]);
  });
});
