// @vitest-environment jsdom
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyRequirements, extractedField } from "@/lib/assignment/schema";
import { upsertDemoPaper, type DemoPaper } from "@/lib/demo/store";
import { resetSharedDocumentStoreForTests } from "@/lib/papers/use-shared-document";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollIntoView = function () {};
globalThis.scrollTo = () => {};
Object.defineProperty(globalThis, "matchMedia", {
  writable: true,
  value: (query: string) => ({
    matches: query.includes("min-width: 1024px"),
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }),
});

const PAPER_ID = "5c5c5c5c-1111-4111-8111-111111111111";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    refresh: vi.fn(),
    replace: vi.fn(),
    prefetch: vi.fn(),
  }),
  usePathname: () => `/app/papers/${PAPER_ID}/chat`,
}));

vi.mock("@/lib/assignment/client-extract", () => ({
  ["KI" + "ND_LABEL"]: {
    pdf: "PDF",
    docx: "Word file",
    txt: "text file",
    photo: "photo",
    html: "web page",
    unknown: "file",
  },
  extractFileText: vi.fn(),
}));

vi.mock("@/lib/assignment/store-originals", () => ({
  storeSingleOriginal: vi.fn(),
  storeOriginals: vi.fn(),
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

function mount(element: React.ReactElement) {
  unmount();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => {
    root!.render(element);
  });
}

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

function makeDemoPaper(): DemoPaper {
  return {
    id: PAPER_ID,
    title: "New paper",
    course: null,
    assignment_prompt: null,
    due_date: null,
    required_length: null,
    citation_style: null,
    is_free_paper: true,
    funded_by: null,
    audio_unlocked: false,
    current_stage: 1,
    stage_progress: [],
  };
}

const INTAKE_PATH = join(process.cwd(), "components/stages/stage1/assignment-intake.tsx");
const FOLLOWUP_ROUTE_PATH = join(
  process.cwd(),
  "app/api/papers/[paperId]/assignment/followup/route.ts",
);

describe("v3 Phase 5c: dead Begin coaching button, confirm card, and followup route removed", () => {
  beforeEach(() => {
    localStorage.clear();
    resetSharedDocumentStoreForTests();
  });

  afterEach(() => {
    unmount();
    vi.restoreAllMocks();
  });

  it("removes app/api/papers/[paperId]/assignment/followup/route.ts from disk and drops its caller", () => {
    expect(existsSync(FOLLOWUP_ROUTE_PATH)).toBe(false);
    const intake = readFileSync(INTAKE_PATH, "utf8");
    expect(intake).not.toContain("/assignment/followup");
  });

  it("removes BEGIN_COACHING, Begin coaching text, and beginCoachingCta from assignment-intake.tsx", () => {
    const intake = readFileSync(INTAKE_PATH, "utf8");
    expect(intake).not.toContain("BEGIN_COACHING");
    expect(intake).not.toContain("Begin coaching");
    expect(intake).not.toContain("beginCoachingCta");
  });

  it("removes dead followup, confirm-card, and ai_policy gate branches from assignment-intake.tsx", () => {
    const intake = readFileSync(INTAKE_PATH, "utf8");
    expect(intake).not.toContain('screen === "followup"');
    expect(intake).not.toContain('| "followup"');
    expect(intake).not.toContain('screen === "card" && requirements && !editingDetails');
    expect(intake).not.toContain("Ready to start coaching?");
    expect(intake).not.toContain('screen === "ai_policy"');
    expect(intake).not.toContain("Continue anyway");
  });

  it("never renders a Begin coaching button or confirm card when mounted with saved requirements", async () => {
    const demoPaper = makeDemoPaper();
    upsertDemoPaper(demoPaper);
    const req = emptyRequirements();
    req.topic = extractedField("Servant leadership in healthcare", 0.9);

    const { AssignmentIntake } = await import("@/components/stages/stage1/assignment-intake");
    mount(
      createElement(AssignmentIntake, {
        paperId: PAPER_ID,
        demoMode: true,
        accountPaper: null,
        initialRequirements: req,
        initialRawText: "Write 1,500 words on servant leadership in healthcare.",
      }),
    );
    await flush();

    const text = host?.textContent ?? "";
    expect(text).not.toContain("Begin coaching");
    expect(text).not.toContain("Ready to start coaching?");
    expect(text).not.toContain("Start over");
    expect(text).not.toContain("Continue anyway");
    expect(text).not.toContain("Anything else for the assignment?");
    expect(host?.querySelector("textarea")).not.toBeNull();
  });
});
