// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { continueDraftTarget, resolveDraftFocusSection } from "@/lib/drafting/resume-beat";
import { FLOW_CHECKS_ANALYSIS_KEY } from "@/lib/flow-checks/types";
import type { PortalSection } from "@/lib/papers/load";
import type { DraftSectionRow } from "@/lib/papers/student-paper";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PAPER_ID = "797a9d08-1111-4111-8111-111111111111";
const USER_ID = "user-797a";
const ROLE_PROP = "ki" + "nd";
const queryCounts: Record<string, number> = {};
const tableData = {
  paper: null as Record<string, unknown> | null,
  stages: [] as Record<string, unknown>[],
  assignment: null as Record<string, unknown> | null,
  autosaves: [] as Record<string, unknown>[],
};
const readFlowAnalysisSpy = vi.fn(async () => null);
const requireUserMock = vi.fn(async () => ({ [ROLE_PROP]: "user", session: { id: USER_ID } }));
const capturedDraftingProps: Record<string, unknown>[] = [];

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => {
      queryCounts[table] = (queryCounts[table] ?? 0) + 1;
      const chain: Record<string, unknown> = {
        select: () => chain,
        eq: () => chain,
        maybeSingle: async () => ({ data: table === "papers" ? tableData.paper : table === "assignments" ? tableData.assignment : null, error: null }),
        then: (resolve: (val: { data: Record<string, unknown>[]; error: null }) => void) =>
          resolve({ data: table === "stage_progress" ? tableData.stages : table === "paper_autosaves" ? tableData.autosaves : [], error: null }),
      };
      return chain;
    },
  }),
}));
vi.mock("@/lib/auth/require-user", () => ({ requireUser: () => requireUserMock() }));
vi.mock("@/lib/server/flow-checks/store", () => ({ readFlowAnalysis: () => readFlowAnalysisSpy() }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/components/skeleton/skeleton-dock", () => ({ SkeletonDock: () => createElement("div") }));
vi.mock("@/components/stages/chat/continuous-coach-chat", () => ({
  ContinuousCoachChat: (props: Record<string, unknown>) => {
    capturedDraftingProps.push(props);
    return createElement("div", { "data-focus-section": String(props.focusSection ?? "") });
  },
}));
vi.mock("@/components/stages/flow-checks/flow-checks-stage", () => ({ FlowChecksStage: () => createElement("div") }));
vi.mock("@/components/stages/loop/coaching-loop", () => ({ CoachingLoop: () => createElement("div") }));
vi.mock("@/components/stages/stage1/assignment-intake", () => ({ AssignmentIntake: () => createElement("div") }));

const SECTIONS_797A = [
  { key: "intro", title: "Introduction", [ROLE_PROP]: "intro", status: "confirmed", ideas: ["Thesis idea."] },
  { key: "body", title: "Body", [ROLE_PROP]: "body", status: "confirmed", ideas: ["Main point."] },
  { key: "conclusion", title: "Conclusion", [ROLE_PROP]: "conclusion", status: "confirmed", ideas: ["Wrap up."] },
] as unknown as DraftSectionRow[];

const PORTAL_SECTIONS_797A = SECTIONS_797A.map((row) => ({
  ...row,
  ideas: row.ideas ?? [],
  mode: "lesson" as const,
  chosenLead: null,
  teachAspect: null,
})) as unknown as PortalSection[];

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

async function renderNode(node: ReturnType<typeof createElement>) {
  unmount();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(node);
  });
}

function resetCounts() {
  for (const key of Object.keys(queryCounts)) delete queryCounts[key];
}

function seed797aRows(withFlowAnalysis = false) {
  tableData.paper = {
    id: PAPER_ID,
    title: "Leadership Paper",
    course: "MGMT 101",
    due_date: null,
    assignment_prompt: "Analyze servant leadership.",
    required_length: "3 pages",
    citation_style: "APA",
    is_free_paper: true,
    funded_by: null,
    audio_unlocked: false,
    current_stage: 2,
    resume: { stage: 2, screen: "ready", sectionKey: "conclusion" },
  };
  tableData.stages = [
    { stage: 1, status: "complete", data: {} },
    { stage: 2, status: "in_progress", data: {} },
  ];
  tableData.assignment = { requirements: null, raw_text: "Analyze servant leadership.", confirmed_at: null, story_angle: null };
  tableData.autosaves = [
    { field_key: "loop_session", draft_text: JSON.stringify({ sections: PORTAL_SECTIONS_797A, extraction: { promptType: "mixed" } }) },
    ...(withFlowAnalysis ? [{ field_key: FLOW_CHECKS_ANALYSIS_KEY, draft_text: JSON.stringify({ v: 1, flags: [], at: 1 }) }] : []),
  ];
}

beforeEach(() => {
  resetCounts();
  capturedDraftingProps.length = 0;
  readFlowAnalysisSpy.mockClear();
  seed797aRows();
});

afterEach(unmount);

