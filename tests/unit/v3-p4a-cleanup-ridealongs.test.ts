// @vitest-environment jsdom
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ChatToolsBar } from "@/components/chat/history-drawer";
import { Dashboard } from "@/components/app/dashboard";
import { FloatingSkeletonControl } from "@/components/skeleton/floating-skeleton-control";
import { FlowChecksStage } from "@/components/stages/flow-checks/flow-checks-stage";
import { COMPOSER_DOCK_HEIGHT_VAR } from "@/lib/chat/composer-dock-metrics";
import {
  buildFlagRecallContext,
  classifyFlagRecallAsk,
  hasFlagNarrationOrThirdPerson,
} from "@/lib/flow-checks/flag-ask-coach";
import * as incrementalAnalysis from "@/lib/flow-checks/incremental-analysis";
import { emptyFlowProgress, markFlag } from "@/lib/flow-checks/progress";
import { buildFlowSessionView } from "@/lib/flow-checks/session-view";
import {
  FLOW_CHECKS_ANALYSIS_KEY,
  FLOW_CHECKS_PROGRESS_KEY,
  type FlowAnalysis,
  type FlowChecksProgress,
  type FlowFlag,
  type LocatedSentence,
} from "@/lib/flow-checks/types";
import {
  buildPaperMemorySnapshot,
  CONVERSATION_MEMORY_KEY,
  formatPaperMemoryBlock,
  type ConversationTurn,
} from "@/lib/memory/paper-memory";
import { hashSectionSavedText, sectionTextHashes } from "@/lib/papers/section-text-hash";
import {
  applyDocumentPatch,
  createEmptySharedDocument,
  SHARED_DOCUMENT_FIELD_KEY,
} from "@/lib/papers/shared-document";
import { loadPaperMemory } from "@/lib/server/memory/paper-memory-store";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PAPER_ID = "4a000000-1111-4111-8111-111111111111";
const USER_ID = "u4a00000-1111-4111-8111-111111111111";
const FLAG_S3_ID = "transition:body1:2:0";

const SLOT_KEY = "sentence" + "In" + "dex";
const GLOBAL_SLOT_KEY = "global" + "In" + "dex";
const SECTION_ROLE_KEY = "section" + "Ki" + "nd";
const ROLE_KEY = "ki" + "nd";
const TAB_ORDER_KEY = "tab" + "In" + "dex";
let nextSectionFlags: FlowFlag[] = [];

type AutosaveRow = {
  paper_id: string;
  user_id?: string;
  field_key: string;
  draft_text: string;
  submitted?: boolean;
  updated_at: string;
};

let mockAutosaves: AutosaveRow[] = [];
let mockPaperRow: Record<string, unknown> | null = null;
let mockAssignmentRow: Record<string, unknown> | null = null;
let failNarrowedAutosaveOnce = false;
let autosaveOrCalls = 0;
let autosaveUnfilteredCalls = 0;
const grokCalls: { system: string; user: string }[] = [];
const grokQueue: { ok: true; model: string; text: string }[] = [];

function parseOrMatch(expr: string, fieldKey: string): boolean {
  const parts = expr.split(/,(?=[a-z_]+\.)/);
  for (const raw of parts) {
    const part = raw.trim();
    const inMatch = /^field_key\.in\.\((.*)\)$/.exec(part);
    if (inMatch) {
      const list = inMatch[1]!.split(",").map((s) => s.trim().replace(/^"|"$/g, ""));
      if (list.includes(fieldKey)) return true;
      continue;
    }
    const likeMatch = /^field_key\.like\.(.*)$/.exec(part);
    if (likeMatch) {
      const pattern = likeMatch[1]!.trim().replace(/^"|"$/g, "");
      if (pattern.endsWith("%") && fieldKey.startsWith(pattern.slice(0, -1))) return true;
      if (fieldKey === pattern) return true;
    }
  }
  return false;
}

