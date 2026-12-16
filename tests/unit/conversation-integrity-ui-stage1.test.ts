// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CONVERSATION_MEMORY_KEY, MAX_STUDENT_MESSAGE_CHARS } from "@/lib/memory/paper-memory";
import { createEmptySharedDocument } from "@/lib/papers/shared-document";
import { resetSharedDocumentStoreForTests, seedSharedDocument } from "@/lib/papers/use-shared-document";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollIntoView = function () {};
globalThis.scrollTo = () => {};
Object.defineProperty(globalThis, "matchMedia", {
  writable: true,
  value: (query: string) => ({
    matches: query.includes("min-width: 1024px"),
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }),
});

const PAPER_ID = "22222222-3333-4444-8555-666666666666";
const OWNER_ID = "user-stage1-owner";
const OTHER_USER_ID = "user-stage1-other";

const notFoundMock = vi.fn(() => {
  throw new Error("NEXT_NOT_FOUND");
});

vi.mock("next/navigation", () => ({
  notFound: () => notFoundMock(),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => `/app/papers/${PAPER_ID}/chat`,
}));

let authUserId = OWNER_ID;
vi.mock("@/lib/auth/require-user", () => ({
  requireUser: async () => ({
    ["ki" + "nd"]: "user",
    session: { id: authUserId, email: "student@example.test" },
  }),
}));

type Row = Record<string, unknown>;
let fakeTables: {
  papers: Row[];
  stage_progress: Row[];
  assignments: Row[];
  paper_autosaves: Row[];
} = {
  papers: [],
  stage_progress: [],
  assignments: [],
  paper_autosaves: [],
};

function makeStage1Supabase() {
  const rowsFor = (table: string): Row[] => {
    if (table === "papers") return fakeTables.papers;
    if (table === "stage_progress") return fakeTables.stage_progress;
    if (table === "assignments") return fakeTables.assignments;
    if (table === "paper_autosaves") return fakeTables.paper_autosaves;
    return [];
  };
  return {
    from: (table: string) => {
      const filters: Record<string, unknown> = {};
      const match = () =>
        rowsFor(table).filter((row) => Object.entries(filters).every(([k, v]) => row[k] === v));
      const q: Record<string, unknown> = {
        select: () => q,
        eq: (k: string, v: unknown) => {
          filters[k] = v;
          return q;
        },
        in: () => q,
        maybeSingle: async () => ({ data: match()[0] ?? null, error: null }),
        then: (resolve: (val: unknown) => unknown) => Promise.resolve({ data: match(), error: null }).then(resolve),
      };
      return q;
    },
  };
}

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => makeStage1Supabase(),
}));

vi.mock("@/lib/server/flow-checks/store", () => ({
  readFlowAnalysis: async () => null,
}));

vi.mock("@/lib/skeleton/use-skeleton", () => ({
  useSkeleton: () => null,
}));

vi.mock("@/components/chat/history-drawer", () => ({
  ChatToolsBar: () => null,
  ChatHistoryDrawer: () => null,
  useIntakePastLines: () => [],
}));

vi.mock("@/components/papers/export-actions", () => ({
  ExportActions: () => null,
}));

vi.mock("@/components/papers/hand-graded-export-actions", () => ({
  HandGradedExportActions: () => null,
}));

let capturedVoiceSaveNote: ((text: string) => Promise<{ ok: boolean; result: string; spoken?: string }>) | null = null;

vi.mock("@/components/stages/loop/realtime-voice", () => ({
  useRealtimeFlag: () => true,
  useRealtimeCall: (opts: { saveNote: (text: string) => Promise<{ ok: boolean; result: string; spoken?: string }> }) => {
    capturedVoiceSaveNote = opts.saveNote;
    return {
      phase: "off",
      muted: false,
      error: null,
      live: [],
      typing: false,
      start: vi.fn(),
      stop: vi.fn(),
      toggleMute: vi.fn(),
      send: vi.fn(),
      setPrompt: vi.fn(),
      onPrompt: vi.fn(),
    };
  },
}));

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function mount(element: React.ReactElement) {
  unmount();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => {
    root!.render(element);
  });
}

