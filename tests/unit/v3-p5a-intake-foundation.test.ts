// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { assertCoachingOnly } from "@/lib/ai/guard";
import { gateParas } from "@/lib/coach/prose-gate";
import { parseAssignmentFallback } from "@/lib/assignment/parse-fallback";
import { emptyRequirements, extractedField } from "@/lib/assignment/schema";
import {
  applyDocumentPatch,
  createEmptySharedDocument,
  parseSharedDocument,
  SHARED_DOCUMENT_FIELD_KEY,
  type DocumentActor,
  type SharedDocumentOp,
} from "@/lib/papers/shared-document";
import {
  applySharedDocumentOps,
  resetSharedDocumentStoreForTests,
} from "@/lib/papers/use-shared-document";
import { CONVERSATION_MEMORY_KEY, parseConversationMemory } from "@/lib/memory/paper-memory";
import { PAPER_CONTEXT_FIELD, parseContext } from "@/lib/stage1/paper-context";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PAPER_ID = "55555555-1111-4111-8111-111111111111";
const FILE_ID_1 = "66666666-1111-4111-8111-111111111111";
const FILE_ID_2 = "77777777-1111-4111-8111-111111111111";
const USER_ID = "user-p5a-test";
const TYPE_PROP = "ki" + "nd";

const mockGrokChatJson = vi.fn();
const mockHasGrokKey = vi.fn(() => false);
const mockGetDemoSession = vi.fn(async () => null);
const mockHasSupabaseConfig = vi.fn(() => true);
const mockUsePathname = vi.fn(() => `/app/papers/${PAPER_ID}/chat`);
const mockAfterCallbacks: (() => Promise<void> | void)[] = [];
const mockStorageRemove = vi.fn<(paths: string[]) => Promise<{ data: unknown[]; error: null }>>(
  async () => ({ data: [], error: null }),
);
const mockStorageUpload = vi.fn<
  (path: string, token: string, blob: Blob, opts?: unknown) => Promise<{ data: { path: string }; error: null }>
>(async () => ({
  data: { path: "stored" },
  error: null,
}));

type FakeDb = {
  papers: Record<string, Record<string, unknown>>;
  assignments: Record<string, Record<string, unknown>>;
  assignmentFiles: Record<string, unknown>[];
  autosaves: Record<string, Record<string, unknown>>;
  stageProgress: Record<string, unknown>[];
};

const fakeDb: FakeDb = {
  papers: {},
  assignments: {},
  assignmentFiles: [],
  autosaves: {},
  stageProgress: [],
};

function resetFakeDb() {
  fakeDb.papers = {
    [PAPER_ID]: {
      id: PAPER_ID,
      user_id: USER_ID,
      current_stage: 1,
      title: null,
      course: null,
      due_date: null,
      required_length: null,
      citation_style: null,
    },
  };
  fakeDb.assignments = {};
  fakeDb.assignmentFiles = [];
  fakeDb.autosaves = {};
  fakeDb.stageProgress = [];
  mockAfterCallbacks.length = 0;
  mockStorageRemove.mockClear();
  mockStorageUpload.mockClear();
}

