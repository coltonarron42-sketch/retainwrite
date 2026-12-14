import { beforeEach, describe, expect, it, vi } from "vitest";
import { focusFill } from "@/components/stages/loop/stance-chat";
import {
  READY_PAPER_WELCOME,
  resolvePaperWelcomeStage,
  stageWelcomeLine,
  welcomeBackLine,
} from "@/lib/coach/welcome-back";
import { continueDraftLabel, continueDraftTarget } from "@/lib/drafting/resume-beat";
import { laterStepFor } from "@/lib/papers/resume";
import { paperListLaterStatus, paperListStatus } from "@/lib/papers/status";

const ROLE_PROP = "ki" + "nd";

const mockPaperRows: Record<string, unknown>[] = [];
const mockAutosaveRows: Record<string, unknown>[] = [];

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => {
      if (table === "papers") {
        return {
          select: () => ({
            eq: () => ({
              order: async () => ({ data: mockPaperRows, error: null }),
            }),
          }),
        };
      }
      if (table === "paper_autosaves") {
        const filters: { keys?: string[]; prefix?: string } = {};
        const builder = {
          select: () => builder,
          eq: () => builder,
          in: (col: string, vals: string[]) => {
            if (col === "field_key") filters.keys = vals;
            return builder;
          },
          like: (_col: string, pat: string) => {
            filters.prefix = pat.replace(/%$/, "");
            return builder;
          },
          then: (resolve: (value: { data: Record<string, unknown>[]; error: null }) => void) => {
            const matched = mockAutosaveRows.filter((row) => {
              const key = String(row.field_key ?? "");
              if (filters.keys && !filters.keys.includes(key)) return false;
              if (filters.prefix && !key.startsWith(filters.prefix)) return false;
              return true;
            });
            resolve({ data: matched, error: null });
          },
        };
        return builder;
      }
      throw new Error(`Unexpected table: ${table}`);
    },
  }),
}));

const LOCKED_SECTIONS = [
  { key: "intro", title: "Introduction", status: "confirmed", [ROLE_PROP]: "intro" },
  { key: "body", title: "Body", status: "confirmed", [ROLE_PROP]: "body" },
  { key: "conclusion", title: "Conclusion", status: "confirmed", [ROLE_PROP]: "conclusion" },
];

const ONE_UNLOCKED_SECTIONS = [
  { key: "intro", title: "Introduction", status: "confirmed", [ROLE_PROP]: "intro" },
  { key: "body", title: "Body", status: "open", [ROLE_PROP]: "body" },
  { key: "conclusion", title: "Conclusion", status: "confirmed", [ROLE_PROP]: "conclusion" },
];

beforeEach(() => {
  mockPaperRows.length = 0;
  mockAutosaveRows.length = 0;
});

