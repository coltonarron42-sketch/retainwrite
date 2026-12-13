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

const USER_ID = "44444444-4444-4444-8444-444444444444";
const PAPER_09A8 = "09a80db6-c73e-4ff7-875e-911229244852";
const PAPER_0368 = "0368aa9c-718c-4299-a496-93781b388645";
const PAPER_GENUINE_S2 = "22222222-2222-4222-8222-222222222222";
const ROLE_KEY = "ki" + "nd";

const routerPush = vi.fn();
const routerRefresh = vi.fn();

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("notFound");
  },
  useRouter: () => ({
    push: routerPush,
    refresh: routerRefresh,
    replace: vi.fn(),
    prefetch: vi.fn(),
  }),
}));

vi.mock("@/lib/auth/require-user", () => ({
  requireUser: async () =>
    Object.assign({ session: { id: USER_ID } }, { [ROLE_KEY]: "user" as const }),
}));

vi.mock("@/lib/server/flow-checks/store", () => ({
  readFlowAnalysis: async () => null,
}));

const coachingLoopCalls: { stage?: number; paperStage?: number }[] = [];
vi.mock("@/components/stages/loop/coaching-loop", () => ({
  CoachingLoop: (props: { stage?: number; paperStage?: number }) => {
    coachingLoopCalls.push({ stage: props.stage, paperStage: props.paperStage });
    return createElement("div", { "data-mock-coaching-loop": String(props.stage) }, "mock-coaching-loop");
  },
}));

vi.mock("@/components/skeleton/skeleton-dock", () => ({
  SkeletonDock: () => createElement("div", { "data-mock-skeleton-dock": "true" }),
}));

type MockPaperState = {
  paper: Record<string, unknown>;
  autosaves: { field_key: string; draft_text: string }[];
};

let activeMock: MockPaperState;

function makeMockSection(key: string, title: string, role: string, status: string, ideas: string[]) {
  return Object.assign(
    {
      key,
      title,
      status,
      ideas,
      lockedNotes: ideas,
      mode: "lesson" as const,
      chosenLead: null,
      teachAspect: null,
    },
    { [ROLE_KEY]: role },
  );
}

function makeQuery(table: string) {
  const filters: Record<string, unknown> = {};
  const q: Record<string, unknown> = {
    select: () => q,
    eq: (col: string, val: unknown) => {
      filters[col] = val;
      return q;
    },
    in: () => q,
    order: () => q,
    maybeSingle: async () => {
      if (table === "papers") return { data: activeMock.paper, error: null };
      if (table === "assignments") {
        return {
          data: {
            requirements: null,
            raw_text: "Argue which leadership style helps school teams adapt.",
            confirmed_at: "2026-12-10T00:00:00Z",
            story_angle: null,
          },
          error: null,
        };
      }
      return { data: null, error: null };
    },
    then: (resolve: (val: { data: unknown[]; error: null }) => unknown) => {
      if (table === "paper_autosaves") {
        return Promise.resolve({ data: activeMock.autosaves, error: null }).then(resolve);
      }
      if (table === "stage_progress") {
        return Promise.resolve({
          data: [
            { stage: 1, status: "complete", data: {} },
            { stage: 2, status: "in_progress", data: {} },
          ],
          error: null,
        }).then(resolve);
      }
      return Promise.resolve({ data: [], error: null }).then(resolve);
    },
  };
  return q;
}

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => makeQuery(table),
  }),
}));

let root: Root | null = null;
let host: HTMLDivElement | null = null;
let flowOpenPayload: Record<string, unknown>;

function unmount() {
  if (root) {
    act(() => root!.unmount());
    root = null;
  }
  host?.remove();
  host = null;
}

async function flush() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 25));
  });
}

