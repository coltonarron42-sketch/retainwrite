// @vitest-environment jsdom
/**
 * QA #111: a new untitled north-star paper's Stage 1 must render assignment
 * intake after the "Picking up where you left off…" restore, and must not
 * throw the hooks error that 544517b hit (a remount effect declared after
 * that early return).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { AssignmentIntake } from "@/components/stages/stage1/assignment-intake";
import { ASSIGNMENT_ASK, ASSIGNMENT_GREETING } from "@/lib/stage1/chat-copy";
import { initialStageProgress } from "@/lib/stages/assert";
import { markPendingStage2, clearPendingStage2 } from "@/lib/stage1/pendingStage2";
import { assignmentSections } from "@/lib/stage1/assignment-sections";
import { preferSessionOnReload } from "@/lib/coaching/namedSections";
import { resolveSkeletonRows, type PaperSection } from "@/lib/skeleton/sections";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/app/papers/paper-new-empty/stage/1",
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({ paperId: "paper-new-empty", n: "1" }),
}));

const emptyPaper = {
  id: "paper-new-empty",
  title: null,
  course: null,
  due_date: null,
  assignment_prompt: null,
  required_length: null,
  citation_style: null,
  is_free_paper: true,
  funded_by: "single" as const,
  audio_unlocked: false,
  current_stage: 1,
  stage_progress: initialStageProgress().map((s) => ({ ...s, data: {} })),
};

let host: HTMLDivElement;
let root: Root;
const errors: unknown[] = [];

beforeEach(() => {
  errors.length = 0;
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host, {
    onUncaughtError: (err) => {
      errors.push(err);
    },
  } as Parameters<typeof createRoot>[1]);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, drafts: [], session: null, northstar: false }),
      text: async () => "{}",
    })),
  );
  sessionStorage.clear();
  localStorage.clear();
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  sessionStorage.clear();
  localStorage.clear();
});

const wait = (ms = 0) => act(() => new Promise((r) => setTimeout(r, ms)));

describe("QA #111: empty untitled north-star Stage 1 does not crash", () => {
  it("renders assignment paste/upload after the restore, even with a leftover pending-Stage-2 flag from another paper", async () => {
    markPendingStage2("some-previous-paper");
    markPendingStage2("paper-new-empty");
    const hookErrors: string[] = [];
    const onError = (event: ErrorEvent) => {
      hookErrors.push(String(event.error ?? event.message));
    };
    window.addEventListener("error", onError);
    try {
      act(() => {
        root.render(
          createElement(AssignmentIntake, {
            paperId: "paper-new-empty",
            demoMode: true,
            accountPaper: emptyPaper,
            initialRequirements: null,
            initialRawText: "",
          }),
        );
      });
      // First paint is the restore hold (the 544517b crash window).
      await wait(0);
      await wait(50);
      const text = host.textContent ?? "";
      expect(errors).toEqual([]);
      expect(hookErrors.join("\n")).not.toMatch(/Rendered more hooks|fewer hooks/i);
      expect(text).not.toMatch(/This page couldn’t load|couldn't load/i);
      expect(text).toContain(ASSIGNMENT_GREETING);
      expect(text).toContain(ASSIGNMENT_ASK);
      expect(host.querySelector("textarea, [data-unnamed-sections]")).toBeTruthy();
      // A leftover flag on this new paper must not jump to Stage 2 or hide intake.
      expect(text).not.toMatch(/Starting…/);
    } finally {
      window.removeEventListener("error", onError);
      clearPendingStage2("some-previous-paper");
      clearPendingStage2("paper-new-empty");
    }
  });

  it("session heal and skeleton stay empty when the assignment named no sections, and do not invent a default outline", () => {
    expect(assignmentSections({ sheetText: "", namedByStudent: [] })).toEqual([]);
    expect(preferSessionOnReload({ sections: [] }, { sections: [] })).toEqual({ sections: [] });
    const invented: PaperSection[] = [
      { id: "intro", kicker: "INTRODUCTION", title: "Hook, context and your thesis", group: "intro", sectionKey: "intro", completed: false, preview: [] },
      { id: "body-1", kicker: "BODY PARAGRAPH 1", title: "Chapter's new deal argument", group: "body", sectionKey: "body", completed: false, preview: [] },
    ];
    const unnamed = resolveSkeletonRows({
      loopRows: [],
      waiting: "The assignment didn't name sections yet.",
      paperStage: 2,
      fallback: invented,
    });
    expect(unnamed.sections).toEqual([]);
    expect(unnamed.waiting).toMatch(/didn't name sections/i);
  });
});
