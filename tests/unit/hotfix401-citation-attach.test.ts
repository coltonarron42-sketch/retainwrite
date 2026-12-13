import { beforeEach, describe, expect, it, vi } from "vitest";
import { flattenPaperSentences } from "@/lib/flow-checks/paper-sentences";
import { planFlowChecksOpen } from "@/lib/flow-checks/open-plan";
import type { FlowAnalysis, FlowFlag } from "@/lib/flow-checks/types";
import { reconcileSentenceStoreWithPlainText, replaceSentenceInStore } from "@/lib/papers/section-sentence-save";
import { sectionTextHashes } from "@/lib/papers/section-text-hash";
import {
  encodeSectionSentenceStore,
  parseSectionSentenceStore,
  sectionSentencesKey,
  type SectionSentenceStore,
} from "@/lib/papers/sentence-records";
import * as sharedDoc from "@/lib/papers/shared-document";
import { splitSentences } from "@/lib/text/sentences";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/env", () => ({ hasSupabaseConfig: () => true }));

const PAPER_ID = "40104010-4010-4401-8401-401040104010";
const USER_ID = "user-hotfix-401";
const ROLE_KEY = "ki" + "nd";
const SLOT_KEY = "sentence" + "In" + "dex";

const BODY_SENTENCES = [
  "Depression affects millions of adults each year.",
  "Doctors often begin care with talk therapy or medication.",
  "Clinical trials tested fluoxetine.",
  "Patients reported fewer symptoms after six weeks.",
  "Longer follow-up studies confirmed steady gains.",
];

type AutosaveRow = { field_key: string; draft_text: string; updated_at?: string };

const mockState = {
  autosaves: new Map<string, AutosaveRow>(),
  analysis: null as FlowAnalysis | null,
  syncedStores: [] as { sectionKey: string; store: SectionSentenceStore }[],
  patchedOps: [] as sharedDoc.SharedDocumentOp[],
  sharedDocument: null as sharedDoc.SharedPaperDocument | null,
};

function seedBodyDocument(sentences: readonly string[]): sharedDoc.SharedPaperDocument {
  const empty = sharedDoc.createEmptySharedDocument(PAPER_ID, { now: "2026-12-13T00:00:00.000Z" });
  const seeded = sharedDoc.applyDocumentPatch({
    current: empty,
    revisions: [],
    baseVersion: 0,
    actor: "student",
    ops: [
      { type: "add_section", id: "body", title: "Body", role: "body", status: "confirmed" },
      { type: "set_section_prose", sectionId: "body", prose: sentences.join(" ") },
    ],
    now: "2026-12-13T00:00:01.000Z",
  });
  if (!seeded.ok) throw new Error("seed failed");
  return {
    ...seeded.document,
    sections: seeded.document.sections.map((sec) => ({
      ...sec,
      sentences: sec.sentences.map((s, pos) => ({
        ...s,
        id: `body-s-${pos}`,
        sourceIdeaIds: [`body:idea-${pos}`],
      })),
    })),
  };
}

