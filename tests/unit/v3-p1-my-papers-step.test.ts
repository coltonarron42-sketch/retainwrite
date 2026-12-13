// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import * as statusMod from "@/lib/papers/status";
import { FLOW_CHECKS_PROGRESS_KEY } from "@/lib/flow-checks/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("next/link", () => ({
  default: (props: { href: string; children?: React.ReactNode; className?: string }) =>
    createElement("a", { href: props.href, className: props.className }, props.children),
}));

vi.mock("@/components/papers/export-actions", () => ({
  ExportActions: () => createElement("div", { "data-mock-export": "true" }),
}));

vi.mock("@/components/papers/hand-graded-export-actions", () => ({
  HandGradedExportActions: () => createElement("div", { "data-mock-graded-export": "true" }),
}));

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

const EXPORT_RAW = JSON.stringify({
  v: 1,
  resolved: { f1: "fixed", f2: "skipped" },
  finalPassDone: true,
  formattingConfirmed: true,
  formattingStage: { style: "APA 7", complete: true },
});

const FORMATTING_RAW = JSON.stringify({
  v: 1,
  resolved: { f1: "skipped", f2: "skipped" },
  finalPassDone: true,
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

beforeEach(() => {
  mockPaperRows.length = 0;
  mockAutosaveRows.length = 0;
});

afterEach(() => {
  unmount();
});

describe("v3 phase 1 (c): My Papers shows real later step from flow_checks row", () => {
  it("maps Export, Formatting, and stage-2 Research via paperListLaterStatus without changing paperListStatus", () => {
    const fn = (statusMod as Record<string, unknown>).paperListLaterStatus as
      | ((paper: Record<string, unknown>) => string)
      | undefined;
    expect(typeof fn).toBe("function");

    const exportPaper = {
      current_stage: 2,
      resume: { screen: "flow_checks" },
      has_draft: true,
      empty_titles: [],
      flow_progress_raw: EXPORT_RAW,
    };
    const formattingPaper = {
      current_stage: 2,
      resume: { screen: "flow_checks" },
      has_draft: true,
      empty_titles: [],
      flow_progress_raw: FORMATTING_RAW,
    };
    const stage2Paper = {
      current_stage: 2,
      resume: { screen: "stance" },
      has_draft: false,
      empty_titles: [],
      flow_progress_raw: null,
    };

    expect(fn!(exportPaper)).toBe("Export");
    expect(fn!(formattingPaper)).toBe("Formatting");
    expect(fn!(stage2Paper)).toBe("Research");

    // Existing paperListStatus keeps its exact legacy behavior
    expect(statusMod.paperListStatus(exportPaper, { hasDraft: true })).toBe("Flow checks");
    expect(statusMod.paperListStatus({ current_stage: 2, resume: { screen: "ready" } })).toBe("Ready");
    expect(statusMod.paperListStatus(stage2Paper)).toBe("Research");
  });

  it("listAccountPapers loads the flow_checks row into flow_progress_raw", async () => {
    mockPaperRows.push({
      id: "09a80000-1111-4111-8111-111111111111",
      title: "Climate policy brief",
      course: "POL 202",
      due_date: null,
      assignment_prompt: "Compare policy tools.",
      required_length: "3 pages",
      citation_style: "APA",
      is_free_paper: true,
      funded_by: null,
      audio_unlocked: false,
      current_stage: 2,
      resume: { stage: 2, sectionKey: "body", screen: "flow_checks" },
    });
    mockAutosaveRows.push(
      {
        paper_id: "09a80000-1111-4111-8111-111111111111",
        field_key: "draft:body",
        draft_text: "Carbon pricing shifts investment toward cleaner grids.",
      },
      {
        paper_id: "09a80000-1111-4111-8111-111111111111",
        field_key: FLOW_CHECKS_PROGRESS_KEY,
        draft_text: EXPORT_RAW,
      },
    );

    const { listAccountPapers } = await import("@/lib/papers/load");
    const listed = await listAccountPapers("user-1");
    expect(listed).toHaveLength(1);
    expect((listed[0] as Record<string, unknown>).flow_progress_raw).toBe(EXPORT_RAW);
  });

  it("renders Export and Formatting labels in My Papers Dashboard", async () => {
    const { Dashboard } = await import("@/components/app/dashboard");
    const papers = [
      {
        id: "09a80000-1111-4111-8111-111111111111",
        title: "Export-ready paper",
        course: null,
        due_date: null,
        assignment_prompt: null,
        required_length: null,
        citation_style: null,
        is_free_paper: true,
        funded_by: null,
        audio_unlocked: false,
        current_stage: 2,
        resume: { stage: 2, sectionKey: "body", screen: "flow_checks" },
        stage_progress: [],
        has_draft: true,
        empty_titles: [],
        draft_sections: [],
        latest_grade_percent: null,
        flow_progress_raw: EXPORT_RAW,
      },
      {
        id: "09a80000-2222-4222-8222-222222222222",
        title: "Formatting-stage paper",
        course: null,
        due_date: null,
        assignment_prompt: null,
        required_length: null,
        citation_style: null,
        is_free_paper: true,
        funded_by: null,
        audio_unlocked: false,
        current_stage: 2,
        resume: { stage: 2, sectionKey: "body", screen: "flow_checks" },
        stage_progress: [],
        has_draft: true,
        empty_titles: [],
        draft_sections: [],
        latest_grade_percent: null,
        flow_progress_raw: FORMATTING_RAW,
      },
    ];

    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(createElement(Dashboard, { mode: "live", papers, credits: 1 }));
    });

    const statuses = [...host.querySelectorAll("[data-paper-status]")].map((el) =>
      el.textContent?.trim(),
    );
    expect(statuses[0]).toContain("Export");
    expect(statuses[0]).not.toContain("Flow checks");
    expect(statuses[1]).toContain("Formatting");
  });
});