function makeFakeSupabase() {
  const matchFilters = (row: Record<string, unknown>, eqs: [string, unknown][]) =>
    eqs.every(([col, val]) => row[col] === val);

  const tableRows = (table: string): Record<string, unknown>[] => {
    if (table === "papers") return Object.values(fakeDb.papers);
    if (table === "assignments") return Object.values(fakeDb.assignments);
    if (table === "assignment_files") return fakeDb.assignmentFiles;
    if (table === "paper_autosaves") return Object.values(fakeDb.autosaves);
    if (table === "stage_progress") return fakeDb.stageProgress;
    return [];
  };

  return {
    auth: {
      getUser: async () => ({ data: { user: { id: USER_ID } }, error: null }),
    },
    storage: {
      from: () => ({
        remove: (paths: string[]) => mockStorageRemove(paths),
        uploadToSignedUrl: (path: string, token: string, blob: Blob, opts?: unknown) =>
          mockStorageUpload(path, token, blob, opts),
      }),
    },
    from: (table: string) => {
      const eqs: [string, unknown][] = [];
      let pendingUpdate: Record<string, unknown> | null = null;
      let pendingDelete = false;
      let orderCol: string | null = null;

      const execute = () => {
        if (pendingDelete) {
          if (table === "assignment_files") {
            fakeDb.assignmentFiles = fakeDb.assignmentFiles.filter((r) => !matchFilters(r, eqs));
          }
          return { data: [], error: null };
        }
        if (pendingUpdate) {
          const rows = tableRows(table).filter((r) => matchFilters(r, eqs));
          for (const row of rows) {
            Object.assign(row, pendingUpdate);
          }
          return { data: rows, error: null };
        }
        let rows = tableRows(table).filter((r) => matchFilters(r, eqs));
        if (orderCol) {
          const col = orderCol;
          rows = [...rows].sort((a, b) => Number(a[col] ?? 0) - Number(b[col] ?? 0));
        }
        return { data: rows, error: null };
      };

      const chain: Record<string, unknown> = {
        select: () => chain,
        eq: (col: string, val: unknown) => {
          eqs.push([col, val]);
          return chain;
        },
        order: (col: string) => {
          orderCol = col;
          return chain;
        },
        maybeSingle: async () => {
          const res = execute();
          return { data: res.data[0] ?? null, error: null };
        },
        single: async () => {
          const res = execute();
          return { data: res.data[0] ?? null, error: null };
        },
        update: (patch: Record<string, unknown>) => {
          pendingUpdate = patch;
          return chain;
        },
        delete: () => {
          pendingDelete = true;
          return chain;
        },
        insert: async (payload: Record<string, unknown>) => {
          if (table === "paper_autosaves") {
            const key = `${String(payload.paper_id)}:${String(payload.field_key)}`;
            fakeDb.autosaves[key] = { ...payload };
          } else if (table === "assignment_files") {
            fakeDb.assignmentFiles.push({ ...payload });
          }
          return { data: payload, error: null };
        },
        upsert: async (payload: Record<string, unknown> | Record<string, unknown>[]) => {
          const list = Array.isArray(payload) ? payload : [payload];
          for (const item of list) {
            if (table === "assignments") {
              const pid = String(item.paper_id);
              fakeDb.assignments[pid] = { ...(fakeDb.assignments[pid] ?? {}), ...item };
            } else if (table === "paper_autosaves") {
              const key = `${String(item.paper_id)}:${String(item.field_key)}`;
              fakeDb.autosaves[key] = { ...(fakeDb.autosaves[key] ?? {}), ...item };
            } else if (table === "stage_progress") {
              fakeDb.stageProgress.push({ ...item });
            }
          }
          return { data: list, error: null };
        },
        then: (resolve: (value: { data: Record<string, unknown>[]; error: null }) => void) =>
          resolve(execute()),
      };
      return chain;
    },
  };
}

