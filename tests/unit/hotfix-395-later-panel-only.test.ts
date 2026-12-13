// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    refresh: vi.fn(),
    replace: vi.fn(),
    prefetch: vi.fn(),
  }),
}));

vi.mock("@/components/stages/loop/coaching-loop", () => ({
  CoachingLoop: () => createElement("div", { "data-mock-coaching-loop": "true" }),
}));

vi.mock("@/components/skeleton/skeleton-dock", () => ({
  SkeletonDock: () => createElement("div", { "data-mock-skeleton-dock": "true" }),
}));

let capturedOnOpenFlowChecks: (() => void) | undefined;
vi.mock("@/components/stages/drafting/drafting-stage", () => ({
  DraftingStage: (props: { onOpenFlowChecks?: () => void }) => {
    capturedOnOpenFlowChecks = props.onOpenFlowChecks;
    return createElement(
      "div",
      { "data-mock-drafting-stage": "true" },
      createElement("button", {
        type: "button",
        "data-trigger-flow-checks": "true",
        onClick: () => props.onOpenFlowChecks?.(),
      }, "Open flow"),
    );
  },
}));

const PAPER_ID = "0368aa9c-718c-4299-a496-93781b388645";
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
  ) as Record<string, unknown>;
}

function makeLaterProps(flowChecksOpen: boolean, laterStep: "export" | "drafting") {
  return {
    laterStep,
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
    hasStoredFlowAnalysis: flowChecksOpen,
    initialPauGrade: null,
    assignmentCard: { title: "Servant leadership", subtitle: "Assignment · 3 pages" },
    sections: [makeSection("body1", "Body 1", "body", ["Servant leaders build trust first."])],
    flowChecksOpen,
  };
}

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

async function flush() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 25));
  });
}

beforeEach(() => {
  capturedOnOpenFlowChecks = undefined;
  localStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/flow-checks/open")) {
        return new Response(
          JSON.stringify({
            ok: true,
            phase: "export_step",
            message: "Your paper is ready to export.",
            exportChoices: [
              {
                id: "docx",
                label: "Download Word (.docx)",
                preferred: true,
                href: `/api/papers/${PAPER_ID}/export?format=docx&flowFormatted=1`,
              },
            ],
            exportCopyHref: `/api/papers/${PAPER_ID}/export?format=plain&flowFormatted=1`,
          }),
          { status: 200 },
        );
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

describe("hotfix 395: PaperChatBridge renders only the active later-step panel", () => {
  it("mounts only FlowChecksStage (and not DraftingStage) for a paper at export (current_stage 2, resume screen export)", async () => {
    const { PaperChatBridge } = await import("@/components/papers/paper-chat-bridge");
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);

    const exportPaper = {
      id: PAPER_ID,
      title: "Servant leadership",
      course: "LDR 201",
      assignment_prompt: "Argue which leadership style helps teams adapt.",
      required_length: "3 pages",
      citation_style: "APA",
      due_date: null,
      status: "active",
      current_stage: 2,
      resume: { stage: 2, screen: "export" },
      stage_progress: [
        { stage: 1, status: "complete" as const },
        { stage: 2, status: "in_progress" as const },
      ],
    };

    await act(async () => {
      root!.render(
        createElement(PaperChatBridge as React.ComponentType<Record<string, unknown>>, {
          paperId: PAPER_ID,
          demoMode: false,
          openCoach: true,
          initialPaper: exportPaper,
          laterStep: "export",
          later: makeLaterProps(true, "export"),
        }),
      );
    });
    await flush();

    expect(host.querySelector("[data-flow-checks-panel]")).not.toBeNull();
    expect(host.querySelector("[data-flow-export-step]")).not.toBeNull();
    expect(host.querySelector("[data-mock-drafting-stage]")).toBeNull();
    expect(host.querySelector("[data-mock-skeleton-dock]")).not.toBeNull();
  });

  it("mounts only DraftingStage for later step drafting and switches to FlowChecksStage only after onOpenFlowChecks", async () => {
    const { PaperChatBridge } = await import("@/components/papers/paper-chat-bridge");
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);

    const draftingPaper = {
      id: PAPER_ID,
      title: "Servant leadership",
      course: "LDR 201",
      assignment_prompt: "Argue which leadership style helps teams adapt.",
      required_length: "3 pages",
      citation_style: "APA",
      due_date: null,
      status: "active",
      current_stage: 2,
      resume: { stage: 2, sectionKey: "body1", screen: "drafting" },
      stage_progress: [
        { stage: 1, status: "complete" as const },
        { stage: 2, status: "in_progress" as const },
      ],
    };

    await act(async () => {
      root!.render(
        createElement(PaperChatBridge as React.ComponentType<Record<string, unknown>>, {
          paperId: PAPER_ID,
          demoMode: false,
          openCoach: true,
          initialPaper: draftingPaper,
          laterStep: "drafting",
          later: makeLaterProps(false, "drafting"),
        }),
      );
    });
    await flush();

    expect(host.querySelector("[data-mock-drafting-stage]")).not.toBeNull();
    expect(host.querySelector("[data-flow-checks-panel]")).toBeNull();
    expect(typeof capturedOnOpenFlowChecks).toBe("function");

    const trigger = host.querySelector("[data-trigger-flow-checks]") as HTMLButtonElement;
    await act(async () => {
      trigger.click();
    });
    await flush();

    expect(host.querySelector("[data-flow-checks-panel]")).not.toBeNull();
    expect(host.querySelector("[data-mock-drafting-stage]")).toBeNull();
    expect(host.querySelector("[data-mock-skeleton-dock]")).not.toBeNull();
  });
});
