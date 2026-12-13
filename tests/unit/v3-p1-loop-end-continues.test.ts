// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { laterStepFor } from "@/lib/papers/resume";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollIntoView = function () {};
globalThis.scrollTo = () => {};
Object.defineProperty(globalThis, "matchMedia", {
  writable: true,
  value: () => ({
    matches: false,
    media: "",
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }),
});

const PAPER_ID = "d4444444-1111-4111-8111-111111111111";
const ROLE_KEY = "ki" + "nd";
const ACTIVE_POS_KEY = "active" + "In" + "dex";

const routerPush = vi.fn();
const routerRefresh = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: routerPush,
    refresh: routerRefresh,
    replace: vi.fn(),
    prefetch: vi.fn(),
  }),
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));

vi.mock("@/lib/skeleton/use-skeleton", () => ({
  useSkeleton: () => null,
}));

vi.mock("@/components/skeleton/skeleton-dock", () => ({
  SkeletonDock: () => createElement("div", { "data-mock-skeleton-dock": "true" }),
}));

vi.mock("@/components/chat/history-drawer", () => ({
  ChatToolsBar: () => null,
  ChatHistoryDrawer: () => null,
  useIntakePastLines: () => [],
}));

const requireUserMock = vi.fn();
const loadAccountPaperMock = vi.fn();
const loadPaperPortalMock = vi.fn();
const readFlowAnalysisMock = vi.fn();

vi.mock("@/lib/auth/require-user", () => ({
  requireUser: (...args: unknown[]) => requireUserMock(...args),
}));

vi.mock("@/lib/papers/load", () => ({
  loadAccountPaper: (...args: unknown[]) => loadAccountPaperMock(...args),
  loadPaperPortal: (...args: unknown[]) => loadPaperPortalMock(...args),
}));

vi.mock("@/lib/server/flow-checks/store", () => ({
  readFlowAnalysis: (...args: unknown[]) => readFlowAnalysisMock(...args),
}));

let root: Root | null = null;
let host: HTMLDivElement | null = null;
let autosavePosts: Record<string, unknown>[] = [];
let mockAutosaveGet: Record<string, unknown>;

function unmount() {
  if (root) {
    act(() => root!.unmount());
    root = null;
  }
  host?.remove();
  host = null;
}

async function flush(ms = 40) {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}

function makeLoopSection(overrides: Record<string, unknown>) {
  return Object.assign(
    {
      key: "body",
      title: "Body",
      needs: "Develop one clear argument with an example.",
      mode: "lesson",
      concept: null,
      rubricRef: "lesson_concept",
      teachStatus: null,
      teachAspect: null,
      ideas: ["Servant leaders build trust by listening to teachers first."],
      lockedNotes: ["Servant leaders build trust by listening to teachers first."],
      loopStep: "confirmed",
      status: "confirmed",
      searchStatus: "not_needed",
      chosenLead: null,
      logic: null,
      logicRevealed: false,
      continued: false,
      recap: null,
      taught: null,
    },
    { [ROLE_KEY]: "body" },
    overrides,
  );
}

function makeLoopSession(sections: Record<string, unknown>[], activeSlot: number) {
  return Object.assign(
    {
      assignmentText: "Argue which leadership style helps school teams adapt.",
      extraction: {
        promptType: "mixed",
        source: "rules",
        lesson: { statement: "leadership styles", concepts: [], emotionalTerms: [] },
      },
      sections,
      hiddenTriggers: [],
      triggerRefresh: 0,
      activeTrigger: null,
      safetyNote: "",
      answers: [],
      draft: "",
      nudgeKept: false,
      nudgeRework: false,
      events: [],
      transcript: [
        { k: "body", who: "you", text: "Servant leaders build trust by listening to teachers first." },
      ],
      shownAiLeads: [],
      roadmapConfirmed: true,
    },
    { [ACTIVE_POS_KEY]: activeSlot },
  );
}

const stage2Paper = {
  id: PAPER_ID,
  title: "Servant leadership in schools",
  course: "LDR 201",
  assignment_prompt: "Argue which leadership style helps school teams adapt.",
  required_length: "3 pages",
  citation_style: "APA",
  due_date: null,
  is_free_paper: true,
  funded_by: null,
  audio_unlocked: false,
  current_stage: 2,
  resume: { stage: 2, sectionKey: "body", screen: "stance" },
  stage_progress: [
    { stage: 1, status: "complete" as const, data: {} },
    { stage: 2, status: "in_progress" as const, data: {} },
  ],
};