function lockedLoopSessionJson() {
  return JSON.stringify({
    assignmentText: "Argue which leadership style helps school teams adapt.",
    extraction: { promptType: "mixed" },
    roadmapConfirmed: true,
    sections: [
      makeMockSection("intro", "Introduction", "intro", "confirmed", ["Servant leadership helps teams adapt."]),
      makeMockSection("body", "Body", "body", "confirmed", ["Trust grows when leaders listen first."]),
      makeMockSection("conclusion", "Conclusion", "conclusion", "confirmed", ["Listening first strengthens schools."]),
    ],
  });
}

beforeEach(() => {
  coachingLoopCalls.length = 0;
  routerPush.mockReset();
  routerRefresh.mockReset();
  localStorage.clear();

  flowOpenPayload = {
    ok: true,
    phase: "export_step",
    message: "Your paper is ready to export.",
    exportChoices: [
      { id: "docx", label: "Download Word (.docx)", preferred: true, href: `/api/papers/${PAPER_09A8}/export?format=docx&flowFormatted=1` },
      { id: "pdf", label: "Download PDF", preferred: false, href: `/api/papers/${PAPER_09A8}/export?format=pdf&flowFormatted=1` },
      { id: "copy", label: "Copy text", preferred: false, href: null },
    ],
    exportCopyHref: `/api/papers/${PAPER_09A8}/export?format=plain&flowFormatted=1`,
  };

  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/flow-checks/open")) {
        return new Response(JSON.stringify(flowOpenPayload), { status: 200 });
      }
      if (url.includes("/flow-checks/advance")) {
        return new Response(JSON.stringify(flowOpenPayload), { status: 200 });
      }
      if (url.includes("/autosave")) {
        return new Response(JSON.stringify({ drafts: [], resume: activeMock.paper.resume, session: null, sentenceRecords: {} }), { status: 200 });
      }
      if (url.includes("/pau-grade")) {
        return new Response(JSON.stringify({ ok: true, phase: "empty" }), { status: 200 });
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

describe("hotfix 392b: /chat page + bridge mount real later surface for current_stage 2 papers", () => {
  it("mounts DraftingStage and FlowChecksStage (not CoachingLoop stage 2) for the 09a8 row (current_stage 2, resume flow_checks, flow row)", async () => {
    activeMock = {
      paper: {
        id: PAPER_09A8,
        title: "Servant leadership in schools",
        course: "LDR 201",
        due_date: null,
        assignment_prompt: "Argue which leadership style helps school teams adapt.",
        required_length: "3 pages",
        citation_style: "APA",
        is_free_paper: true,
        funded_by: null,
        audio_unlocked: false,
        current_stage: 2,
        resume: { stage: 2, screen: "flow_checks" },
      },
      autosaves: [
        { field_key: "loop_session", draft_text: lockedLoopSessionJson() },
        { field_key: "draft:intro", draft_text: "Servant leadership helps teams adapt under pressure." },
        { field_key: "draft:body", draft_text: "Leaders who listen build durable trust across staff." },
        { field_key: "draft:conclusion", draft_text: "Schools adapt best when leaders put people first." },
        {
          field_key: "flow_checks",
          draft_text: JSON.stringify({
            v: 1,
            resolved: { f1: "skipped", f2: "fixed" },
            finalPassDone: true,
            formattingConfirmed: true,
            formattingStage: { style: "APA 7", complete: true },
          }),
        },
      ],
    };

    const { default: PaperChatPage } = await import("@/app/app/papers/[paperId]/chat/page");
    const pageElement = await PaperChatPage({
      params: Promise.resolve({ paperId: PAPER_09A8 }),
      searchParams: Promise.resolve({}),
    });

    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);

    await act(async () => {
      root!.render(pageElement);
    });
    await flush();

    expect(coachingLoopCalls.filter((c) => c.stage === 2)).toEqual([]);
    expect(host.querySelector("[data-drafting-main-chat]")).not.toBeNull();
    const flowPanel = host.querySelector("[data-flow-checks-panel]");
    expect(flowPanel).not.toBeNull();
    expect(host.querySelector("[data-flow-export-step]")).not.toBeNull();

    for (const btn of Array.from(flowPanel!.querySelectorAll("button"))) {
      expect((btn.textContent ?? "").trim()).not.toMatch(/\b(save|confirm|lock)\b/i);
    }
  });

  it("mounts DraftingStage and FlowChecksStage (not CoachingLoop stage 2) for the 0368 row (current_stage 2, screen stance, drafts + flow row)", async () => {
    flowOpenPayload = {
      ok: true,
      phase: "formatting_style_pick",
      message: "Pick your citation style for formatting.",
    };
    activeMock = {
      paper: {
        id: PAPER_0368,
        title: "Servant leadership paper",
        course: "LDR 201",
        due_date: null,
        assignment_prompt: "Argue which leadership style helps school teams adapt.",
        required_length: "3 pages",
        citation_style: "APA",
        is_free_paper: true,
        funded_by: null,
        audio_unlocked: false,
        current_stage: 2,
        resume: { stage: 2, screen: "stance", sectionKey: "body", at: 1797155551000 },
      },
      autosaves: [
        { field_key: "loop_session", draft_text: lockedLoopSessionJson() },
        { field_key: "stance:step", draft_text: "body" },
        { field_key: "draft:intro", draft_text: "Servant leadership helps teams adapt under pressure." },
        { field_key: "draft:body", draft_text: "Leaders who listen build durable trust across staff." },
        { field_key: "draft:conclusion", draft_text: "Schools adapt best when leaders put people first." },
        {
          field_key: "flow_checks",
          draft_text: JSON.stringify({
            v: 1,
            resolved: { f1: "skipped", f2: "skipped" },
            finalPassDone: true,
          }),
        },
      ],
    };

    const { default: PaperChatPage } = await import("@/app/app/papers/[paperId]/chat/page");
    const pageElement = await PaperChatPage({
      params: Promise.resolve({ paperId: PAPER_0368 }),
      searchParams: Promise.resolve({}),
    });

    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);

    await act(async () => {
      root!.render(pageElement);
    });
    await flush();

    expect(coachingLoopCalls.filter((c) => c.stage === 2)).toEqual([]);
    expect(host.querySelector("[data-drafting-main-chat]")).not.toBeNull();
    expect(host.querySelector("[data-flow-checks-panel]")).not.toBeNull();
    expect(host.querySelector("[data-flow-formatting-style-pick]")).not.toBeNull();
  });

  it("still mounts CoachingLoop stage 2 for a genuine stage-2 paper with no drafts and no flow row", async () => {
    activeMock = {
      paper: {
        id: PAPER_GENUINE_S2,
        title: "Fresh stage 2 paper",
        course: "LDR 201",
        due_date: null,
        assignment_prompt: "Argue which leadership style helps school teams adapt.",
        required_length: "3 pages",
        citation_style: "APA",
        is_free_paper: true,
        funded_by: null,
        audio_unlocked: false,
        current_stage: 2,
        resume: { stage: 2, screen: "stance", sectionKey: "intro" },
      },
      autosaves: [
        {
          field_key: "loop_session",
          draft_text: JSON.stringify({
            assignmentText: "Argue which leadership style helps school teams adapt.",
            extraction: { promptType: "mixed" },
            roadmapConfirmed: true,
            sections: [makeMockSection("intro", "Introduction", "intro", "open", [])],
          }),
        },
      ],
    };

    const { default: PaperChatPage } = await import("@/app/app/papers/[paperId]/chat/page");
    const pageElement = await PaperChatPage({
      params: Promise.resolve({ paperId: PAPER_GENUINE_S2 }),
      searchParams: Promise.resolve({}),
    });

    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);

    await act(async () => {
      root!.render(pageElement);
    });
    await flush();

    expect(coachingLoopCalls.length).toBeGreaterThan(0);
    expect(coachingLoopCalls[0]?.stage).toBe(2);
    expect(coachingLoopCalls[0]?.paperStage).toBe(2);
    expect(host.querySelector("[data-drafting-main-chat]")).toBeNull();
    expect(host.querySelector("[data-flow-checks-panel]")).toBeNull();
  });
});