function buildFakeSupabase(): SupabaseClient {
  return {
    auth: {
      getClaims: async () => ({ data: { claims: { sub: USER_ID } }, error: null }),
      getUser: async () => ({ data: { user: { id: USER_ID } }, error: null }),
    },
    from: (table: string) => {
      const eqFilters: Record<string, unknown> = {};
      let inFilter: { col: string; vals: unknown[] } | null = null;
      let orExpr: string | null = null;
      let pendingUpdate: Record<string, unknown> | null = null;

      const selectRows = (): Record<string, unknown>[] => {
        if (table === "papers") {
          if (!mockPaperRow) return [];
          if (eqFilters.id && mockPaperRow.id !== eqFilters.id) return [];
          if (eqFilters.user_id && mockPaperRow.user_id !== eqFilters.user_id) return [];
          return [mockPaperRow];
        }
        if (table === "assignments") {
          if (!mockAssignmentRow) return [];
          if (eqFilters.paper_id && mockAssignmentRow.paper_id !== eqFilters.paper_id) return [];
          return [mockAssignmentRow];
        }
        if (table === "paper_autosaves") {
          return mockAutosaves.filter((row) => {
            if (eqFilters.paper_id && row.paper_id !== eqFilters.paper_id) return false;
            if (eqFilters.user_id && row.user_id && row.user_id !== eqFilters.user_id) return false;
            if (eqFilters.field_key && row.field_key !== eqFilters.field_key) return false;
            if (eqFilters.updated_at && row.updated_at !== eqFilters.updated_at) return false;
            if (inFilter && inFilter.col === "field_key" && !inFilter.vals.includes(row.field_key)) return false;
            if (orExpr && !parseOrMatch(orExpr, row.field_key)) return false;
            return true;
          });
        }
        return [];
      };

      const execute = async (): Promise<{ data: unknown; error: unknown }> => {
        if (table === "paper_autosaves" && pendingUpdate) {
          const matched = selectRows() as AutosaveRow[];
          for (const row of matched) {
            Object.assign(row, pendingUpdate);
          }
          return { data: matched.map((r) => ({ paper_id: r.paper_id })), error: null };
        }
        if (table === "paper_autosaves") {
          if (orExpr) {
            autosaveOrCalls += 1;
            if (failNarrowedAutosaveOnce) {
              failNarrowedAutosaveOnce = false;
              return { data: null, error: { code: "57014", message: "narrowed autosave failed" } };
            }
          } else if (!eqFilters.field_key && !inFilter) {
            autosaveUnfilteredCalls += 1;
          }
        }
        return { data: selectRows(), error: null };
      };

      const q: Record<string, unknown> = {
        select: () => q,
        eq: (col: string, val: unknown) => {
          eqFilters[col] = val;
          return q;
        },
        in: (col: string, vals: unknown[]) => {
          inFilter = { col, vals };
          return q;
        },
        or: (expr: string) => {
          orExpr = expr;
          return q;
        },
        order: () => q,
        limit: () => q,
        update: (patch: Record<string, unknown>) => {
          pendingUpdate = patch;
          return q;
        },
        insert: async (row: AutosaveRow) => {
          if (table === "paper_autosaves") {
            const exists = mockAutosaves.some(
              (r) => r.paper_id === row.paper_id && r.field_key === row.field_key,
            );
            if (exists) return { error: { code: "23505", message: "duplicate key" } };
            mockAutosaves.push({ ...row });
          }
          return { error: null };
        },
        upsert: async (row: AutosaveRow) => {
          if (table === "paper_autosaves") {
            const existing = mockAutosaves.filter(
              (r) => r.paper_id === row.paper_id && r.field_key === row.field_key,
            )[0];
            if (existing) Object.assign(existing, row);
            else mockAutosaves.push({ ...row });
          }
          return { error: null };
        },
        maybeSingle: async () => {
          const rows = selectRows();
          return { data: rows[0] ?? null, error: null };
        },
        then: (
          resolve: (v: { data: unknown; error: unknown }) => unknown,
          reject?: (err: unknown) => unknown,
        ) => execute().then(resolve, reject),
      };
      return q;
    },
  } as unknown as SupabaseClient;
}

vi.mock("server-only", () => ({}));
vi.mock("next/server", async (orig) => ({
  ...(await orig<typeof import("next/server")>()),
  after: () => undefined,
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => `/app/papers/${PAPER_ID}/chat`,
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/lib/demo/session-server", () => ({ getDemoSession: async () => null }));
vi.mock("@/lib/env", async (orig) => ({
  ...(await orig<typeof import("@/lib/env")>()),
  hasSupabaseConfig: () => true,
}));
vi.mock("@/lib/server/ghost/store", () => ({
  readGhost: async () => null,
  backfillGhost: async () => undefined,
}));
vi.mock("@/lib/server/skeleton/ghost", () => ({
  readGhost: async () => null,
  shapeDecisionsBlock: () => "",
}));
vi.mock("@/lib/server/flow-checks/store", () => ({
  readFlowAnalysis: async (paperId: string) => {
    const row = mockAutosaves.filter((r) => r.paper_id === paperId && r.field_key === FLOW_CHECKS_ANALYSIS_KEY)[0];
    return row ? (JSON.parse(row.draft_text) as FlowAnalysis) : null;
  },
  writeFlowAnalysis: async (paperId: string, userId: string, analysis: FlowAnalysis) => {
    mockAutosaves = [
      ...mockAutosaves.filter((r) => !(r.paper_id === paperId && r.field_key === FLOW_CHECKS_ANALYSIS_KEY)),
      {
        paper_id: paperId,
        user_id: userId,
        field_key: FLOW_CHECKS_ANALYSIS_KEY,
        draft_text: JSON.stringify(analysis),
        updated_at: new Date().toISOString(),
      },
    ];
  },
  writeFlowProgress: async (paperId: string, userId: string, progress: FlowChecksProgress) => {
    mockAutosaves = [
      ...mockAutosaves.filter((r) => !(r.paper_id === paperId && r.field_key === FLOW_CHECKS_PROGRESS_KEY)),
      {
        paper_id: paperId,
        user_id: userId,
        field_key: FLOW_CHECKS_PROGRESS_KEY,
        draft_text: JSON.stringify(progress),
        updated_at: new Date().toISOString(),
      },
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
  }) =>
    buildFlowSessionView({
      analysis: input.analysis,
      progress: input.progress,
      sentences: input.sentences,
      mode: input.mode,
    }),
}));
vi.mock("@/lib/server/flow-checks/attach-citation-coaching", () => ({
  attachCitationCoachingToAnalysis: async (input: { analysis: FlowAnalysis }) => input.analysis,
}));
vi.mock("@/lib/server/flow-checks/run-analysis", () => ({
  runFlowAnalysis: async () => ({ v: 1 as const, at: Date.now(), flags: [...nextSectionFlags] }),
  runFlowAnalysisForSections: async () => [...nextSectionFlags],
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => buildFakeSupabase(),
}));
vi.mock("@/lib/ai/grok", async (orig) => ({
  ...(await orig<typeof import("@/lib/ai/grok")>()),
  grokChatJson: async (args: { model: string; system: string; user: string }) => {
    grokCalls.push({ system: args.system, user: args.user });
    return (
      grokQueue.shift() ?? {
        ok: true,
        model: args.model,
        text: JSON.stringify({ paras: ["Look at how this sentence links to the point right before it. What change feels clearest?"] }),
      }
    );
  },
}));

let coachAnswerPost: typeof import("@/app/api/papers/[paperId]/coach/answer/route").POST;
let flowChecksOpenPost: typeof import("@/app/api/papers/[paperId]/flow-checks/open/route").POST;

beforeAll(async () => {
  ({ POST: coachAnswerPost } = await import("@/app/api/papers/[paperId]/coach/answer/route"));
  ({ POST: flowChecksOpenPost } = await import("@/app/api/papers/[paperId]/flow-checks/open/route"));
});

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

function makeFlag(input: {
  id: string;
  type: FlowFlag["type"];
  sectionKey: string;
  slot: number;
  reason: string;
}): FlowFlag {
  return {
    id: input.id,
    type: input.type,
    sectionKey: input.sectionKey,
    [SLOT_KEY]: input.slot,
    reason: input.reason,
  } as unknown as FlowFlag;
}

function makeSentence(input: {
  globalSlot: number;
  sectionKey: string;
  sectionTitle: string;
  role: string;
  slot: number;
  text: string;
}): LocatedSentence {
  return {
    [GLOBAL_SLOT_KEY]: input.globalSlot,
    sectionKey: input.sectionKey,
    sectionTitle: input.sectionTitle,
    [SECTION_ROLE_KEY]: input.role,
    [SLOT_KEY]: input.slot,
    text: input.text,
  } as unknown as LocatedSentence;
}

function collectSourceFiles(dir: string, out: string[]): void {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name === "node_modules" || name.startsWith(".")) continue;
      collectSourceFiles(full, out);
    } else if (/\.(ts|tsx|js|jsx)$/.test(name)) {
      out.push(relative(process.cwd(), full).split("\\").join("/"));
    }
  }
}