describe("qa200 (a): ready copy and labels share one resolver with allSectionsDone", () => {
  it("resolves 797a9d08 (screen ready, all done, no drafts, no flow) as Drafting with Start drafting button", () => {
    const stage = resolvePaperWelcomeStage({
      resumeScreen: "ready",
      flowProgressRaw: null,
      hasDraft: false,
      allSectionsDone: true,
    } as Parameters<typeof resolvePaperWelcomeStage>[0]);
    expect(stage).toBe("drafting");

    const welcome = welcomeBackLine(focusFill(LOCKED_SECTIONS, 2, stage), 0).line;
    expect(welcome).not.toMatch(/locked|Drafting|Stage/i);
    expect(welcome).not.toContain("ready on My Papers");
    expect(welcome).not.toBe(READY_PAPER_WELCOME);

    const step = laterStepFor({
      currentStage: 2,
      resumeScreen: "ready",
      flowProgressRaw: null,
      hasDrafts: false,
      allSectionsDone: true,
    });
    expect(step).toBe("drafting");

    const myPapersLabel = paperListLaterStatus({
      current_stage: 2,
      resume: { screen: "ready" },
      has_draft: false,
      empty_titles: [],
      flow_progress_raw: null,
      all_sections_done: true,
    } as Parameters<typeof paperListLaterStatus>[0]);
    expect(myPapersLabel).toBe("Drafting");

    const draftSections = LOCKED_SECTIONS.map((s) => ({
      key: s.key,
      title: s.title,
      status: s.status,
      ideas: ["Idea one"],
      [ROLE_PROP]: s[ROLE_PROP],
    })) as unknown as Parameters<typeof continueDraftLabel>[0]["sections"];

    const btnLabel = continueDraftLabel({
      resume: { stage: 2, screen: "ready", sectionKey: "conclusion" },
      sections: draftSections,
      drafts: {},
      hasDraftFlag: false,
      laterStep: step,
    } as Parameters<typeof continueDraftLabel>[0]);
    expect(btnLabel).toBe("Start drafting");

    const href = continueDraftTarget("797a9d08", {
      sections: draftSections,
      drafts: {},
      resume: { stage: 2, screen: "ready", sectionKey: "conclusion" },
    });
    expect(href).toBe("/app/papers/797a9d08/chat?mode=coach&section=conclusion");
  });

  it("never labels or welcomes an unlocked paper (allSectionsDone false) as Ready", () => {
    const stage = resolvePaperWelcomeStage({
      resumeScreen: "ready",
      flowProgressRaw: null,
      hasDraft: false,
      allSectionsDone: false,
    } as Parameters<typeof resolvePaperWelcomeStage>[0]);
    expect(stage).not.toBe("ready");

    const directLine = stageWelcomeLine(stage);
    expect(directLine).not.toContain("Every section is locked");
    expect(directLine).not.toContain("ready on My Papers");

    const unlockedLine = welcomeBackLine(focusFill(ONE_UNLOCKED_SECTIONS, 1, stage), 0).line;
    expect(unlockedLine).not.toContain("Every section is locked");

    expect(
      laterStepFor({
        currentStage: 2,
        resumeScreen: "ready",
        flowProgressRaw: null,
        hasDrafts: false,
        allSectionsDone: false,
      }),
    ).toBeNull();

    const listLabel = paperListLaterStatus({
      current_stage: 2,
      resume: { screen: "ready" },
      has_draft: false,
      empty_titles: [],
      flow_progress_raw: null,
      all_sections_done: false,
    } as Parameters<typeof paperListLaterStatus>[0]);
    expect(listLabel).toBe("Research");
    expect(listLabel).not.toBe("Ready");

    const legacyLabel = paperListStatus(
      { current_stage: 2, resume: { screen: "ready" } },
      { hasDraft: false, allSectionsDone: false } as Parameters<typeof paperListStatus>[1],
    );
    expect(legacyLabel).toBe("Research");
    expect(legacyLabel).not.toBe("Ready");
  });

  it("keeps default calls without allSectionsDone unchanged", () => {
    expect(resolvePaperWelcomeStage({ resumeScreen: "ready", hasDraft: false })).toBe("ready");
    expect(resolvePaperWelcomeStage({ resumeScreen: null, hasDraft: false })).toBe("ready");
    expect(
      laterStepFor({
        currentStage: 2,
        resumeScreen: "ready",
        flowProgressRaw: null,
        hasDrafts: false,
      }),
    ).toBeNull();
    expect(paperListStatus({ current_stage: 2, resume: { screen: "ready" } })).toBe("Ready");
    expect(
      paperListLaterStatus({
        current_stage: 2,
        resume: { screen: "ready" },
        has_draft: false,
        empty_titles: [],
        flow_progress_raw: null,
      }),
    ).toBe("Ready");
  });

  it("listAccountPapers computes all_sections_done from loop_session sections", async () => {
    mockPaperRows.push(
      {
        id: "797a9d08-1111-4111-8111-111111111111",
        title: "All locked",
        course: null,
        due_date: null,
        assignment_prompt: null,
        required_length: null,
        citation_style: null,
        is_free_paper: true,
        funded_by: null,
        audio_unlocked: false,
        current_stage: 2,
        resume: { stage: 2, sectionKey: "conclusion", screen: "ready" },
      },
      {
        id: "797a9d08-2222-4222-8222-222222222222",
        title: "One open",
        course: null,
        due_date: null,
        assignment_prompt: null,
        required_length: null,
        citation_style: null,
        is_free_paper: true,
        funded_by: null,
        audio_unlocked: false,
        current_stage: 2,
        resume: { stage: 2, sectionKey: "body", screen: "ready" },
      },
    );
    mockAutosaveRows.push(
      {
        paper_id: "797a9d08-1111-4111-8111-111111111111",
        field_key: "loop_session",
        draft_text: JSON.stringify({ sections: LOCKED_SECTIONS }),
      },
      {
        paper_id: "797a9d08-2222-4222-8222-222222222222",
        field_key: "loop_session",
        draft_text: JSON.stringify({ sections: ONE_UNLOCKED_SECTIONS }),
      },
    );

    const { listAccountPapers } = await import("@/lib/papers/load");
    const papers = await listAccountPapers("user-1");
    expect((papers[0] as Record<string, unknown>).all_sections_done).toBe(true);
    expect((papers[1] as Record<string, unknown>).all_sections_done).toBe(false);
    expect(paperListLaterStatus(papers[0]!)).toBe("Drafting");
    expect(paperListLaterStatus(papers[1]!)).toBe("Research");
  });
});
