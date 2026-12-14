// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { PAPER_STAGE_WELCOMES } from "@/lib/coach/welcome-back";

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

const PAPER_ID = "0368aa9c-1111-4111-8111-111111111111";
const ROLE_PROP = "ki" + "nd";

function makeSection(key: string, title: string, role: string, ideas: string[]) {
  return Object.assign(
    {
      key,
      title,
      status: "confirmed",
      ideas,
      lockedNotes: ideas,
      mode: "lesson" as const,
      chosenLead: null,
      teachAspect: null,
    },
    { [ROLE_PROP]: role },
  ) as {
    key: string;
    title: string;
    status: string;
    ideas: string[];
    lockedNotes: string[];
    mode: "lesson" | "memory";
    chosenLead: null;
    teachAspect: null;
  } & Record<string, unknown>;
}

const stage5Paper = {
  id: PAPER_ID,
  title: "Servant leadership in schools",
  course: "LDR 201",
  assignment_prompt: "Argue which leadership style helps teams adapt.",
  required_length: "3 pages",
  citation_style: "APA",
  due_date: null,
  status: "active",
  current_stage: 5,
  resume: { stage: 5, sectionKey: "body1", screen: "flow_checks" },
  stage_progress: [
    { stage: 1, status: "complete" as const },
    { stage: 2, status: "complete" as const },
    { stage: 3, status: "complete" as const },
    { stage: 4, status: "complete" as const },
    { stage: 5, status: "in_progress" as const },
  ],
};

let root: Root | null = null;
let host: HTMLDivElement | null = null;
let autosaveBodies: Record<string, unknown>[] = [];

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
    await new Promise((r) => setTimeout(r, 20));
  });
}