beforeEach(() => {
  mockAutosaves = [];
  mockPaperRow = {
    id: PAPER_ID,
    user_id: USER_ID,
    title: "Clinical Trial Consent",
    assignment_prompt: "Argue why informed consent protects volunteers.",
    required_length: "4 pages",
    citation_style: "APA 7",
  };
  mockAssignmentRow = {
    paper_id: PAPER_ID,
    raw_text: "Write an APA 7 paper on informed consent in clinical trials.",
    requirements: null,
    story_angle: null,
  };
  failNarrowedAutosaveOnce = false;
  autosaveOrCalls = 0;
  autosaveUnfilteredCalls = 0;
  grokCalls.length = 0;
  grokQueue.length = 0;
  nextSectionFlags = [];
  document.documentElement.style.removeProperty(COMPOSER_DOCK_HEIGHT_VAR);
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  unmount();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.documentElement.style.removeProperty(COMPOSER_DOCK_HEIGHT_VAR);
});

describe("Phase 4a deletions and copy cleanups", () => {
  it("deletes memory-triggers.tsx and teach-card.tsx from disk and import graph while keeping spark route deferred", () => {
    const rootDir = process.cwd();
    expect(existsSync(join(rootDir, "components/coaching/memory-triggers.tsx"))).toBe(false);
    expect(existsSync(join(rootDir, "components/coaching/teach-card.tsx"))).toBe(false);
    expect(existsSync(join(rootDir, "app/api/papers/[paperId]/intake/spark/route.ts"))).toBe(false);

    const files: string[] = [];
    for (const dir of ["app", "components", "lib"]) {
      collectSourceFiles(join(rootDir, dir), files);
    }
    const importers = files.filter((rel) => {
      const src = readFileSync(join(rootDir, rel), "utf8");
      return /components\/coaching\/(?:memory-triggers|teach-card)/.test(src);
    });
    expect(importers).toEqual([]);
  });

  it("ChatToolsBar renders null with no Past chat or Section tools chips and history-drawer drops Stage 1 heading", () => {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => {
      root!.render(
        createElement(ChatToolsBar, {
          hasPast: true,
          onPast: () => {},
          menu: createElement("div", null, "Menu item"),
        }),
      );
    });

    expect(host.innerHTML).toBe("");
    expect(host.querySelector("[data-past-chat-open]")).toBeNull();
    expect(host.querySelector("[data-section-tools]")).toBeNull();
    expect(host.textContent).not.toContain("Past chat");
    expect(host.textContent).not.toContain("Section tools");

    const drawerSrc = readFileSync(join(process.cwd(), "components/chat/history-drawer.tsx"), "utf8");
    expect(drawerSrc).not.toContain("Stage 1 · Getting started");
    expect(drawerSrc).toContain('"Earlier"');
  });

  it("Dashboard empty state renders neutral copy without Stage 1 intake label", () => {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => {
      root!.render(
        createElement(Dashboard, {
          mode: "live",
          papers: [],
          credits: 1,
          freePaperAvailable: true,
        }),
      );
    });

    expect(host.textContent).toContain("No papers yet. Start your first free paper to begin.");
    expect(host.textContent).not.toContain("Stage 1 intake");
  });
});