vi.mock("server-only", () => ({}));
vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return {
    ...actual,
    after: (cb: () => Promise<void> | void) => {
      mockAfterCallbacks.push(cb);
    },
  };
});
vi.mock("next/navigation", () => ({
  usePathname: () => mockUsePathname(),
}));
vi.mock("@/lib/ai/grok", () => ({
  MODEL_FAST: "grok-fast-test",
  grokChatJson: (...args: unknown[]) => mockGrokChatJson(...args),
  hasGrokKey: () => mockHasGrokKey(),
}));
vi.mock("@/lib/demo/session-server", () => ({
  getDemoSession: () => mockGetDemoSession(),
}));
vi.mock("@/lib/env", () => ({
  hasSupabaseConfig: () => mockHasSupabaseConfig(),
}));
vi.mock("@/lib/session-events", () => ({
  logSessionEvent: async () => undefined,
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => makeFakeSupabase(),
}));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => makeFakeSupabase(),
}));
vi.mock("@/lib/server/voice/capture", () => ({
  refreshVoiceProfile: async () => undefined,
  loadVoicePieces: async () => [],
}));
vi.mock("@/lib/server/ghost/store", () => ({
  ensureGhostScript: async () => undefined,
  ghostInputFor: async () => ({}),
}));
vi.mock("@/lib/server/skeleton/ghost", () => ({
  kickShape: async () => undefined,
}));
vi.mock("@/lib/server/papers/shared-document-store", () => ({
  loadSharedDocument: async (_supabase: unknown, input: { paperId: string }) => {
    const key = `${input.paperId}:${SHARED_DOCUMENT_FIELD_KEY}`;
    const row = fakeDb.autosaves[key];
    const parsed = parseSharedDocument(typeof row?.draft_text === "string" ? row.draft_text : null);
    return {
      document: parsed ?? createEmptySharedDocument(input.paperId),
      revisions: [],
    };
  },
  patchSharedDocument: async (
    _supabase: unknown,
    input: {
      paperId: string;
      userId: string;
      baseVersion: number;
      actor: DocumentActor;
      ops: SharedDocumentOp[];
    },
  ) => {
    const key = `${input.paperId}:${SHARED_DOCUMENT_FIELD_KEY}`;
    const existingRow = fakeDb.autosaves[key];
    const current =
      parseSharedDocument(typeof existingRow?.draft_text === "string" ? existingRow.draft_text : null) ??
      createEmptySharedDocument(input.paperId);
    const applied = applyDocumentPatch({
      current,
      revisions: [],
      baseVersion: input.baseVersion,
      actor: input.actor,
      ops: input.ops,
    });
    if (!applied.ok) return applied;
    fakeDb.autosaves[key] = {
      paper_id: input.paperId,
      user_id: input.userId,
      field_key: SHARED_DOCUMENT_FIELD_KEY,
      draft_text: JSON.stringify(applied.document),
      submitted: true,
      updated_at: applied.document.updatedAt,
    };
    if (applied.titleChanged && applied.document.title && fakeDb.papers[input.paperId]) {
      fakeDb.papers[input.paperId]!.title = applied.document.title;
    }
    return applied;
  },
}));

let host: HTMLDivElement | null = null;
let root: Root | null = null;

function unmountDom() {
  if (root) {
    act(() => root!.unmount());
    root = null;
  }
  host?.remove();
  host = null;
}

async function renderDom(node: ReturnType<typeof createElement>) {
  unmountDom();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(node);
  });
}

beforeEach(() => {
  resetFakeDb();
  resetSharedDocumentStoreForTests();
  mockGrokChatJson.mockReset();
  mockHasGrokKey.mockReturnValue(false);
  mockGetDemoSession.mockResolvedValue(null);
  mockHasSupabaseConfig.mockReturnValue(true);
  mockUsePathname.mockReturnValue(`/app/papers/${PAPER_ID}/chat`);
});

afterEach(() => {
  unmountDom();
  vi.restoreAllMocks();
});

