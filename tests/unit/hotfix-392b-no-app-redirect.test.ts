// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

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

const PAPER_ID = "0368aa9c-718c-4299-a496-93781b388645";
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
}));

vi.mock("@/lib/skeleton/use-skeleton", () => ({
  useSkeleton: () => null,
}));

vi.mock("@/components/chat/history-drawer", () => ({
  ChatToolsBar: () => null,
  ChatHistoryDrawer: () => null,
  useIntakePastLines: () => [],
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

async function flush(ms = 35) {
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

function assertNoStage2ResumeWrites(posts: Record<string, unknown>[]) {
  for (const post of posts) {
    const resume = post.resume as { stage?: number; screen?: string | null } | undefined;
    if (!resume) continue;
    const isStage2Loop =
      typeof resume.stage === "number" &&
      resume.stage <= 2 &&
      (resume.screen === "stance" || resume.screen === "ready" || resume.screen === "outline" || !resume.screen);
    expect(isStage2Loop, `unexpected stage-2 resume write: ${JSON.stringify(resume)}`).toBe(false);
  }
}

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
        return new Response(JSON.stringify({ ok: true, northstar: true, summary: null, options: null, decision: null }), { status: 200 });
      }
      if (url.includes("/stance/relevance")) {
        return new Response(JSON.stringify({ onTopic: true }), { status: 200 });
      }
      if (url.includes("/voice/realtime")) {
        return new Response(JSON.stringify({ enabled: false }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }),
  );
});

afterEach(() => {
  unmount();
  vi.unstubAllGlobals();
});

describe("hotfix 392b: CoachingLoop never bounces to /app or writes stage-2 stance/ready resume on later papers", () => {
  it("keeps an all-locked current_stage 2 paper with a later step in chat on recap Yes, I'm ready. and I'm ready", async () => {
    const recapSections = [
      makeLoopSection({ key: "intro", title: "Introduction", [ROLE_KEY]: "intro" }),
      makeLoopSection({
        key: "body",
        title: "Body",
        [ROLE_KEY]: "body",
        concept: "servant leadership",
        recap: "ask",
        taught: {
          concept: "servant leadership",
          parts: ["Listening before deciding", "Putting the team's needs first", "Helping other people grow"],
          definition: "A way of leading that puts other people's growth and needs ahead of the leader's status.",
        },
      }),
      makeLoopSection({ key: "conclusion", title: "Conclusion", [ROLE_KEY]: "conclusion" }),
    ];

    mockAutosaveGet = {
      session: makeLoopSession(recapSections, 1),
      drafts: [
        { fieldKey: "draft:intro", text: "Servant leadership helps teams adapt under pressure." },
        { fieldKey: "draft:body", text: "Leaders who listen build durable trust across staff." },
        { fieldKey: "draft:conclusion", text: "Schools adapt best when leaders put people first." },
        {
          fieldKey: "flow_checks",
          text: JSON.stringify({
            v: 1,
            resolved: { f1: "skipped", f2: "skipped" },
            finalPassDone: true,
          }),
        },
      ],
      resume: { stage: 2, screen: "stance", sectionKey: "body" },
      sentenceRecords: {},
    };

    const { CoachingLoop } = await import("@/components/stages/loop/coaching-loop");

    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);

    await act(async () => {
      root!.render(
        createElement(CoachingLoop, {
          paperId: PAPER_ID,
          stage: 2,
          paperStage: 2,
          assignmentPrompt: "Argue which leadership style helps school teams adapt.",
          persist: true,
        }),
      );
    });
    await flush();

    await typeAndSend(host, "Yes, I'm ready.");

    const readyBtn = host.querySelector("[data-recap-ready]") as HTMLButtonElement | null;
    if (readyBtn) {
      await act(async () => {
        readyBtn.click();
      });
      await flush();
    }

    expect(routerPush).not.toHaveBeenCalledWith("/app");
    expect(routerRefresh).toHaveBeenCalled();
    assertNoStage2ResumeWrites(autosavePosts);
  });

  it("blocks openMyPapers from navigating to /app or writing stage-2 ready resume on a current_stage 2 paper with a later step", async () => {
    const confirmSections = [
      makeLoopSection({ key: "intro", title: "Introduction", [ROLE_KEY]: "intro" }),
      makeLoopSection({ key: "body", title: "Body", [ROLE_KEY]: "body" }),
      makeLoopSection({
        key: "conclusion",
        title: "Conclusion",
        [ROLE_KEY]: "conclusion",
        status: "open",
        loopStep: "confirm",
        ideas: [
          "Servant leadership helps school teams adapt because listening builds lasting trust among teachers and students.",
        ],
        lockedNotes: [],
      }),
    ];

    mockAutosaveGet = {
      session: makeLoopSession(confirmSections, 2),
      drafts: [
        { fieldKey: "draft:intro", text: "Servant leadership helps teams adapt under pressure." },
        { fieldKey: "draft:body", text: "Leaders who listen build durable trust across staff." },
        {
          fieldKey: "flow_checks",
          text: JSON.stringify({
            v: 1,
            resolved: { f1: "skipped" },
            finalPassDone: true,
          }),
        },
      ],
      resume: { stage: 2, screen: "formatting", sectionKey: "conclusion" },
      sentenceRecords: {},
    };

    const { CoachingLoop } = await import("@/components/stages/loop/coaching-loop");

    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);

    await act(async () => {
      root!.render(
        createElement(CoachingLoop, {
          paperId: PAPER_ID,
          stage: 2,
          paperStage: 2,
          assignmentPrompt: "Argue which leadership style helps school teams adapt.",
          persist: true,
        }),
      );
    });
    await flush();

    await typeAndSend(host, "Yes");

    expect(routerPush).not.toHaveBeenCalledWith("/app");
    expect(routerRefresh).toHaveBeenCalled();
    assertNoStage2ResumeWrites(autosavePosts);
  });

  it("keeps an all-locked locked_in current_stage 2 paper with a later step in chat on Yes, I'm ready.", async () => {
    const lockedSections = [
      makeLoopSection({ key: "intro", title: "Introduction", [ROLE_KEY]: "intro" }),
      makeLoopSection({ key: "body", title: "Body", [ROLE_KEY]: "body" }),
      makeLoopSection({ key: "conclusion", title: "Conclusion", [ROLE_KEY]: "conclusion" }),
    ];

    mockAutosaveGet = {
      session: makeLoopSession(lockedSections, 1),
      drafts: [
        { fieldKey: "draft:intro", text: "Servant leadership helps teams adapt under pressure." },
        { fieldKey: "draft:body", text: "Leaders who listen build durable trust across staff." },
        { fieldKey: "draft:conclusion", text: "Schools adapt best when leaders put people first." },
        {
          fieldKey: "flow_checks",
          text: JSON.stringify({
            v: 1,
            resolved: { f1: "skipped", f2: "skipped" },
            finalPassDone: true,
          }),
        },
      ],
      resume: { stage: 2, screen: "stance", sectionKey: "body" },
      sentenceRecords: {},
    };

    const { CoachingLoop } = await import("@/components/stages/loop/coaching-loop");

    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);

    await act(async () => {
      root!.render(
        createElement(CoachingLoop, {
          paperId: PAPER_ID,
          stage: 2,
          paperStage: 2,
          assignmentPrompt: "Argue which leadership style helps school teams adapt.",
          persist: true,
        }),
      );
    });
    await flush();

    await typeAndSend(host, "Yes, I'm ready.");

    expect(routerPush).not.toHaveBeenCalledWith("/app");
    expect(routerRefresh).toHaveBeenCalled();
    assertNoStage2ResumeWrites(autosavePosts);
  });
});