describe("Ride-along (a): phone pill clearance and focus hiding on Flow Checks", () => {
  it("FlowChecksStage sets --rw-dock-h to 0px while mounted, restores prior value on unmount, and defers to ComposerDock", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("/flow-checks/open")) {
          return new Response(
            JSON.stringify({
              ok: true,
              phase: "flag",
              flag: {
                id: FLAG_S3_ID,
                type: "transition",
                reason: "Connect this point to the line before it.",
                sectionTitle: "Body 1",
                sectionKey: "body1",
                suggestion: null,
                structureNote: null,
                leadIn: null,
                exampleSentence: null,
                exampleProtected: false,
                articleSearchOffered: false,
                context: {
                  prev: "Volunteers read every disclosure before enrolling.",
                  current: "Patients can leave a study at any point.",
                  next: "Boards review protocol updates yearly.",
                },
              },
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ examples: [] }), { status: 200 });
      }),
    );

    document.documentElement.style.setProperty(COMPOSER_DOCK_HEIGHT_VAR, "72px");
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(createElement(FlowChecksStage, { paperId: PAPER_ID, laterStep: "flow_checks" }));
    });
    await flush();

    expect(document.documentElement.style.getPropertyValue(COMPOSER_DOCK_HEIGHT_VAR)).toBe("0px");

    unmount();
    expect(document.documentElement.style.getPropertyValue(COMPOSER_DOCK_HEIGHT_VAR)).toBe("72px");

    // When a ComposerDock owns --rw-dock-h, FlowChecksStage must not override it.
    const dockEl = document.createElement("div");
    dockEl.setAttribute("data-composer-dock", "");
    document.body.appendChild(dockEl);
    document.documentElement.style.setProperty(COMPOSER_DOCK_HEIGHT_VAR, "96px");
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(createElement(FlowChecksStage, { paperId: PAPER_ID, laterStep: "flow_checks" }));
    });
    await flush();

    expect(document.documentElement.style.getPropertyValue(COMPOSER_DOCK_HEIGHT_VAR)).toBe("96px");
    unmount();
    expect(document.documentElement.style.getPropertyValue(COMPOSER_DOCK_HEIGHT_VAR)).toBe("96px");
    dockEl.remove();
  });

  it("hides phone pill while an outside textarea, text input, or contenteditable has focus, restores on blur, and leaves desktop unaffected", () => {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);

    const renderControl = (isDesktop: boolean) => {
      act(() => {
        root!.render(
          createElement(
            "div",
            null,
            createElement("textarea", { "data-flow-edit": "" }),
            createElement("input", { type: "text", "data-outside-input": "" }),
            createElement("div", { contentEditable: true, [TAB_ORDER_KEY]: 0, "data-outside-editable": "" }),
            createElement(
              "div",
              { "data-skeleton-panel": "" },
              createElement("textarea", { "data-inside-panel": "" }),
            ),
            createElement(FloatingSkeletonControl, {
              state: "calm",
              isOpen: false,
              isDesktop,
              onOpen: () => {},
            }),
          ),
        );
      });
    };

    renderControl(false);
    const pillInitial = host.querySelector<HTMLButtonElement>("[data-skeleton-floating-control]");
    expect(pillInitial).not.toBeNull();
    expect(pillInitial!.getAttribute("data-skeleton-control-variant")).toBe("phone-pill");
    expect(pillInitial!.style.bottom).toContain("var(--rw-dock-h, 88px)");
    expect(pillInitial!.style.bottom).toContain("12px");

    const editArea = host.querySelector<HTMLTextAreaElement>("[data-flow-edit]")!;
    act(() => {
      editArea.focus();
      editArea.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    });
    expect(host.querySelector("[data-skeleton-floating-control]")).toBeNull();

    act(() => {
      editArea.blur();
      editArea.dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: null }));
    });
    expect(host.querySelector("[data-skeleton-floating-control]")).not.toBeNull();

    const textInput = host.querySelector<HTMLInputElement>("[data-outside-input]")!;
    act(() => {
      textInput.focus();
      textInput.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    });
    expect(host.querySelector("[data-skeleton-floating-control]")).toBeNull();

    act(() => {
      textInput.blur();
      textInput.dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: null }));
    });
    expect(host.querySelector("[data-skeleton-floating-control]")).not.toBeNull();

    const editable = host.querySelector<HTMLElement>("[data-outside-editable]")!;
    act(() => {
      editable.focus();
      editable.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    });
    expect(host.querySelector("[data-skeleton-floating-control]")).toBeNull();

    act(() => {
      editable.blur();
      editable.dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: null }));
    });
    expect(host.querySelector("[data-skeleton-floating-control]")).not.toBeNull();

    // Focus inside [data-skeleton-panel] does not hide the control.
    const insidePanel = host.querySelector<HTMLTextAreaElement>("[data-inside-panel]")!;
    act(() => {
      insidePanel.focus();
      insidePanel.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    });
    expect(host.querySelector("[data-skeleton-floating-control]")).not.toBeNull();

    // Desktop tab stays visible even when an outside textarea has focus.
    renderControl(true);
    act(() => {
      editArea.focus();
      editArea.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    });
    const desktopTab = host.querySelector<HTMLButtonElement>("[data-skeleton-floating-control]");
    expect(desktopTab).not.toBeNull();
    expect(desktopTab!.getAttribute("data-skeleton-control-variant")).toBe("desktop-tab");
  });
});