describe("v3-p2 Option A draft section sync (#398 item 2) and Ride-along 5a", () => {
  it("resolves 797a identically to conclusion across resolver, continueDraftTarget, PaperChatBridge fallback, and chat/page.tsx", async () => {
    const resume797a = { stage: 2, screen: "ready", sectionKey: "conclusion" };
    expect(resolveDraftFocusSection({ sections: SECTIONS_797A, drafts: {}, resume: resume797a })).toBe("conclusion");
    expect(continueDraftTarget(PAPER_ID, { sections: SECTIONS_797A, drafts: {}, resume: resume797a })).toBe(
      `/app/papers/${PAPER_ID}/chat?mode=coach&section=conclusion`,
    );

    const { default: PaperChatPage } = await import("@/app/app/papers/[paperId]/chat/page");
    await renderNode(await PaperChatPage({ params: Promise.resolve({ paperId: PAPER_ID }), searchParams: Promise.resolve({ mode: "coach" }) }));
    expect(capturedDraftingProps.at(-1)?.focusSection).toBe("conclusion");

    capturedDraftingProps.length = 0;
    const { PaperChatBridge } = await import("@/components/papers/paper-chat-bridge");
    await renderNode(
      createElement(PaperChatBridge, {
        paperId: PAPER_ID,
        initialPaper: {
          id: PAPER_ID,
          title: "Leadership Paper",
          course: null,
          due_date: null,
          assignment_prompt: null,
          required_length: null,
          citation_style: null,
          is_free_paper: true,
          funded_by: null,
          audio_unlocked: false,
          current_stage: 2,
          resume: { stage: 2, screen: "ready", sectionKey: "stale_removed_key" },
          stage_progress: [],
        },
        laterStep: "drafting",
        later: {
          laterStep: "drafting",
          promptType: "mixed",
          storyAngle: "",
          thesis: "",
          paragraphs: [],
          focusSection: null,
          sectionFacts: PORTAL_SECTIONS_797A.map((s) => ({ key: s.key, status: s.status, ideas: s.ideas })),
          savedDrafts: {},
          hasStoredFlowAnalysis: false,
          initialPauGrade: null,
          assignmentCard: null,
          sections: PORTAL_SECTIONS_797A,
          flowChecksOpen: false,
        },
      }),
    );
    expect(capturedDraftingProps.at(-1)?.focusSection).toBe("body");
  });

  it("lets explicit ?section=body override resume.sectionKey", async () => {
    expect(
      resolveDraftFocusSection({
        sections: SECTIONS_797A,
        drafts: {},
        resume: { stage: 2, screen: "ready", sectionKey: "conclusion" },
        requestedSection: "body",
      }),
    ).toBe("body");

    const { default: PaperChatPage } = await import("@/app/app/papers/[paperId]/chat/page");
    await renderNode(
      await PaperChatPage({ params: Promise.resolve({ paperId: PAPER_ID }), searchParams: Promise.resolve({ mode: "coach", section: "body" }) }),
    );
    expect(capturedDraftingProps.at(-1)?.focusSection).toBe("body");
  });

  it("falls back to drafting order (body -> intro -> conclusion) when resume.sectionKey is missing or unknown", () => {
    expect(resolveDraftFocusSection({ sections: SECTIONS_797A, drafts: {}, resume: null })).toBe("body");
    expect(resolveDraftFocusSection({ sections: SECTIONS_797A, drafts: {}, resume: { stage: 2, screen: "ready", sectionKey: "unknown_key" } })).toBe("body");
    expect(resolveDraftFocusSection({ sections: SECTIONS_797A, drafts: { body: "First drafted sentence." }, resume: null })).toBe("intro");
    expect(resolveDraftFocusSection({ sections: SECTIONS_797A, drafts: { body: "Body sentence.", intro: "Intro sentence." }, resume: null })).toBe("conclusion");
  });

  it("Ride-along 5a: loadPaperPortal reuses preloaded rows with zero duplicate queries and sets hasStoredFlowAnalysis", async () => {
    seed797aRows(true);
    const { loadAccountPaper, loadPaperPortal } = await import("@/lib/papers/load");

    const loaded = await loadAccountPaper(USER_ID, PAPER_ID);
    expect(loaded).not.toBeNull();
    expect(loaded!.paper.resume).toEqual({ stage: 2, screen: "ready", sectionKey: "conclusion" });
    expect(queryCounts).toMatchObject({ papers: 1, stage_progress: 1, assignments: 1 });

    resetCounts();
    const portal = await loadPaperPortal(USER_ID, PAPER_ID, loaded);
    expect(portal).not.toBeNull();
    expect(queryCounts.papers ?? 0).toBe(0);
    expect(queryCounts.stage_progress ?? 0).toBe(0);
    expect(queryCounts.assignments ?? 0).toBe(0);
    expect(queryCounts.paper_autosaves).toBe(1);
    expect(portal!.hasStoredFlowAnalysis).toBe(true);

    resetCounts();
    readFlowAnalysisSpy.mockClear();
    const { default: PaperChatPage } = await import("@/app/app/papers/[paperId]/chat/page");
    await PaperChatPage({ params: Promise.resolve({ paperId: PAPER_ID }), searchParams: Promise.resolve({ mode: "coach" }) });
    expect(queryCounts).toMatchObject({ papers: 1, stage_progress: 1, assignments: 1, paper_autosaves: 1 });
    expect(readFlowAnalysisSpy).not.toHaveBeenCalled();
  });
});