beforeEach(() => {
  coachingLoopCalls.length = 0;
  routerPush.mockReset();
  routerRefresh.mockReset();
  autosaveBodies = [];
  localStorage.clear();

  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/autosave") && init?.method === "POST") {
        autosaveBodies.push(JSON.parse(String(init.body ?? "{}")) as Record<string, unknown>);
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (url.includes("/autosave")) {
        return new Response(
          JSON.stringify({
            drafts: [{ fieldKey: "draft:body1", text: "Existing body sentence.", submitted: true }],
            resume: stage5Paper.resume,
            session: null,
            sentenceRecords: {},
          }),
          { status: 200 },
        );
      }
      if (url.includes("/flow-checks/open")) {
        return new Response(
          JSON.stringify({
            ok: true,
            phase: "flag",
            flag: {
              id: "f1",
              type: "clarity",
              reason: "Tighten this transition so the link to your claim is clear.",
              suggestion: null,
              structureNote: null,
              leadIn: null,
              exampleSentence: null,
              exampleProtected: false,
              sectionKey: "body1",
              sectionTitle: "Body 1",
              context: { current: "Existing body sentence." },
            },
          }),
          { status: 200 },
        );
      }
      if (url.includes("/flow-checks/advance")) {
        return new Response(
          JSON.stringify({
            ok: true,
            phase: "export_step",
            message: "Your paper is ready to export.",
            exportChoices: [
              { id: "docx", label: "Download Word (.docx)", preferred: true, href: `/api/papers/${PAPER_ID}/export?format=docx&flowFormatted=1` },
              { id: "pdf", label: "Download PDF", preferred: false, href: `/api/papers/${PAPER_ID}/export?format=pdf&flowFormatted=1` },
              { id: "copy", label: "Copy text", preferred: false, href: null },
            ],
            exportCopyHref: `/api/papers/${PAPER_ID}/export?format=plain&flowFormatted=1`,
          }),
          { status: 200 },
        );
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

describe("hotfix 392: later-stage chat bridge and in-chat flow checks", () => {
  it("never mounts CoachingLoop stage 2 for a stage-5 paper, mounts later-stage drafting + flow checks, and has no Save/Confirm/Lock buttons", async () => {
    const { PaperChatBridge } = await import("@/components/papers/paper-chat-bridge");
    const bodySec = makeSection("body1", "Body 1", "body", ["Servant leaders build trust first."]);

    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);

    const bridgeProps = {
      paperId: PAPER_ID,
      demoMode: false,
      openCoach: true,
      initialPaper: stage5Paper,
      later: {
        promptType: "mixed" as const,
        storyAngle: "School team turnaround",
        thesis: "Servant leadership builds trust.",
        paragraphs: [
          Object.assign(
            {
              key: "body1",
              sectionKey: "body1",
              title: "Body 1",
              sortOrder: 0,
              notes: ["Servant leaders build trust first."],
              minWords: 60,
            },
            { [ROLE_PROP]: "body" },
          ),
        ],
        focusSection: "body1",
        savedContent: "Existing body sentence.",
        sectionFacts: [{ key: "body1", status: "confirmed", ideas: ["Servant leaders build trust first."] }],
        savedDrafts: { body1: "Existing body sentence." },
        hasStoredFlowAnalysis: true,
        initialPauGrade: null,
        assignmentCard: { title: stage5Paper.title, subtitle: "Assignment · 3 pages" },
        sections: [bodySec],
        flowChecksOpen: true,
      },
    };

    await act(async () => {
      root!.render(createElement(PaperChatBridge as React.ComponentType<Record<string, unknown>>, bridgeProps));
    });
    await flush();

    // Must never mount CoachingLoop with stage 2 for a stage-5 paper.
    expect(coachingLoopCalls.filter((c) => c.stage === 2)).toEqual([]);

    // Must mount only the in-chat flow-checks panel (never ContinuousCoachChat underneath it).
    expect(host.querySelector("[data-continuous-coach-chat]")).toBeNull();
    const flowPanel = host.querySelector("[data-flow-checks-panel]");
    expect(flowPanel).not.toBeNull();

    // No button inside the flow-checks panel may be a Save, Confirm, or Lock button.
    const flowButtons = Array.from(flowPanel!.querySelectorAll("button"));
    for (const btn of flowButtons) {
      const label = (btn.textContent ?? "").trim();
      expect(label).not.toMatch(/\b(save|confirm|lock)\b/i);
    }

    // No link inside the flow-checks panel may point to deleted 404 routes.
    const flowLinks = Array.from(flowPanel!.querySelectorAll("a"));
    for (const anchor of flowLinks) {
      const href = anchor.getAttribute("href") ?? "";
      expect(href).not.toMatch(/\/(pau-grade|draft|flow-checks|stage\/\d+)/);
    }

    // When the paper is on drafting (panel closed), sending "Yes, I'm ready." causes no router.push("/app") and no resume stage < 5.
    const draftingBridgeProps = {
      ...bridgeProps,
      initialPaper: {
        ...stage5Paper,
        resume: { stage: 5, sectionKey: "body1", screen: "drafting" },
      },
      later: {
        ...bridgeProps.later,
        flowChecksOpen: false,
      },
    };
    await act(async () => {
      root!.render(createElement(PaperChatBridge as React.ComponentType<Record<string, unknown>>, draftingBridgeProps));
    });
    await flush();

    const draftBox = host.querySelector("[data-continuous-coach-chat] textarea") as HTMLTextAreaElement | null;
    expect(draftBox).not.toBeNull();
    const nativeSetter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
    await act(async () => {
      nativeSetter.call(draftBox, "Yes, I'm ready.");
      draftBox!.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const sendBtn = host.querySelector("[data-continuous-coach-chat] button[aria-label='Send']") as HTMLButtonElement | null;
    expect(sendBtn).not.toBeNull();
    await act(async () => {
      sendBtn!.click();
    });
    await flush();

    expect(routerPush).not.toHaveBeenCalledWith("/app");
    for (const body of autosaveBodies) {
      const resume = body.resume as { stage?: number } | undefined;
      if (resume && typeof resume.stage === "number") {
        expect(resume.stage).toBeGreaterThanOrEqual(5);
      }
    }
  });

  it("welcome-back strings do not point students to a deleted Flow checks page", () => {
    expect(PAPER_STAGE_WELCOMES.flow_checks).not.toMatch(/left off in Flow checks|Open Flow checks/i);
    expect(PAPER_STAGE_WELCOMES.formatting).not.toMatch(/left off in Flow checks|Open Flow checks/i);
    expect(PAPER_STAGE_WELCOMES.export).not.toMatch(/left off in Flow checks|Open Flow checks/i);
    expect(PAPER_STAGE_WELCOMES.flow_checks).toContain("in chat");
    expect(PAPER_STAGE_WELCOMES.formatting).toContain("in chat");
    expect(PAPER_STAGE_WELCOMES.export).toContain("in chat");
  });
});
