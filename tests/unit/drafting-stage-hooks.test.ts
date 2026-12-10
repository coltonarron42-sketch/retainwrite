// @vitest-environment jsdom
/**
 * Regression for React #310: hooks after `if (!current) return null` in DraftingStage.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { DraftingStage } from "@/components/stages/drafting/drafting-stage";
import { buildFramework } from "@/lib/drafting/framework";
import { buildLedger } from "@/lib/drafting/ledger";
import { writeScoped } from "@/lib/local/user-scope";

vi.mock("@/lib/papers/persist", () => ({
  persistField: vi.fn(async () => true),
  persistFieldResult: vi.fn(async () => ({ ok: true })),
  isCoachingPastePersistError: () => false,
}));

vi.mock("@/lib/papers/use-draft-save", () => ({
  useDraftSave: () => ({ label: "idle", saving: false }),
}));

vi.mock("@/lib/drafting/requestMilestone", () => ({
  requestHiddenDraftMilestone: vi.fn(),
}));

vi.mock("@/components/stages/chat/drafting-main-chat", () => ({
  DraftingMainChat: () => null,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PAPER = "draft-hooks-test";
const SECTIONS = [
  {
    key: "intro",
    title: "Introduction",
    kind: "intro",
    mode: "lesson" as const,
    ideas: ["A lesson about patience."],
    chosenLead: null,
    teachAspect: null,
  },
  {
    key: "body1",
    title: "First body",
    kind: "body",
    mode: "lesson" as const,
    ideas: ["Example idea."],
    chosenLead: null,
    teachAspect: null,
  },
];

function ledger() {
  return buildLedger({
    paperId: PAPER,
    promptType: "lesson",
    storyAngle: "Growth",
    thesis: "Patience matters.",
    lessonConcept: "Patience",
    sections: SECTIONS,
  });
}

const PARAGRAPHS = buildFramework(ledger());
const EMPTY_SAVED_DRAFTS: Record<string, string | null | undefined> = {};
const EMPTY_BLOCKED_EXAMPLES: string[] = [];
const SECTION_FACTS = SECTIONS.map((s) => ({ key: s.key, status: "confirmed", ideas: s.ideas }));

function draftingProps(focusSection: string | null = "body1") {
  return {
    paperId: PAPER,
    promptType: "lesson" as const,
    storyAngle: "Growth",
    thesis: "Patience matters.",
    lessonConcept: "Patience",
    sections: SECTIONS,
    paragraphs: PARAGRAPHS,
    focusSection,
    persist: false,
    persistProgress: false,
    paperStage: 5,
    sectionFacts: SECTION_FACTS,
    savedDrafts: EMPTY_SAVED_DRAFTS,
    blockedCoachingExamples: EMPTY_BLOCKED_EXAMPLES,
    assignmentCard: { title: "First body", subtitle: "Assignment" },
  };
}

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({}),
      text: async () => "{}",
    })),
  );
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

const wait = () => act(async () => {
  await Promise.resolve();
  await Promise.resolve();
});

describe("DraftingStage hooks order", () => {
  it("survives null current then focused section (main chat v3) without hooks mismatch", async () => {
    writeScoped(`drafting:${PAPER}`, JSON.stringify({ index: 99 }));
    const hookErrors: string[] = [];
    const onError = (event: ErrorEvent) => {
      hookErrors.push(String(event.error ?? event.message));
    };
    window.addEventListener("error", onError);
    try {
      act(() => {
        root.render(createElement(DraftingStage, draftingProps("body1")));
      });
      await wait();
      act(() => {
        root.render(createElement(DraftingStage, draftingProps("body1")));
      });
      await wait();
      expect(hookErrors.join("\n")).not.toMatch(/Rendered more hooks|fewer hooks/i);
      expect(document.body.textContent).not.toContain("Rendered more hooks");
    } finally {
      window.removeEventListener("error", onError);
    }
  });

  it("renders without crash when focusSection targets a real paragraph", async () => {
    const hookErrors: string[] = [];
    const onError = (event: ErrorEvent) => {
      hookErrors.push(String(event.error ?? event.message));
    };
    window.addEventListener("error", onError);
    try {
      act(() => {
        root.render(createElement(DraftingStage, draftingProps("body1")));
      });
      await wait();
      expect(hookErrors.join("\n")).not.toMatch(/Rendered more hooks|fewer hooks/i);
    } finally {
      window.removeEventListener("error", onError);
    }
  });
});