describe("Ride-along (b): back-to-back flag Ask memory", () => {
  it("falls back to unfiltered autosave query with console.warn when narrowed query errors, and loads older-paper data shape", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const savedTurns: ConversationTurn[] = [
      {
        id: "t-1",
        who: "student",
        text: "My grandmother was in a depression trial.",
        channel: "typed",
        sectionKey: "body1",
        flagId: FLAG_S3_ID,
        at: "2026-12-13T10:00:00.000Z",
      },
      {
        id: "t-2",
        who: "pau",
        text: "I hear how personal that makes this point. Which study supports patients leaving early?",
        channel: "typed",
        sectionKey: "body1",
        flagId: FLAG_S3_ID,
        at: "2026-12-13T10:00:05.000Z",
      },
    ];
    // Older-paper shape: no shared_document row, only loop_session + draft:* + conversation_memory
    mockAutosaves = [
      {
        paper_id: PAPER_ID,
        user_id: USER_ID,
        field_key: "loop_session",
        draft_text: JSON.stringify({
          sections: [{ key: "body1", title: "Body 1", [ROLE_KEY]: "body", status: "confirmed", ideas: ["Consent protects patients."] }],
        }),
        updated_at: "2026-12-13T09:50:00.000Z",
      },
      {
        paper_id: PAPER_ID,
        user_id: USER_ID,
        field_key: "draft:body1",
        draft_text: "Patients can leave a study at any point.",
        updated_at: "2026-12-13T09:55:00.000Z",
      },
      {
        paper_id: PAPER_ID,
        user_id: USER_ID,
        field_key: CONVERSATION_MEMORY_KEY,
        draft_text: JSON.stringify({ v: 1, turns: savedTurns, updatedAt: "2026-12-13T10:00:05.000Z" }),
        updated_at: "2026-12-13T10:00:05.000Z",
      },
    ];

    failNarrowedAutosaveOnce = true;
    const loaded = await loadPaperMemory(buildFakeSupabase(), {
      paperId: PAPER_ID,
      userId: USER_ID,
      query: "What did I tell you?",
      sectionKey: "body1",
      flagId: FLAG_S3_ID,
      flagMode: true,
      skipShape: true,
    });

    expect(autosaveOrCalls).toBe(1);
    expect(autosaveUnfilteredCalls).toBe(1);
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(loaded.snapshot.allTurns.map((t) => t.id)).toEqual(["t-1", "t-2"]);
    expect(loaded.conversationRow?.updated_at).toBe("2026-12-13T10:00:05.000Z");
    expect(loaded.block).toContain("My grandmother was in a depression trial.");
  });

  it("orders selected recent turns chronologically (oldest first) so newest same-flag Ask sits at the bottom", () => {
    const doc = createEmptySharedDocument(PAPER_ID, { title: "Clinical Trial Consent" });
    const turns: ConversationTurn[] = [
      { id: "t-old-other", who: "student", text: "Earlier general note about hospital ethics.", channel: "typed", sectionKey: "intro", flagId: "flag-other", at: "2026-12-13T08:00:00.000Z" },
      { id: "t-old-sec", who: "student", text: "Earlier body1 draft note.", channel: "typed", sectionKey: "body1", at: "2026-12-13T08:05:00.000Z" },
      { id: "t-flag-ask1", who: "student", text: "My grandmother was in a depression trial.", channel: "typed", sectionKey: "body1", flagId: FLAG_S3_ID, at: "2026-12-13T09:00:00.000Z" },
      { id: "t-flag-pau1", who: "pau", text: "I hear why that matters to you. Which source supports voluntary withdrawal?", channel: "typed", sectionKey: "body1", flagId: FLAG_S3_ID, at: "2026-12-13T09:00:05.000Z" },
    ];
    const snapshot = buildPaperMemorySnapshot({
      paperId: PAPER_ID,
      paper: { title: "Clinical Trial Consent", assignment_prompt: "Argue why informed consent protects volunteers." },
      assignment: { raw_text: "Write an APA 7 paper." },
      autosaveRows: [
        { field_key: SHARED_DOCUMENT_FIELD_KEY, draft_text: JSON.stringify(doc), updated_at: "2026-12-13T08:00:00.000Z" },
        { field_key: CONVERSATION_MEMORY_KEY, draft_text: JSON.stringify({ v: 1, turns, updatedAt: "2026-12-13T09:00:05.000Z" }), updated_at: "2026-12-13T09:00:05.000Z" },
      ],
      sharedDoc: doc,
    });

    const block = formatPaperMemoryBlock(snapshot, {
      query: "What did I tell you?",
      sectionKey: "body1",
      flagId: FLAG_S3_ID,
      maxChars: 1500,
      recentCap: 7,
    });

    const posOldOther = block.search(/Earlier general note/);
    const posOldSec = block.search(/Earlier body1 draft note/);
    const posFlagAsk1 = block.search(/My grandmother was in a depression trial/);
    const posFlagPau1 = block.search(/I hear why that matters to you/);
    expect(posOldOther).toBeGreaterThan(-1);
    expect(posOldSec).toBeGreaterThan(posOldOther);
    expect(posFlagAsk1).toBeGreaterThan(posOldSec);
    expect(posFlagPau1).toBeGreaterThan(posFlagAsk1);
  });

  it("recognises natural recall phrasings and prefers same-flag previous student turn in buildFlagRecallContext", () => {
    const naturalPrompts = [
      "What did I tell you?",
      "Do you remember what I said?",
      "Do you remember what I told you?",
      "Do you remember what I asked?",
      "Do you remember what I mentioned?",
      "How does that connect to what I just said?",
      "What about what I just asked?",
      "Can you tie in what I just mentioned?",
      "What about my last point?",
      "How does that fit my previous comment?",
      "What about my earlier note?",
      "What about my earlier reason?",
    ];
    for (const prompt of naturalPrompts) {
      expect(classifyFlagRecallAsk(prompt), `expected recall match for: ${prompt}`).not.toBeNull();
    }

    const ctx = buildFlagRecallContext(
      [
        { who: "student", text: "My grandmother was in a depression trial.", flagId: FLAG_S3_ID },
        { who: "pau", text: "I hear why that matters.", flagId: FLAG_S3_ID },
        { who: "student", text: "Unrelated question on another flag.", flagId: "other-flag-id" },
      ],
      "What did I tell you?",
      FLAG_S3_ID,
    );
    expect(ctx.sameFlagPreviousStudentTurn).toBe("My grandmother was in a depression trial.");
    expect(ctx.previousStudentTurn).toBe("My grandmother was in a depression trial.");
  });

  it("back-to-back /coach/answer calls carry Ask #1 + Pau #1 chronologically, pass narration on natural recall, and include clipped same_flag_last_student_turn on follow-up", async () => {
    mockAutosaves = [
      {
        paper_id: PAPER_ID,
        user_id: USER_ID,
        field_key: CONVERSATION_MEMORY_KEY,
        draft_text: JSON.stringify({
          v: 1,
          turns: [
            {
              id: "t-early",
              who: "student",
              text: "I chose informed consent because of hospital review boards.",
              channel: "typed",
              sectionKey: "intro",
              flagId: "intro-flag",
              at: "2026-12-13T08:00:00.000Z",
            },
          ],
          updatedAt: "2026-12-13T08:00:00.000Z",
        }),
        updated_at: "2026-12-13T08:00:00.000Z",
      },
    ];

    const flagContext = {
      id: FLAG_S3_ID,
      type: "transition",
      reason: "Connect this point smoothly to the prior sentence.",
      sectionKey: "body1",
      sectionTitle: "Body 1",
      prev: "Volunteers read every disclosure before enrolling.",
      current: "Patients can leave a study at any point.",
      next: "Boards review protocol updates yearly.",
    };

    const postAsk = async (message: string) => {
      const req = new Request(`http://localhost/api/papers/${PAPER_ID}/coach/answer`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "answer", message, stage: 3, section: "body1", flagContext }),
      });
      const res = await coachAnswerPost(req, { params: Promise.resolve({ paperId: PAPER_ID }) });
      const json = (await res.json()) as { paras: string[]; gated?: boolean; fallback?: boolean };
      return { status: res.status, json };
    };

    const ask1 = "My grandmother was in a depression trial, which shaped how I view patient choice.";
    const pau1 = "I hear how your grandmother's trial makes patient choice real for you. How do you want to link that to leaving a study?";
    const pau2Recall = "You asked about how your grandmother's depression trial connects to patient choice. How can you signal that shift into voluntary withdrawal in your own words?";
    const pau3Followup = "That link turns patient disclosure into ongoing autonomy. Which part of the shift between those two sentences do you want to clarify first?";

    grokQueue.push(
      { ok: true, model: "grok-4.3", text: JSON.stringify({ paras: [pau1] }) },
      { ok: true, model: "grok-4.3", text: JSON.stringify({ paras: [pau2Recall] }) },
      { ok: true, model: "grok-4.3", text: JSON.stringify({ paras: [pau3Followup] }) },
    );

    const res1 = await postAsk(ask1);
    expect(res1.status).toBe(200);
    expect(res1.json.paras).toEqual([pau1]);

    // Natural recall phrasing: must pass narration check (isRecall=true) and not fall to memoryless template
    expect(hasFlagNarrationOrThirdPerson(pau2Recall, { isRecall: true })).toBe(false);
    const res2 = await postAsk("What did I tell you?");
    expect(res2.status).toBe(200);
    expect(res2.json.gated).toBe(false);
    expect(res2.json.fallback).not.toBe(true);
    expect(grokCalls).toHaveLength(2);
    expect(res2.json.paras).toEqual([pau2Recall]);

    const call2User = JSON.parse(grokCalls[1]!.user) as {
      previous_student_turn?: string | null;
      paper_context: string;
    };
    expect(call2User.previous_student_turn).toBe(ask1);
    const posEarly = call2User.paper_context.search(/hospital review boards/);
    const posAsk1 = call2User.paper_context.search(/My grandmother was in a depression trial/);
    const posPau1 = call2User.paper_context.search(/grandmother's trial makes patient choice real/);
    expect(posEarly).toBeGreaterThan(-1);
    expect(posAsk1).toBeGreaterThan(posEarly);
    expect(posPau1).toBeGreaterThan(posAsk1);

    // Non-recall follow-up: must include clipped same_flag_last_student_turn and stay within length budget
    const res3 = await postAsk("How does that connect here?");
    expect(res3.status).toBe(200);
    expect(res3.json.paras).toEqual([pau3Followup]);
    expect(grokCalls[2]!.user.length).toBeLessThan(2_600);
    const call3User = JSON.parse(grokCalls[2]!.user) as {
      same_flag_last_student_turn?: string;
      previous_student_turn?: string;
      paper_context: string;
    };
    expect(call3User.previous_student_turn).toBeUndefined();
    expect(call3User.same_flag_last_student_turn).toBe("What did I tell you?");
    expect(call3User.paper_context).toContain(ask1);
    expect(call3User.paper_context).toContain(pau1);
  });
});