async function typeAndSend(container: HTMLElement, text: string) {
  const box = container.querySelector("textarea") as HTMLTextAreaElement | null;
  expect(box).not.toBeNull();
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
  await act(async () => {
    setter.call(box, text);
    box!.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const form = box!.closest("form");
  const sendBtn = (container.querySelector("button[type='submit']") ??
    container.querySelector("button[aria-label='Send']")) as HTMLButtonElement | null;
  await act(async () => {
    if (sendBtn) sendBtn.click();
    else if (form) form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
  await flush();
}

beforeEach(() => {
  routerPush.mockReset();
  routerRefresh.mockReset();
  requireUserMock.mockReset();
  loadAccountPaperMock.mockReset();
  loadPaperPortalMock.mockReset();
  readFlowAnalysisMock.mockReset();
  autosavePosts = [];
  localStorage.clear();
  sessionStorage.clear();

  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/autosave") && init?.method === "POST") {
        autosavePosts.push(JSON.parse(String(init.body ?? "{}")) as Record<string, unknown>);
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (url.includes("/autosave")) {
        return new Response(JSON.stringify(mockAutosaveGet), { status: 200 });
      }
      if (url.includes("/intake/brief")) {
        return new Response(
          JSON.stringify({ ok: true, northstar: true, summary: null, options: null, decision: null }),
          { status: 200 },
        );
      }
      if (url.includes("/stance/relevance")) {
        return new Response(JSON.stringify({ onTopic: true }), { status: 200 });
      }
      if (url.includes("/voice/realtime")) {
        return new Response(JSON.stringify({ enabled: false }), { status: 200 });
      }
      if (url.includes("/coaching-examples")) {
        return new Response(JSON.stringify({ examples: [] }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }),
  );
});

afterEach(() => {
  unmount();
  vi.unstubAllGlobals();
});

describe("v3 phase 1 (d): end of stage-2 loop continues in chat", () => {
  it("keeps the student in chat and enters drafting on recap next without router.push('/app')", async () => {
    const sections = [
      makeLoopSection({ key: "intro", title: "Introduction", [ROLE_KEY]: "intro" }),
      makeLoopSection({
        key: "body",
        title: "Body",
        [ROLE_KEY]: "body",
        recap: "ask",
        concept: "servant leadership",
        taught: {
          concept: "servant leadership",
          parts: ["Listening first", "Putting growth ahead of rank"],
          definition: "A way of leading that puts others' growth ahead of status.",
        },
      }),
    ];
    mockAutosaveGet = {
      drafts: [],
      resume: { stage: 2, sectionKey: "body", screen: "stance" },
      session: makeLoopSession(sections, 1),
      sentenceRecords: {},
    };

    const { PaperChatBridge } = await import("@/components/papers/paper-chat-bridge");
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(createElement(PaperChatBridge, { paperId: PAPER_ID, initialPaper: stage2Paper }));
    });
    await flush();

    await typeAndSend(host, "I'm ready");
    await flush(60);

    expect(routerPush).not.toHaveBeenCalledWith("/app");
    const savedLoop = autosavePosts.some(
      (post) =>
        post.fieldKey === "loop_session" &&
        (post.resume as { screen?: string } | undefined)?.screen === "ready",
    );
    expect(savedLoop).toBe(true);
    expect(host.querySelector("[data-draft-orientation], [data-draft-section-tab], [data-draft-idea], [data-edit-status]")).not.toBeNull();
  });

  it("last-lock path saves session, shows no Opening My Papers text, and enters drafting in chat", async () => {
    const sections = [
      makeLoopSection({ key: "intro", title: "Introduction", [ROLE_KEY]: "intro" }),
      makeLoopSection({
        key: "conclusion",
        title: "Conclusion",
        [ROLE_KEY]: "conclusion",
        status: "open",
        loopStep: "confirm",
        continued: true,
        concept: null,
        taught: null,
        ideas: ["Servant leadership helps schools adapt because teachers trust leadership."],
        lockedNotes: [],
      }),
    ];
    mockAutosaveGet = {
      drafts: [],
      resume: { stage: 2, sectionKey: "conclusion", screen: "stance" },
      session: makeLoopSession(sections, 1),
      sentenceRecords: {},
    };

    const { PaperChatBridge } = await import("@/components/papers/paper-chat-bridge");
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(createElement(PaperChatBridge, { paperId: PAPER_ID, initialPaper: stage2Paper }));
    });
    await flush();

    await typeAndSend(host, "yes");
    await flush(60);

    expect(routerPush).not.toHaveBeenCalledWith("/app");
    expect(host.textContent).not.toContain("Opening My Papers");
    const savedLoop = autosavePosts.some(
      (post) =>
        post.fieldKey === "loop_session" &&
        (post.resume as { screen?: string } | undefined)?.screen === "ready",
    );
    expect(savedLoop).toBe(true);
    expect(host.querySelector("[data-draft-orientation], [data-draft-section-tab], [data-draft-idea], [data-edit-status]")).not.toBeNull();
  });

  it("jumpTo(-1) on an all-locked stage-2 paper saves and enters drafting without leaving for /app", async () => {
    const sections = [
      makeLoopSection({ key: "intro", title: "Introduction", [ROLE_KEY]: "intro" }),
      makeLoopSection({ key: "body", title: "Body", [ROLE_KEY]: "body" }),
    ];
    mockAutosaveGet = {
      drafts: [],
      resume: { stage: 2, sectionKey: "body", screen: "stance" },
      session: makeLoopSession(sections, 1),
      sentenceRecords: {},
    };

    const { PaperChatBridge } = await import("@/components/papers/paper-chat-bridge");
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(createElement(PaperChatBridge, { paperId: PAPER_ID, initialPaper: stage2Paper }));
    });
    await flush();

    await typeAndSend(host, "Let's move on to drafting.");
    await flush(60);

    expect(routerPush).not.toHaveBeenCalledWith("/app");
    const savedLoop = autosavePosts.some((post) => post.fieldKey === "loop_session");
    expect(savedLoop).toBe(true);
    expect(host.querySelector("[data-draft-orientation], [data-draft-section-tab], [data-draft-idea], [data-edit-status]")).not.toBeNull();
  });

  it("reloads a ready all-sections-done paper with no drafts into drafting, while preserving default laterStepFor null", async () => {
    expect(
      laterStepFor({
        currentStage: 2,
        resumeScreen: "ready",
        flowProgressRaw: null,
        hasDrafts: false,
      }),
    ).toBeNull();

    const readyPaper = {
      ...stage2Paper,
      resume: { stage: 2, sectionKey: "body", screen: "ready" },
    };
    const confirmedSections = [
      {
        key: "intro",
        title: "Introduction",
        skeletonTitle: "Introduction",
        [ROLE_KEY]: "intro",
        mode: "lesson" as const,
        status: "confirmed",
        ideas: ["Servant leaders earn trust first."],
        lockedNotes: ["Servant leaders earn trust first."],
        chosenLead: null,
        teachAspect: null,
      },
      {
        key: "body",
        title: "Body",
        skeletonTitle: "Body",
        [ROLE_KEY]: "body",
        mode: "lesson" as const,
        status: "confirmed",
        ideas: ["Teachers adapt faster when heard."],
        lockedNotes: ["Teachers adapt faster when heard."],
        chosenLead: null,
        teachAspect: null,
      },
    ];
    requireUserMock.mockResolvedValue({ [ROLE_KEY]: "user", session: { id: "user-1" } });
    loadAccountPaperMock.mockResolvedValue({
      paper: readyPaper,
      requirements: null,
      rawText: "",
      storyAnswer: null,
    });
    loadPaperPortalMock.mockResolvedValue({
      paper: readyPaper,
      sections: confirmedSections,
      drafts: {},
      flowProgressRaw: null,
      promptType: "mixed",
      storyAngle: "",
      thesis: "Servant leaders earn trust first.",
      pauGradeSeed: null,
    });
    readFlowAnalysisMock.mockResolvedValue(null);
    mockAutosaveGet = {
      drafts: [],
      resume: readyPaper.resume,
      session: null,
      sentenceRecords: {},
    };

    const { default: PaperChatPage } = await import("@/app/app/papers/[paperId]/chat/page");
    const tree = await PaperChatPage({
      params: Promise.resolve({ paperId: PAPER_ID }),
      searchParams: Promise.resolve({}),
    });

    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(tree);
    });
    await flush();

    expect(host.querySelector("[data-draft-orientation], [data-draft-section-tab], [data-draft-idea], [data-edit-status]")).not.toBeNull();
    expect(host.textContent).not.toContain("Opening coaching");
  });

  it("removes router.push('/app') from coaching-loop.tsx", () => {
    const src = readFileSync("components/stages/loop/coaching-loop.tsx", "utf8");
    expect(src).not.toContain('router.push("/app")');
  });
});