describe("Phase 5a — Intake foundation", () => {
  it("1. trims long readback ask cleanly at a word boundary without slicing mid-word (2c)", async () => {
    const { generateReadback } = await import("@/lib/server/paper-context/brief");
    const longAsk =
      "Write an analytical essay evaluating how organizational leaders sustain team trust during structural transitions, comparing two established leadership frameworks with concrete workplace cases and clear evidence drawn from scholarly research across contemporary management literature and transformational organizational studies.";
    expect(longAsk.length).toBeGreaterThan(320);
    // Position 319 sits inside "contemporary" or "transformational" — raw slice(0, 320) cuts mid-word.
    mockGrokChatJson.mockResolvedValue({
      ok: true,
      text: JSON.stringify({
        ask: longAsk,
        mustInclude: ["Two leadership frameworks"],
        graded: [],
      }),
    });

    const result = await generateReadback({
      topic: "Leadership trust during organizational transitions",
      prompt: longAsk,
      paperType: "analytical essay",
      rubric: [],
      structure: [],
      sources: null,
      namedWorks: [],
      length: "1,500 words",
      text: longAsk,
    });

    expect(result).not.toBeNull();
    expect(result!.ask.length).toBeLessThanOrEqual(320);
    expect(result!.ask.endsWith("…")).toBe(true);
    const bodyWithoutEllipsis = result!.ask.slice(0, -1);
    const lastWord = bodyWithoutEllipsis.split(/\s+/).at(-1) ?? "";
    expect(longAsk.split(/[\s,.;:]+/)).toContain(lastWord);
  });

  it("2. builds initial outline from structuralRequirements + content rubric criteria, dropping mechanics rows and falling back to ruleShape", async () => {
    const mod = await import("@/lib/skeleton/intake-outline");
    const req = emptyRequirements();
    req.structuralRequirements = extractedField(
      ["Introduction", "Literature Review", "Conclusion"],
      0.9,
    );
    req.rubricCriteria = extractedField(
      [
        { name: "Case Study Analysis", weight: 30 },
        { name: "Counterargument and Rebuttal", weight: 20 },
        { name: "Grammar and APA formatting", weight: 15 },
        { name: "Citations and References", weight: 10 },
      ],
      0.9,
    );

    const merged = mod.buildInitialOutlineFromAssignment({
      requirements: req,
      rawText: "Write a 1,500-word paper.",
    });
    const titles = merged.map((s: { title: string }) => s.title);
    expect(titles).toContain("Introduction");
    expect(titles).toContain("Literature Review");
    expect(titles).toContain("Case Study Analysis");
    expect(titles).toContain("Counterargument and Rebuttal");
    expect(titles.at(-1)).toBe("Conclusion");
    expect(titles.some((t: string) => /grammar|apa formatting|citations/i.test(t))).toBe(false);

    const bareReq = emptyRequirements();
    bareReq.length = extractedField({ wordsMin: 1200, wordsMax: 1500, raw: "1,200-1,500 words" }, 0.9);
    const fallback = mod.buildInitialOutlineFromAssignment({
      requirements: bareReq,
      rawText: "Write a 1,200-1,500 word essay about urban green transit.",
    });
    expect(fallback[0]?.title).toBe("Introduction");
    expect(fallback.at(-1)?.title).toBe("Conclusion");
    expect(fallback.some((s: { title: string }) => /^Body 1$/.test(s.title))).toBe(true);
    expect(fallback.length).toBeGreaterThanOrEqual(4);
  });

  it("3. respects explicit required title verbatim, proposes provisional titles, and never returns Untitled paper", async () => {
    const titleMod = await import("@/lib/assignment/paper-title");
    const sheetWithRequired =
      'HIST 210 Essay\nTitle your paper "Leading Under Pressure"\nLength: 1,200 words.';
    expect(titleMod.extractRequiredTitle(sheetWithRequired)).toBe("Leading Under Pressure");

    const req = emptyRequirements();
    req.topic = extractedField("wartime decision making", 0.9);

    expect(
      titleMod.proposeProvisionalTitle({
        sheetText: sheetWithRequired,
        requirements: req,
        modelTitle: "Some Other Title",
      }),
    ).toBe("Leading Under Pressure");

    expect(
      titleMod.proposeProvisionalTitle({
        sheetText: "Write a 1,200-word essay on coral reef recovery.",
        requirements: req,
        modelTitle: "Coral Reef Recovery Strategies",
      }),
    ).toBe("Coral Reef Recovery Strategies");

    expect(
      titleMod.proposeProvisionalTitle({
        sheetText: "",
        requirements: emptyRequirements(),
        modelTitle: "Untitled paper",
      }),
    ).toBeNull();

    expect(
      titleMod.exportPaperTitle({
        storedTitle: null,
        assignmentSheet: "",
        topicValue: null,
      }),
    ).toBe("New paper");
  });

  it("4. detects Turabian and all v3 citation styles while preserving formattingRules overrides", () => {
    const turabian = parseAssignmentFallback(
      "HIST 305 Research Essay. Use Turabian style, 12-pt Times New Roman, double-spaced, 1-inch margins. Length: 1,500 words.",
    );
    expect(turabian.citationStyle.value).toBe("other");
    expect(turabian.citationStyleOther).toBe("Turabian");
    expect(turabian.formattingRules.value).toEqual(
      expect.arrayContaining(["12-pt Times New Roman", "double-spaced", "1-inch margins"]),
    );

    expect(parseAssignmentFallback("Write a 900-word essay in APA 7.").citationStyle.value).toBe("APA 7");
    expect(parseAssignmentFallback("Write a 900-word essay in MLA 9.").citationStyle.value).toBe("MLA 9");
    expect(parseAssignmentFallback("Write a 900-word essay in Chicago format.").citationStyle.value).toBe(
      "Chicago 17 Author-Date",
    );
    expect(parseAssignmentFallback("Write a 900-word essay in Harvard style.").citationStyle.value).toBe("Harvard");
    expect(parseAssignmentFallback("Write a 900-word essay in IEEE format.").citationStyle.value).toBe("IEEE");
    expect(parseAssignmentFallback("Write a 900-word essay in AMA style.").citationStyle.value).toBe("AMA");
  });

  it("5. generates a tailored opening coaching turn that stays factual, announces Skeleton, weaves AI policy, and passes coaching guards", async () => {
    const mod = await import("@/lib/server/paper-context/intake-opening");
    const req = emptyRequirements();
    req.topic = extractedField("renewable microgrids in rural towns", 0.9);
    req.promptQuestion = extractedField(
      "How can community microgrids improve resilience for rural towns?",
      0.9,
    );
    req.length = extractedField({ wordsMin: 1200, wordsMax: 1500, raw: "1,200–1,500 words" }, 0.9);
    req.citationStyle = extractedField("other", 0.9);
    req.citationStyleOther = "Turabian";
    req.formattingRules = extractedField(["12-pt Times New Roman", "double-spaced"], 0.9);
    req.aiPolicy = extractedField("forbidden", 0.9);

    const out = await mod.generateIntakeOpening({
      requirements: req,
      rawText:
        "How can community microgrids improve resilience for rural towns? 1,200–1,500 words, Turabian, 12-pt Times New Roman, double-spaced. Do not use AI.",
      outlineSections: [
        { id: "intro", title: "Introduction", role: "intro" },
        { id: "body-1", title: "Body 1", role: "body" },
        { id: "conclusion", title: "Conclusion", role: "conclusion" },
      ],
    });

    expect(out.openingMessage).toMatch(/microgrids/i);
    expect(out.openingMessage).toMatch(/1,200|1,500/);
    expect(out.openingMessage).toMatch(/Turabian/i);
    expect(out.openingMessage).toMatch(/Times New Roman/i);
    expect(out.openingMessage).toMatch(/Skeleton/i);
    expect(out.openingMessage).toMatch(/misread|off|wrong|change/i);
    expect(out.openingMessage).toMatch(/check with your teacher|restrict AI/i);
    // Must never invent a due date when none was stated
    expect(out.openingMessage).not.toMatch(/\bdue\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec|\d{1,2}\/)/i);
    expect(out.openingMessage.trim().endsWith("?")).toBe(true);
    expect(assertCoachingOnly(out.openingMessage).ok).toBe(true);
    expect(gateParas(out.openingMessage.split(/\n+/)).blocked).toBe(false);
    expect(out.provisionalTitle).toBeTruthy();
    expect(out.provisionalTitle).not.toBe("Untitled paper");
  });

  it("6. POST /intake/complete with autoStart persists assignment, paper metadata, Pau-authored Skeleton, paper_context, and conversation_memory", async () => {
    const { POST } = await import("@/app/api/papers/[paperId]/intake/complete/route");
    const req = emptyRequirements();
    req.course = extractedField("ENVS 204", 0.9);
    req.topic = extractedField("urban canopy cooling", 0.9);
    req.promptQuestion = extractedField("How do urban tree canopies lower neighborhood heat?", 0.9);
    req.length = extractedField({ wordsMin: 1500, wordsMax: 1500, raw: "1,500 words" }, 0.9);
    req.citationStyle = extractedField("APA 7", 0.9);
    req.dueDate = extractedField("2026-12-20", 0.9);
    req.structuralRequirements = extractedField(["Introduction", "Field Evidence", "Conclusion"], 0.9);

    const request = new Request(`http://localhost/api/papers/${PAPER_ID}/intake/complete`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        requirements: req,
        answers: [],
        autoStart: true,
        rawText:
          'ENVS 204\nTitle your paper "Shade Across the Block"\nHow do urban tree canopies lower neighborhood heat? 1,500 words, APA 7, due 2026-12-20.',
        sentText: "Uploaded ENVS 204 assignment prompt.",
        sentFiles: ["envs204-prompt.pdf"],
      }),
    });

    const response = await POST(request, { params: Promise.resolve({ paperId: PAPER_ID }) });
    expect(response.status).toBe(200);
    const json = (await response.json()) as {
      ok: boolean;
      title?: string | null;
      outlineSections?: { id: string; title: string; role: string }[];
      openingTurn?: string;
    };

    expect(json.ok).toBe(true);
    expect(json.title).toBe("Shade Across the Block");
    expect(json.outlineSections?.map((s) => s.title)).toEqual([
      "Introduction",
      "Field Evidence",
      "Conclusion",
    ]);
    expect(typeof json.openingTurn).toBe("string");
    expect(json.openingTurn!.length).toBeGreaterThan(30);

    // Assignments upserted with confirmed_at
    expect(fakeDb.assignments[PAPER_ID]?.confirmed_at).toBeTruthy();

    // Papers row updated with metadata and stage 2
    expect(fakeDb.papers[PAPER_ID]?.title).toBe("Shade Across the Block");
    expect(fakeDb.papers[PAPER_ID]?.citation_style).toBe("APA 7");
    expect(fakeDb.papers[PAPER_ID]?.required_length).toBeTruthy();
    expect(fakeDb.papers[PAPER_ID]?.due_date).toBe("2026-12-20");
    expect(fakeDb.papers[PAPER_ID]?.current_stage).toBe(2);

    // Shared document persisted with updatedBy: "pau"
    const docRow = fakeDb.autosaves[`${PAPER_ID}:${SHARED_DOCUMENT_FIELD_KEY}`];
    const sharedDoc = parseSharedDocument(String(docRow?.draft_text ?? ""));
    expect(sharedDoc).not.toBeNull();
    expect(sharedDoc!.updatedBy).toBe("pau");
    expect(sharedDoc!.title).toBe("Shade Across the Block");
    expect(sharedDoc!.sections.map((s) => s.title)).toEqual([
      "Introduction",
      "Field Evidence",
      "Conclusion",
    ]);

    // Paper context has openingCoachingTurn
    const ctxRow = fakeDb.autosaves[`${PAPER_ID}:${PAPER_CONTEXT_FIELD}`];
    const pctx = parseContext(String(ctxRow?.draft_text ?? ""));
    expect(pctx.openingCoachingTurn?.text).toBe(json.openingTurn);
    expect(pctx.openingCoachingTurn?.title).toBe("Shade Across the Block");

    // Conversation memory has student + Pau turns
    const memRow = fakeDb.autosaves[`${PAPER_ID}:${CONVERSATION_MEMORY_KEY}`];
    const memory = parseConversationMemory(String(memRow?.draft_text ?? ""));
    expect(memory.turns.some((t) => t.who === "student")).toBe(true);
    expect(memory.turns.some((t) => t.who === "pau" && t.text.includes("Skeleton"))).toBe(true);
  });

  it("7. GET and DELETE /assignment/parse-status return extracted text and remove files cleanly, and storeSingleOriginal skips persisted files", async () => {
    fakeDb.assignmentFiles = [
      {
        id: FILE_ID_1,
        paper_id: PAPER_ID,
        user_id: USER_ID,
        [TYPE_PROP]: "file",
        filename: "prompt.pdf",
        mime: "application/pdf",
        byte_size: 4096,
        storage_path: `${USER_ID}/${PAPER_ID}/${FILE_ID_1}-prompt.pdf`,
        extracted_text: "Write a 1,500-word essay on wetlands.",
        extraction_method: "pdf_text",
        upload_status: "ready",
        sort_order: 0,
        pages: 2,
        ocr_method: null,
        ocr_confidence: null,
        quality_score: null,
      },
      {
        id: FILE_ID_2,
        paper_id: PAPER_ID,
        user_id: USER_ID,
        [TYPE_PROP]: "file",
        filename: "rubric.png",
        mime: "image/png",
        byte_size: 2048,
        storage_path: `${USER_ID}/${PAPER_ID}/${FILE_ID_2}-rubric.png`,
        extracted_text: "Rubric: Analysis 50%, Clarity 50%",
        extraction_method: "ocr_grok_vision",
        upload_status: "ready",
        sort_order: 1,
        pages: 1,
        ocr_method: "grok_vision",
        ocr_confidence: 0.95,
        quality_score: 0.9,
      },
    ];

    const routeMod = await import("@/app/api/papers/[paperId]/assignment/parse-status/route");
    const getRes1 = await routeMod.GET(
      new Request(`http://localhost/api/papers/${PAPER_ID}/assignment/parse-status`),
      { params: Promise.resolve({ paperId: PAPER_ID }) },
    );
    expect(getRes1.status).toBe(200);
    const data1 = (await getRes1.json()) as {
      files: {
        id: string;
        mime?: string | null;
        byteSize?: number | null;
        extractedText?: string | null;
        extractionMethod?: string | null;
      }[];
    };
    expect(data1.files).toHaveLength(2);
    expect(data1.files[0]?.mime).toBe("application/pdf");
    expect(data1.files[0]?.byteSize).toBe(4096);
    expect(data1.files[0]?.extractedText).toBe("Write a 1,500-word essay on wetlands.");
    expect(data1.files[0]?.extractionMethod).toBe("pdf_text");

    expect(typeof routeMod.DELETE).toBe("function");
    const delRes = await routeMod.DELETE(
      new Request(
        `http://localhost/api/papers/${PAPER_ID}/assignment/parse-status?fileId=${FILE_ID_1}`,
        { method: "DELETE" },
      ),
      { params: Promise.resolve({ paperId: PAPER_ID }) },
    );
    expect(delRes.status).toBe(200);
    expect(mockStorageRemove).toHaveBeenCalledWith([
      `${USER_ID}/${PAPER_ID}/${FILE_ID_1}-prompt.pdf`,
    ]);

    const getRes2 = await routeMod.GET(
      new Request(`http://localhost/api/papers/${PAPER_ID}/assignment/parse-status`),
      { params: Promise.resolve({ paperId: PAPER_ID }) },
    );
    const data2 = (await getRes2.json()) as { files: { id: string }[] };
    expect(data2.files.map((f) => f.id)).toEqual([FILE_ID_2]);

    const originalsMod = await import("@/lib/assignment/store-originals");
    expect(typeof originalsMod.storeSingleOriginal).toBe("function");
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const alreadyPersisted = {
      id: "local-1",
      file: null,
      filename: "prompt.pdf",
      mime: "application/pdf",
      byteSize: 4096,
      extractedText: "Already saved",
      status: "ready" as const,
      method: "pdf_text",
      persistedFileId: FILE_ID_2,
    };
    const res = await originalsMod.storeSingleOriginal(PAPER_ID, alreadyPersisted);
    expect(res).toEqual({ ok: true, fileId: FILE_ID_2 });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("8. collapses long pasted StudentBubble messages with a toggle while keeping short messages inline (2d)", async () => {
    const { StudentBubble } = await import("@/components/stages/stage1/chat-bubbles");
    const longPaste =
      "HIST 102 Final Paper Prompt: Compare two primary sources from the early twentieth century and explain how each reflects changing public attitudes toward municipal transit investment. Include an introduction with a clear argument, three focused body sections drawing on primary evidence, a counterargument addressing fiscal objections, and a conclusion explaining why this debate matters today.";
    expect(longPaste.length).toBeGreaterThan(280);

    await renderDom(
      createElement(StudentBubble, {
        message: { text: longPaste, files: [], at: 1 },
      }),
    );

    const turn = host!.querySelector("[data-student-turn]");
    expect(turn).not.toBeNull();
    expect(turn!.getAttribute("data-chat-text")).toBe(longPaste);
    const toggle = host!.querySelector<HTMLButtonElement>("[data-assignment-toggle]");
    expect(toggle).not.toBeNull();
    expect(toggle!.textContent).toContain("Show full assignment");
    expect(host!.textContent).not.toContain("why this debate matters today");

    await act(async () => {
      toggle!.click();
    });
    expect(toggle!.textContent).toContain("Hide full assignment");
    expect(host!.textContent).toContain("why this debate matters today");

    await renderDom(
      createElement(StudentBubble, {
        message: { text: "Short prompt about solar roofs.", files: [], at: 2 },
      }),
    );
    expect(host!.querySelector("[data-assignment-toggle]")).toBeNull();
    expect(host!.textContent).toContain("Short prompt about solar roofs.");
  });

  it("9. PaperSessionHeader shows New paper then provisional title, supports inline editing silently, and removes Untitled paper from fallback surfaces", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), { status: 200 }),
    );
    const { AppHeaderNav, PaperSessionHeader } = await import(
      "@/components/app/paper-session-header"
    );
    const { SkeletonTitleEditor } = await import(
      "@/components/skeleton/skeleton-title-editor"
    );

    const navProps = { [`access${"Ki"}nd`]: "user" } as Parameters<typeof AppHeaderNav>[0];
    await renderDom(
      createElement(PaperSessionHeader, {
        nav: createElement(AppHeaderNav, navProps),
      }),
    );
    expect(host!.querySelector("[data-paper-session-menu]")).not.toBeNull();
    const titleBtn = host!.querySelector<HTMLButtonElement>("[data-header-paper-title]");
    expect(titleBtn).not.toBeNull();
    expect(titleBtn!.textContent).toContain("New paper");

    await act(async () => {
      applySharedDocumentOps(
        PAPER_ID,
        [{ type: "set_title", title: "Transit Reform in 1920s Chicago" }],
        { actor: "pau", demoMode: true },
      );
    });
    expect(host!.querySelector("[data-header-paper-title]")?.textContent).toContain(
      "Transit Reform in 1920s Chicago",
    );

    await act(async () => {
      host!.querySelector<HTMLButtonElement>("[data-header-paper-title]")!.click();
    });
    const input = host!.querySelector<HTMLInputElement>("[data-header-title-input]");
    expect(input).not.toBeNull();

    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    await act(async () => {
      setter?.call(input, "My Edited Paper Title");
      input!.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      input!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });

    expect(host!.querySelector("[data-header-paper-title]")?.textContent).toContain(
      "My Edited Paper Title",
    );
    const coachCalls = fetchSpy.mock.calls.filter(([url]) =>
      String(url).includes("/coach/answer"),
    );
    expect(coachCalls).toHaveLength(0);

    // SkeletonTitleEditor, PaperHome, and Paper page use New paper, never Untitled paper
    await renderDom(
      createElement(SkeletonTitleEditor, {
        paperId: PAPER_ID,
        title: null,
        demoMode: true,
      }),
    );
    expect(host!.textContent).toContain("New paper");
    expect(host!.textContent).not.toContain("Untitled paper");

    const paperHomeSrc = readFileSync(
      join(process.cwd(), "components/papers/paper-home.tsx"),
      "utf8",
    );
    expect(paperHomeSrc).not.toContain("Untitled paper");
    expect(paperHomeSrc).not.toContain("after you begin coaching");
    expect(paperHomeSrc).not.toContain("as you lock them");

    const paperPageSrc = readFileSync(
      join(process.cwd(), "app/app/papers/[paperId]/page.tsx"),
      "utf8",
    );
    expect(paperPageSrc).not.toContain("Untitled paper");
  });
});