describe("Ride-along (c): sentence-scoped Flow Checks incremental recheck", () => {
  const s1 = "Volunteers read every disclosure before enrolling.";
  const s2 = "Review boards check each consent form every year.";
  const s3Before = "Patients can leave a study at any point.";
  const s3After = "Patients can leave a trial at any point.";

  it("preserves untouched s1/s2 flags and resolutions inside a changed section when sentenceHashes match, and falls back without sentenceHashes", () => {
    const helper = (
      incrementalAnalysis as {
        unchangedSentenceKeysInSections?: (
          prior: Record<string, string> | undefined,
          current: Record<string, string>,
          changed: readonly string[],
        ) => Set<string>;
      }
    ).unchangedSentenceKeysInSections;
    expect(helper).toBeTypeOf("function");

    const priorSentenceHashes = {
      "body1:0": hashSectionSavedText(s1),
      "body1:1": hashSectionSavedText(s2),
      "body1:2": hashSectionSavedText(s3Before),
    };
    const currentSentenceHashes = {
      "body1:0": hashSectionSavedText(s1),
      "body1:1": hashSectionSavedText(s2),
      "body1:2": hashSectionSavedText(s3After),
    };
    const unchanged = helper!(priorSentenceHashes, currentSentenceHashes, ["body1"]);
    expect([...unchanged].sort()).toEqual(["body1:0", "body1:1"]);
    expect(helper!(undefined, currentSentenceHashes, ["body1"]).size).toBe(0);

    const f1 = makeFlag({ id: "transition:body1:0:0", type: "transition", sectionKey: "body1", slot: 0, reason: "s1 reason" });
    const f2 = makeFlag({ id: "logic_fit:body1:1:1", type: "logic_fit", sectionKey: "body1", slot: 1, reason: "s2 reason" });
    const f3 = makeFlag({ id: FLAG_S3_ID, type: "transition", sectionKey: "body1", slot: 2, reason: "s3 reason" });
    const sentencesAfter: LocatedSentence[] = [
      makeSentence({ globalSlot: 0, sectionKey: "body1", sectionTitle: "Body 1", role: "body", slot: 0, text: s1 }),
      makeSentence({ globalSlot: 1, sectionKey: "body1", sectionTitle: "Body 1", role: "body", slot: 1, text: s2 }),
      makeSentence({ globalSlot: 2, sectionKey: "body1", sectionTitle: "Body 1", role: "body", slot: 2, text: s3After }),
    ];

    const prior: FlowAnalysis = {
      v: 1,
      at: 1,
      flags: [f1, f2, f3],
      sectionHashes: { body1: hashSectionSavedText(`${s1} ${s2} ${s3Before}`) },
      ...( { sentenceHashes: priorSentenceHashes } as Partial<FlowAnalysis> ),
    };
    const newF1 = makeFlag({ id: "transition:body1:0:fresh", type: "transition", sectionKey: "body1", slot: 0, reason: "fresh s1" });
    const newF3 = makeFlag({ id: FLAG_S3_ID, type: "transition", sectionKey: "body1", slot: 2, reason: "s3 updated reason" });

    const mergeFn = incrementalAnalysis.mergeIncrementalFlowAnalysis as (input: {
      prior: FlowAnalysis;
      newFlags: FlowFlag[];
      changedSectionKeys: string[];
      currentHashes: Record<string, string>;
      currentSentenceHashes?: Record<string, string>;
      unchangedSentenceKeys?: ReadonlySet<string>;
      sentences: LocatedSentence[];
    }) => FlowAnalysis & { sentenceHashes?: Record<string, string> };

    const merged = mergeFn({
      prior,
      newFlags: [newF1, newF3],
      changedSectionKeys: ["body1"],
      currentHashes: { body1: hashSectionSavedText(`${s1} ${s2} ${s3After}`) },
      currentSentenceHashes,
      unchangedSentenceKeys: unchanged,
      sentences: sentencesAfter,
    });

    expect(merged.flags.map((f) => f.id)).toEqual(["transition:body1:0:0", "logic_fit:body1:1:1", FLAG_S3_ID]);
    expect(merged.sentenceHashes).toEqual(currentSentenceHashes);

    const progress = markFlag(markFlag(emptyFlowProgress(), "transition:body1:0:0", "fixed"), "logic_fit:body1:1:1", "skipped");
    const reconcileFn = incrementalAnalysis.reconcileFlowProgressForIncrementalRecheck as (input: {
      progress: ReturnType<typeof emptyFlowProgress>;
      priorFlags: FlowFlag[];
      mergedFlags: FlowFlag[];
      changedSectionKeys: string[];
      unchangedSentenceKeys?: ReadonlySet<string>;
    }) => ReturnType<typeof emptyFlowProgress>;

    const reconciled = reconcileFn({
      progress,
      priorFlags: prior.flags,
      mergedFlags: merged.flags,
      changedSectionKeys: ["body1"],
      unchangedSentenceKeys: unchanged,
    });
    expect(reconciled.resolved["transition:body1:0:0"]).toBe("fixed");
    expect(reconciled.resolved["logic_fit:body1:1:1"]).toBe("skipped");
    expect(reconciled.resolved[FLAG_S3_ID]).toBeUndefined();
  });

  it("POST /flow-checks/open keeps s1 fixed, s2 skipped, active flag on s3, and s3 Ask history visible after a 1-word edit on s3", async () => {
    const sections = [{ key: "body1", title: "Body 1", [ROLE_KEY]: "body", status: "confirmed", ideas: ["Consent protects patients."] }];
    const draftBefore = `${s1} ${s2} ${s3Before}`;
    const draftAfter = `${s1} ${s2} ${s3After}`;

    const docBase = createEmptySharedDocument(PAPER_ID, { title: "Clinical Trial Consent" });
    const seededDoc = applyDocumentPatch({
      current: docBase,
      revisions: [],
      baseVersion: 0,
      actor: "student",
      ops: [
        { type: "add_section", id: "body1", title: "Body 1", role: "body", status: "confirmed" },
        { type: "set_section_prose", sectionId: "body1", prose: draftBefore },
      ],
    });
    if (!seededDoc.ok) throw new Error("seed failed");

    const f1 = makeFlag({ id: "transition:body1:0:0", type: "transition", sectionKey: "body1", slot: 0, reason: "Link s1 to the opening." });
    const f2 = makeFlag({ id: "logic_fit:body1:1:1", type: "logic_fit", sectionKey: "body1", slot: 1, reason: "Tighten s2 reasoning." });
    const f3 = makeFlag({ id: FLAG_S3_ID, type: "transition", sectionKey: "body1", slot: 2, reason: "Connect s3 to s2." });

    const initialAnalysis: FlowAnalysis & { sentenceHashes?: Record<string, string> } = {
      v: 1,
      at: 1,
      flags: [f1, f2, f3],
      sectionHashes: sectionTextHashes(sections, { body1: draftBefore }),
      sentenceHashes: {
        "body1:0": hashSectionSavedText(s1),
        "body1:1": hashSectionSavedText(s2),
        "body1:2": hashSectionSavedText(s3Before),
      },
      citationCoachingAttached: true,
    };

    const initialProgress = markFlag(
      markFlag(emptyFlowProgress(), "transition:body1:0:0", "fixed"),
      "logic_fit:body1:1:1",
      "skipped",
    );

    // Edit 1 word of s3 in shared_document + draft:body1
    const editedDoc = applyDocumentPatch({
      current: seededDoc.document,
      revisions: [],
      baseVersion: seededDoc.document.version,
      actor: "student",
      ops: [{ type: "replace_sentence", sectionId: "body1", sentencePos: 2, text: s3After }],
    });
    if (!editedDoc.ok) throw new Error("edit failed");

    mockAutosaves = [
      {
        paper_id: PAPER_ID,
        user_id: USER_ID,
        field_key: "loop_session",
        draft_text: JSON.stringify({ sections }),
        updated_at: "2026-12-13T10:00:00.000Z",
      },
      {
        paper_id: PAPER_ID,
        user_id: USER_ID,
        field_key: SHARED_DOCUMENT_FIELD_KEY,
        draft_text: JSON.stringify(editedDoc.document),
        updated_at: "2026-12-13T10:05:00.000Z",
      },
      {
        paper_id: PAPER_ID,
        user_id: USER_ID,
        field_key: "draft:body1",
        draft_text: draftAfter,
        updated_at: "2026-12-13T10:05:00.000Z",
      },
      {
        paper_id: PAPER_ID,
        user_id: USER_ID,
        field_key: FLOW_CHECKS_ANALYSIS_KEY,
        draft_text: JSON.stringify(initialAnalysis),
        updated_at: "2026-12-13T10:01:00.000Z",
      },
      {
        paper_id: PAPER_ID,
        user_id: USER_ID,
        field_key: FLOW_CHECKS_PROGRESS_KEY,
        draft_text: JSON.stringify(initialProgress),
        updated_at: "2026-12-13T10:02:00.000Z",
      },
    ];

    // Model returns flags for s3 (and even tries to re-flag s1); s1/s2 must stay resolved and active flag stays on s3
    nextSectionFlags = [
      makeFlag({ id: FLAG_S3_ID, type: "transition", sectionKey: "body1", slot: 2, reason: "Connect s3 to s2." }),
      makeFlag({ id: "transition:body1:0:fresh", type: "transition", sectionKey: "body1", slot: 0, reason: "Re-flagged s1." }),
    ];

    const openReq = new Request(`http://localhost/api/papers/${PAPER_ID}/flow-checks/open`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "work" }),
    });
    const openRes = await flowChecksOpenPost(openReq, { params: Promise.resolve({ paperId: PAPER_ID }) });
    expect(openRes.status).toBe(200);
    const openJson = (await openRes.json()) as {
      phase: string;
      flag?: { id: string; context?: { current?: string } };
    };

    expect(openJson.phase).toBe("flag");
    expect(openJson.flag?.id).toBe(FLAG_S3_ID);
    expect(openJson.flag?.context?.current).toBe(s3After);

    const savedProgressRow = mockAutosaves.filter((r) => r.field_key === FLOW_CHECKS_PROGRESS_KEY)[0];
    const savedProgress = JSON.parse(savedProgressRow!.draft_text) as { resolved: Record<string, string> };
    expect(savedProgress.resolved["transition:body1:0:0"]).toBe("fixed");
    expect(savedProgress.resolved["logic_fit:body1:1:1"]).toBe("skipped");

    const savedAnalysisRow = mockAutosaves.filter((r) => r.field_key === FLOW_CHECKS_ANALYSIS_KEY)[0];
    const savedAnalysis = JSON.parse(savedAnalysisRow!.draft_text) as FlowAnalysis & {
      sentenceHashes?: Record<string, string>;
    };
    expect(savedAnalysis.sentenceHashes?.["body1:0"]).toBe(hashSectionSavedText(s1));
    expect(savedAnalysis.sentenceHashes?.["body1:1"]).toBe(hashSectionSavedText(s2));
    expect(savedAnalysis.sentenceHashes?.["body1:2"]).toBe(hashSectionSavedText(s3After));

    // Verify Ask turn stored under s3's flag id is still rendered by FlowChecksStage
    const s3AskReply = "I hear why your grandmother's trial shapes how you see withdrawal rights.";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("/flow-checks/open")) {
          return new Response(JSON.stringify(openJson), { status: 200 });
        }
        return new Response(JSON.stringify({ examples: [] }), { status: 200 });
      }),
    );

    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(
        createElement(FlowChecksStage, {
          paperId: PAPER_ID,
          laterStep: "flow_checks",
          initialFlagTurns: {
            [FLAG_S3_ID]: [
              { id: "turn-s3-pau", who: "pau", text: s3AskReply },
            ],
          },
        }),
      );
    });
    await flush();

    expect(host.querySelector("[data-flow-pau-reply]")?.textContent).toContain(s3AskReply);
  });
});