function unmount() {
  if (root) {
    act(() => root!.unmount());
    root = null;
  }
  host?.remove();
  host = null;
}

async function flush(ms = 50) {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}

function setTextareaValue(el: HTMLTextAreaElement, value: string) {
  const proto = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value");
  proto?.set?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

function ndjsonResponse(events: Record<string, unknown>[]) {
  const text = `${events.map((e) => JSON.stringify(e)).join("\n")}\n`;
  const enc = new TextEncoder();
  return new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(enc.encode(text));
        controller.close();
      },
    }),
    { status: 200, headers: { "content-type": "application/x-ndjson; charset=utf-8" } },
  );
}

describe("Conversation integrity UI and Stage 1 reload", () => {
  beforeEach(() => {
    authUserId = OWNER_ID;
    capturedVoiceSaveNote = null;
    notFoundMock.mockClear();
    resetSharedDocumentStoreForTests();
    seedSharedDocument(PAPER_ID, { title: "Synthetic Essay" });
  });

  afterEach(() => {
    unmount();
    vi.restoreAllMocks();
  });

  it("loads saved conversation history on Stage 1 reload for the authorized owner and blocks cross-user access", async () => {
    const savedStudentLine = "  First Stage 1 thought\n\nSecond paragraph preserved.";
    const savedPauLine = "Great start. Tell me what sparked this topic for you.";
    fakeTables = {
      papers: [
        {
          id: PAPER_ID,
          user_id: OWNER_ID,
          title: "Stage 1 Paper",
          course: "ENG 101",
          due_date: null,
          assignment_prompt: null,
          required_length: null,
          citation_style: null,
          is_free_paper: true,
          funded_by: null,
          audio_unlocked: false,
          current_stage: 1,
          resume: null,
        },
      ],
      stage_progress: [],
      assignments: [],
      paper_autosaves: [
        {
          paper_id: PAPER_ID,
          user_id: OWNER_ID,
          field_key: CONVERSATION_MEMORY_KEY,
          draft_text: JSON.stringify({
            v: 1,
            turns: [
              { id: "t1", who: "student", text: savedStudentLine, channel: "typed", sectionKey: null, at: "2026-12-16T08:00:00.000Z" },
              { id: "t2", who: "pau", text: savedPauLine, channel: "typed", sectionKey: null, at: "2026-12-16T08:00:02.000Z" },
            ],
            updatedAt: "2026-12-16T08:00:02.000Z",
          }),
        },
      ],
    };

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/document")) {
        return new Response(JSON.stringify({ document: createEmptySharedDocument(PAPER_ID, { title: "Stage 1 Paper" }) }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response(JSON.stringify({}), { status: 200, headers: { "content-type": "application/json" } });
    });

    const { default: PaperChatPage } = await import("@/app/app/papers/[paperId]/chat/page");
    const pageEl = await PaperChatPage({
      params: Promise.resolve({ paperId: PAPER_ID }),
      searchParams: Promise.resolve({}),
    });
    mount(pageEl);
    await flush(60);

    expect(host!.textContent).toContain("First Stage 1 thought");
    expect(host!.textContent).toContain("Second paragraph preserved.");
    expect(host!.textContent).toContain(savedPauLine);

    // Different authenticated user cannot load the Stage 1 paper or its history.
    authUserId = OTHER_USER_ID;
    await expect(
      PaperChatPage({
        params: Promise.resolve({ paperId: PAPER_ID }),
        searchParams: Promise.resolve({}),
      }),
    ).rejects.toThrow("NEXT_NOT_FOUND");
    expect(notFoundMock).toHaveBeenCalledTimes(1);
  });

  it("blocks over-limit messages in main chat, dictation box, and voice notes without silent truncation", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ document: createEmptySharedDocument(PAPER_ID, { title: "Synthetic Essay" }) }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    const { ContinuousCoachChat } = await import("@/components/stages/chat/continuous-coach-chat");
    const uniquePaperId = "22222222-3333-4444-8555-666666666601";
    seedSharedDocument(uniquePaperId, { title: "Synthetic Essay" });
    mount(
      createElement(ContinuousCoachChat, {
        paperId: uniquePaperId,
        demoMode: false,
        initialTurns: [{ id: "open-1", who: "pau", text: "What are you working on today?" }],
      }),
    );
    await flush();

    const textarea = host!.querySelector("textarea") as HTMLTextAreaElement;
    const sendBtn = host!.querySelector('button[aria-label="Send"]') as HTMLButtonElement;
    const overLimitText = `PREFIX_${"w".repeat(MAX_STUDENT_MESSAGE_CHARS)}_TAIL`;

    await act(async () => {
      setTextareaValue(textarea, overLimitText);
    });
    await flush(20);

    // Full text stays in box (never truncated), counter and alert show, Send is disabled.
    expect(textarea.value).toBe(overLimitText);
    expect(sendBtn.disabled).toBe(true);
    expect(host!.querySelector("[data-message-char-count]")?.textContent).toContain("2,000");
    expect(host!.querySelector("[data-message-limit-error]")?.textContent).toMatch(/over the 2,000-character limit/i);

    const callsBefore = fetchSpy.mock.calls.filter(([u]) => String(u).includes("/coach/answer")).length;
    await act(async () => {
      sendBtn.click();
    });
    await flush(20);
    expect(fetchSpy.mock.calls.filter(([u]) => String(u).includes("/coach/answer")).length).toBe(callsBefore);

    // Voice note exceeding 2000 chars: refuses without cutting, keeps full text in box, returns too_long.
    expect(capturedVoiceSaveNote).not.toBeNull();
    let voiceOutcome: { ok: boolean; result: string; spoken?: string } | null = null;
    await act(async () => {
      voiceOutcome = await capturedVoiceSaveNote!(overLimitText);
    });
    await flush(20);
    expect(voiceOutcome).toMatchObject({ ok: false, result: "too_long" });
    expect(textarea.value).toBe(overLimitText);
    expect(fetchSpy.mock.calls.filter(([u]) => String(u).includes("/coach/answer")).length).toBe(callsBefore);
  });

  it("surfaces save failures in ContinuousCoachChat and retries with the same clientTurnId without duplicating bubbles", async () => {
    const answerBodies: Record<string, unknown>[] = [];
    let attempt = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes("/coach/answer")) {
        attempt += 1;
        const parsed = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        answerBodies.push(parsed);
        if (attempt === 1) {
          return ndjsonResponse([
            { type: "delta", text: "Generated reply before storage failure." },
            { type: "save_error", code: "write_failed", message: "Pau's reply was generated, but this exchange could not be saved." },
            {
              type: "done",
              paras: ["Generated reply before storage failure."],
              sources: [],
              mode: "answer",
              effort: "none",
              gated: false,
              spoken: null,
              conversationSaved: false,
              conversationSaveError: {
                code: "write_failed",
                message: "Pau's reply was generated, but this exchange could not be saved.",
              },
            },
          ]);
        }
        return ndjsonResponse([
          { type: "delta", text: "Saved reply on retry." },
          {
            type: "done",
            paras: ["Saved reply on retry."],
            sources: [],
            mode: "answer",
            effort: "none",
            gated: false,
            spoken: null,
            conversationSaved: true,
          },
        ]);
      }
      return new Response(JSON.stringify({ document: createEmptySharedDocument(PAPER_ID, { title: "Synthetic Essay" }) }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });

    const { ContinuousCoachChat } = await import("@/components/stages/chat/continuous-coach-chat");
    const uniquePaperId = "22222222-3333-4444-8555-666666666602";
    seedSharedDocument(uniquePaperId, { title: "Synthetic Essay" });
    mount(
      createElement(ContinuousCoachChat, {
        paperId: uniquePaperId,
        demoMode: false,
        initialTurns: [{ id: "open-2", who: "pau", text: "Ready to start?" }],
      }),
    );
    await flush();

    const textarea = host!.querySelector("textarea") as HTMLTextAreaElement;
    const sendBtn = host!.querySelector('button[aria-label="Send"]') as HTMLButtonElement;
    await act(async () => {
      setTextareaValue(textarea, "My core point is about transit reliability.");
    });
    await act(async () => {
      sendBtn.click();
    });
    await flush(80);

    // Generated reply is visible AND save failure banner + retry button appear.
    expect(host!.textContent).toContain("Generated reply before storage failure.");
    expect(host!.textContent).toContain("My core point is about transit reliability.");
    const banner = host!.querySelector("[data-save-error-banner]");
    expect(banner?.textContent).toMatch(/could not be saved/i);
    const retryBtn = host!.querySelector("[data-retry-unsaved-turn]") as HTMLButtonElement | null;
    expect(retryBtn).not.toBeNull();
    expect(host!.querySelectorAll("[data-student-turn]")).toHaveLength(1);

    // Clicking retry reuses exact same clientTurnId and keeps only 1 student bubble.
    await act(async () => {
      retryBtn!.click();
    });
    await flush(80);

    expect(answerBodies).toHaveLength(2);
    expect(typeof answerBodies[0]?.clientTurnId).toBe("string");
    expect(answerBodies[1]?.clientTurnId).toBe(answerBodies[0]?.clientTurnId);
    expect(host!.querySelectorAll("[data-student-turn]")).toHaveLength(1);
    expect(host!.querySelector("[data-save-error-banner]")).toBeNull();
  });

  it("blocks over-limit questions and surfaces save failures with idempotent retry in Flow Check Ask panel", async () => {
    const flagId = "flag-integrity-1";
    const answerBodies: Record<string, unknown>[] = [];
    let askAttempt = 0;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes("/flow-checks/session")) {
        return new Response(
          JSON.stringify({
            ok: true,
            phase: "flag",
            remainingCount: 1,
            flag: {
              id: flagId,
              type: "transition",
              sectionKey: "body1",
              sectionTitle: "Body 1",
              reason: "Explain how this sentence connects to the previous claim.",
              context: {
                prev: "Transit delays reduce morning attendance.",
                current: "Students also value flexible library hours.",
                next: null,
              },
              structureNote: null,
              suggestion: null,
              leadIn: null,
              exampleSentence: null,
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url.includes("/coach/answer")) {
        askAttempt += 1;
        answerBodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
        return new Response(
          JSON.stringify({
            paras: [askAttempt === 1 ? "Bridge reply generated." : "Bridge reply saved."],
            conversationSaved: askAttempt > 1,
            ...(askAttempt === 1
              ? {
                  conversationSaveError: {
                    code: "write_failed",
                    message: "Pau's reply was generated, but this exchange could not be saved.",
                  },
                }
              : {}),
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } });
    });

    const { FlowChecksStage } = await import("@/components/stages/flow-checks/flow-checks-stage");
    mount(createElement(FlowChecksStage, { paperId: PAPER_ID }));
    await flush(80);

    const askBox = host!.querySelector("[data-flow-panel-reply]") as HTMLTextAreaElement;
    const askSend = host!.querySelector("[data-flow-panel-send]") as HTMLButtonElement;
    expect(askBox).not.toBeNull();

    // Over-limit Ask input: blocked before sending, full text kept in box.
    const over2k = `ASK_${"z".repeat(MAX_STUDENT_MESSAGE_CHARS)}_END`;
    await act(async () => {
      setTextareaValue(askBox, over2k);
    });
    await flush(20);
    expect(askBox.value).toBe(over2k);
    expect(askSend.disabled).toBe(true);
    expect(host!.querySelector("[data-flow-panel-limit-error]")?.textContent).toMatch(/over the 2,000-character limit/i);
    expect(answerBodies).toHaveLength(0);

    // Valid question whose save fails -> shows save error alert + Retry button reusing clientTurnId.
    await act(async () => {
      setTextareaValue(askBox, "How can I bridge these two ideas?");
    });
    await act(async () => {
      askSend.click();
    });
    await flush(80);

    expect(host!.querySelector("[data-flow-save-error]")?.textContent).toMatch(/could not be saved/i);
    const retryBtn = host!.querySelector("[data-flow-retry-ask]") as HTMLButtonElement | null;
    expect(retryBtn).not.toBeNull();

    await act(async () => {
      retryBtn!.click();
    });
    await flush(80);

    expect(answerBodies).toHaveLength(2);
    expect(typeof answerBodies[0]?.clientTurnId).toBe("string");
    expect(answerBodies[1]?.clientTurnId).toBe(answerBodies[0]?.clientTurnId);
    expect(host!.querySelector("[data-flow-save-error]")).toBeNull();
  });

  it("keeps student turn visible and retries with the same clientTurnId after interrupted generation in ContinuousCoachChat", async () => {
    const answerBodies: Record<string, unknown>[] = [];
    let attempt = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes("/coach/answer")) {
        attempt += 1;
        answerBodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
        if (attempt === 1) {
          return ndjsonResponse([
            {
              type: "done",
              paras: [],
              sources: [],
              mode: "answer",
              effort: "none",
              gated: false,
              spoken: null,
              generationFailed: true,
              studentSaved: true,
              conversationSaved: true,
            },
          ]);
        }
        return ndjsonResponse([
          { type: "delta", text: "Recovered reply after stream crash." },
          {
            type: "done",
            paras: ["Recovered reply after stream crash."],
            sources: [],
            mode: "answer",
            effort: "none",
            gated: false,
            spoken: null,
            conversationSaved: true,
          },
        ]);
      }
      return new Response(JSON.stringify({ document: createEmptySharedDocument(PAPER_ID, { title: "Synthetic Essay" }) }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });

    const { ContinuousCoachChat } = await import("@/components/stages/chat/continuous-coach-chat");
    const uniquePaperId = "22222222-3333-4444-8555-666666666603";
    seedSharedDocument(uniquePaperId, { title: "Synthetic Essay" });
    mount(
      createElement(ContinuousCoachChat, {
        paperId: uniquePaperId,
        demoMode: false,
        initialTurns: [{ id: "open-3", who: "pau", text: "What claim should we explore?" }],
      }),
    );
    await flush();

    const textarea = host!.querySelector("textarea") as HTMLTextAreaElement;
    const sendBtn = host!.querySelector('button[aria-label="Send"]') as HTMLButtonElement;
    await act(async () => {
      setTextareaValue(textarea, "My claim connects sleep schedules to math scores.");
    });
    await act(async () => {
      sendBtn.click();
    });
    await flush(80);

    expect(host!.textContent).toContain("My claim connects sleep schedules to math scores.");
    expect(host!.querySelector("[data-save-error-banner]")?.textContent).toMatch(/message was saved/i);
    const retryBtn = host!.querySelector("[data-retry-unsaved-turn]") as HTMLButtonElement | null;
    expect(retryBtn).not.toBeNull();

    await act(async () => {
      retryBtn!.click();
    });
    await flush(80);

    expect(answerBodies).toHaveLength(2);
    expect(answerBodies[1]?.clientTurnId).toBe(answerBodies[0]?.clientTurnId);
    expect(host!.querySelectorAll("[data-student-turn]")).toHaveLength(1);
    expect(host!.textContent).toContain("Recovered reply after stream crash.");
    expect(host!.querySelector("[data-save-error-banner]")).toBeNull();
  });
});