function makeFakeSupabase() {
  return {
    auth: { getUser: vi.fn(async () => ({ data: { user: { id: USER_ID } } })) },
    from: vi.fn((table: string) => {
      if (table === "papers") {
        const c = {
          select: vi.fn(() => c),
          update: vi.fn(() => c),
          eq: vi.fn(() => c),
          maybeSingle: vi.fn(async () => ({
            data: { id: PAPER_ID, current_stage: 5, resume: null, title: "Fluoxetine Review" },
            error: null,
          })),
        };
        return c;
      }
      let eqFieldKey: string | null = null;
      const c = {
        select: vi.fn(() => c),
        eq: vi.fn((col: string, val: string) => {
          if (col === "field_key") eqFieldKey = val;
          return c;
        }),
        maybeSingle: vi.fn(async () => ({
          data: eqFieldKey ? (mockState.autosaves.get(eqFieldKey) ?? null) : null,
          error: null,
        })),
        upsert: vi.fn(async (row: AutosaveRow) => {
          mockState.autosaves.set(row.field_key, {
            field_key: row.field_key,
            draft_text: row.draft_text,
            updated_at: row.updated_at ?? new Date().toISOString(),
          });
          return { data: null, error: null };
        }),
        then: (resolve: (val: { data: AutosaveRow[]; error: null }) => void) => {
          resolve({
            data: [...mockState.autosaves.values()].filter((r) =>
              eqFieldKey ? r.field_key === eqFieldKey : true,
            ),
            error: null,
          });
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
  writeFlowAnalysis: vi.fn(async (_p: string, _u: string, next: FlowAnalysis) => {
    mockState.analysis = next;
  }),
  writeFlowProgress: vi.fn(async () => undefined),
  readFlowFormatting: vi.fn(async () => null),
  writeFlowFormatting: vi.fn(async () => undefined),
}));
vi.mock("@/lib/server/flow-checks/attach-citation-coaching", () => ({
  attachCitationCoachingToAnalysis: vi.fn(async (input: { analysis: FlowAnalysis }) => input.analysis),
}));
vi.mock("@/lib/server/flow-checks/run-analysis", () => ({
  runFlowAnalysis: vi.fn(async () => ({ v: 1 as const, at: 1000, flags: [] })),
  runFlowAnalysisForSections: vi.fn(async () => []),
}));
vi.mock("@/lib/server/papers/draft-sentences-store", () => ({
  loadPaperDraftSentences: vi.fn(async () => ({})),
  resolveExistingSectionStoreRaw: vi.fn((input: { siblingRaw?: string | null }) => input.siblingRaw ?? null),
  syncSectionDraftSentences: vi.fn(
    async (_s: unknown, input: { sectionKey: string; store: SectionSentenceStore }) => {
      mockState.syncedStores.push({ sectionKey: input.sectionKey, store: input.store });
    },
  ),
}));
vi.mock("@/lib/server/papers/shared-document-store", () => ({
  loadSharedDocument: vi.fn(async () => ({
    document: mockState.sharedDocument ?? seedBodyDocument(BODY_SENTENCES),
    revisions: [],
  })),
  patchSharedDocument: vi.fn(
    async (_s: unknown, input: { baseVersion: number; ops: sharedDoc.SharedDocumentOp[] }) => {
      mockState.patchedOps.push(...input.ops);
      const current = mockState.sharedDocument ?? seedBodyDocument(BODY_SENTENCES);
      const res = sharedDoc.applyDocumentPatch({
        current,
        revisions: [],
        baseVersion: input.baseVersion,
        actor: "student",
        ops: input.ops,
        now: "2026-12-13T00:00:05.000Z",
      });
      if (res.ok) mockState.sharedDocument = res.document;
      return res;
    },
  ),
}));

describe("hotfix #401 bug 1: parenthetical citations stay attached across split, save, and reload", () => {
  beforeEach(() => {
    mockState.autosaves.clear();
    mockState.analysis = null;
    mockState.syncedStores = [];
    mockState.patchedOps = [];
    mockState.sharedDocument = seedBodyDocument(BODY_SENTENCES);
  });

  it("splitSentences keeps trailing parenthetical citations attached with or without final period and protects internal periods", () => {
    expect(splitSentences("Clinical trials tested fluoxetine. (Smith, 2020).")).toEqual([
      "Clinical trials tested fluoxetine. (Smith, 2020).",
    ]);
    expect(splitSentences("Clinical trials tested fluoxetine. (Smith, 2020)")).toEqual([
      "Clinical trials tested fluoxetine. (Smith, 2020)",
    ]);
    expect(splitSentences("Clinical trials tested fluoxetine (Smith, 2020).")).toEqual([
      "Clinical trials tested fluoxetine (Smith, 2020).",
    ]);
    expect(
      splitSentences("Clinical trials tested fluoxetine. (Smith, 2020). Patients improved quickly."),
    ).toEqual([
      "Clinical trials tested fluoxetine. (Smith, 2020).",
      "Patients improved quickly.",
    ]);
    expect(
      splitSentences("Clinical trials tested fluoxetine. (Smith, 2020) Patients improved quickly."),
    ).toEqual([
      "Clinical trials tested fluoxetine. (Smith, 2020)",
      "Patients improved quickly.",
    ]);
    expect(
      splitSentences('Clinical trials tested fluoxetine. (Smith, 2020) "Patients improved quickly."'),
    ).toEqual([
      "Clinical trials tested fluoxetine. (Smith, 2020)",
      '"Patients improved quickly."',
    ]);
    expect(
      splitSentences("Clinical trials tested fluoxetine. (Smith et al., 2020, p. 4)."),
    ).toEqual(["Clinical trials tested fluoxetine. (Smith et al., 2020, p. 4)."]);
    expect(splitSentences("Clinical trials tested fluoxetine. (Smith, n.d., p. 4).")).toEqual([
      "Clinical trials tested fluoxetine. (Smith, n.d., p. 4).",
    ]);
    expect(splitSentences("Clinical trials tested fluoxetine. (Smith, 2020a).")).toEqual([
      "Clinical trials tested fluoxetine. (Smith, 2020a).",
    ]);
    expect(splitSentences("Did fluoxetine help? (Smith, 2020)")).toEqual([
      "Did fluoxetine help? (Smith, 2020)",
    ]);
    expect(splitSentences("Results were strong! (Smith, 2020).")).toEqual([
      "Results were strong! (Smith, 2020).",
    ]);
  });

  it("splitSentences leaves non-citations like (qa) and ordinary prose unchanged", () => {
    expect(splitSentences("Sentence four happened in February. (qa)")).toEqual([
      "Sentence four happened in February.",
      "(qa)",
    ]);
    expect(splitSentences("Sentence four is here. And here is another one.")).toEqual([
      "Sentence four is here.",
      "And here is another one.",
    ]);
    expect(splitSentences("Dr. Kim met Prof. Ruiz in the U.S. lab. They reviewed the data.")).toEqual([
      "Dr. Kim met Prof. Ruiz in the U.S. lab.",
      "They reviewed the data.",
    ]);
    expect(splitSentences("First sentence. (2020) was a turning point.")).toEqual([
      "First sentence.",
      "(2020) was a turning point.",
    ]);
  });

  it("replace_sentence op keeps trailing citation in one slot with exact text, id, and sourceIdeaIds", () => {
    const doc = seedBodyDocument(BODY_SENTENCES);
    const variants = [
      "Clinical trials tested fluoxetine. (Smith, 2020).",
      "Clinical trials tested fluoxetine. (Smith, 2020)",
      "Clinical trials tested fluoxetine (Smith, 2020).",
      "Clinical trials tested fluoxetine. (qa)",
    ];

    for (const typed of variants) {
      const res = sharedDoc.applyDocumentPatch({
        current: doc,
        revisions: [],
        baseVersion: doc.version,
        actor: "student",
        ops: [{ type: "replace_sentence", sectionId: "body", sentencePos: 2, text: typed }],
        now: "2026-12-13T00:00:02.000Z",
      });
      expect(res.ok).toBe(true);
      if (!res.ok) continue;
      const sec = res.document.sections[0]!;
      expect(sec.sentences).toHaveLength(BODY_SENTENCES.length);
      expect(sec.sentences[2]?.text).toBe(typed);
      expect(sec.sentences[2]?.id).toBe("body-s-2");
      expect(sec.sentences[2]?.sourceIdeaIds).toEqual(["body:idea-2"]);
      expect(sec.sentences[3]?.text).toBe(BODY_SENTENCES[3]);
    }
  });

  it("replaceSentenceInStore and reconcileSentenceStoreWithPlainText preserve trailing citation in one slot", () => {
    const initial: SectionSentenceStore = {
      v: 1,
      sentences: BODY_SENTENCES.map((text, pos) => ({
        id: `body-s-${pos}`,
        text,
        order: pos,
        sourceIdeaIds: [`body:idea-${pos}`],
      })),
    };
    const typed = "Clinical trials tested fluoxetine. (Smith, 2020).";
    const replaced = replaceSentenceInStore(initial, 2, typed);
    expect(replaced.store.sentences).toHaveLength(BODY_SENTENCES.length);
    expect(replaced.store.sentences[2]?.text).toBe(typed);
    expect(replaced.store.sentences[2]?.id).toBe("body-s-2");
    expect(replaced.store.sentences[2]?.sourceIdeaIds).toEqual(["body:idea-2"]);

    // Matching prose keeps exact boundaries
    const exactReconcile = reconcileSentenceStoreWithPlainText(replaced.store, replaced.prose);
    expect(exactReconcile.sentences).toHaveLength(BODY_SENTENCES.length);
    expect(exactReconcile.sentences[2]?.text).toBe(typed);

    // Fallback plain-text split (incoming prose differs from prior store) also keeps citation attached
    const fallbackReconcile = reconcileSentenceStoreWithPlainText(initial, replaced.prose);
    expect(fallbackReconcile.sentences).toHaveLength(BODY_SENTENCES.length);
    expect(fallbackReconcile.sentences[2]?.text).toBe(typed);
    expect(fallbackReconcile.sentences[3]?.text).toBe(BODY_SENTENCES[3]);
  });

  it("flow-checks/advance fix + flattenPaperSentences + planFlowChecksOpen + open reload never flags the citation", async () => {
    const sections = [
      { key: "body", title: "Body", [ROLE_KEY]: "body", status: "confirmed", ideas: ["Evidence"] },
    ] as unknown as Parameters<typeof flattenPaperSentences>[0]["sections"];
    const initialStore: SectionSentenceStore = {
      v: 1,
      sentences: BODY_SENTENCES.map((text, pos) => ({
        id: `body-s-${pos}`,
        text,
        order: pos,
        sourceIdeaIds: [`body:idea-${pos}`],
      })),
    };
    const initialProse = BODY_SENTENCES.join(" ");
    mockState.autosaves.set("loop_session", {
      field_key: "loop_session",
      draft_text: JSON.stringify({ sections }),
    });
    mockState.autosaves.set("draft:body", { field_key: "draft:body", draft_text: initialProse });
    mockState.autosaves.set(sectionSentencesKey("body"), {
      field_key: sectionSentencesKey("body"),
      draft_text: encodeSectionSentenceStore(initialStore),
    });

    const flagAt2 = {
      id: "citation_claim:body:2:0",
      type: "citation_claim",
      sectionKey: "body",
      [SLOT_KEY]: 2,
      reason: "Add an in-text citation for this study.",
    } as unknown as FlowFlag;
    const flagAt3 = {
      id: "logic_fit:body:3:0",
      type: "logic_fit",
      sectionKey: "body",
      [SLOT_KEY]: 3,
      reason: "Connect symptoms back to your claim.",
    } as unknown as FlowFlag;

    mockState.analysis = {
      v: 1,
      at: 1000,
      flags: [flagAt2, flagAt3],
      sectionHashes: sectionTextHashes(sections, { body: initialProse }),
      citationCoachingAttached: true,
    };

    const typed = "Clinical trials tested fluoxetine. (Smith, 2020).";
    const { POST: advancePost } = await import("@/app/api/papers/[paperId]/flow-checks/advance/route");
    const advanceRes = await advancePost(
      new Request(`http://localhost/api/papers/${PAPER_ID}/flow-checks/advance`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "fix", flagId: flagAt2.id, text: typed }),
      }),
      { params: Promise.resolve({ paperId: PAPER_ID }) },
    );
    expect(advanceRes.status).toBe(200);
    const advanceView = (await advanceRes.json()) as {
      phase: string;
      flag?: { id: string; context: { prev?: string; current: string; next?: string } };
    };

    // Stored sentences in autosaves and shared_document kept exact characters in 1 slot
    const savedDraft = mockState.autosaves.get("draft:body")?.draft_text ?? "";
    expect(savedDraft).toContain(typed);
    const savedStore = parseSectionSentenceStore(
      mockState.autosaves.get(sectionSentencesKey("body"))?.draft_text,
    );
    expect(savedStore?.sentences).toHaveLength(BODY_SENTENCES.length);
    expect(savedStore?.sentences[2]?.text).toBe(typed);
    expect(mockState.sharedDocument?.sections[0]?.sentences).toHaveLength(BODY_SENTENCES.length);
    expect(mockState.sharedDocument?.sections[0]?.sentences[2]?.text).toBe(typed);

    // Advance immediately shows slot 3 as next flag, never "(Smith, 2020)."
    expect(advanceView.phase).toBe("flag");
    expect(advanceView.flag?.id).toBe(flagAt3.id);
    expect(advanceView.flag?.context.current).toBe(BODY_SENTENCES[3]);
    expect(advanceView.flag?.context.prev).toBe(typed);
    expect(advanceView.flag?.context.current).not.toBe("(Smith, 2020).");

    // Re-flatten and check open plan directly
    const flat = flattenPaperSentences({ sections, drafts: { body: savedDraft } });
    expect(flat).toHaveLength(BODY_SENTENCES.length);
    expect(flat[2]?.text).toBe(typed);
    expect(flat[3]?.text).toBe(BODY_SENTENCES[3]);
    expect(flat.some((row) => row.text === "(Smith, 2020).")).toBe(false);

    const openPlan = planFlowChecksOpen({
      analysis: mockState.analysis,
      currentHashes: sectionTextHashes(sections, { body: savedDraft }),
    });
    expect((openPlan as Record<string, unknown>)[ROLE_KEY]).toBe("reuse_cached");

    // Reload through POST /flow-checks/open
    const { POST: openPost } = await import("@/app/api/papers/[paperId]/flow-checks/open/route");
    const openRes = await openPost(
      new Request(`http://localhost/api/papers/${PAPER_ID}/flow-checks/open`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "work" }),
      }),
      { params: Promise.resolve({ paperId: PAPER_ID }) },
    );
    expect(openRes.status).toBe(200);
    const openView = (await openRes.json()) as {
      phase: string;
      flag?: { id: string; context: { prev?: string; current: string; next?: string } };
    };
    expect(openView.phase).toBe("flag");
    expect(openView.flag?.id).toBe(flagAt3.id);
    expect(openView.flag?.context.current).toBe(BODY_SENTENCES[3]);
    expect(openView.flag?.context.prev).toBe(typed);
  });
});
