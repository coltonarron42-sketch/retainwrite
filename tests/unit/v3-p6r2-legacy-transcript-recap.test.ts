// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetSharedDocumentStoreForTests } from "@/lib/papers/use-shared-document";
import { resetFloatingSkeletonSeenForTests } from "@/lib/skeleton/floating-state";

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

const PAPER_ID = "6c6c6c6c-3333-4333-8333-333333333333";
const routerPush = vi.fn();
const routerRefresh = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: routerPush,
    refresh: routerRefresh,
    replace: vi.fn(),
    prefetch: vi.fn(),
  }),
  usePathname: () => `/app/papers/${PAPER_ID}/chat`,
}));

vi.mock("@/lib/skeleton/use-skeleton", () => ({
  useSkeleton: () => null,
}));

vi.mock("@/components/chat/history-drawer", () => ({
  ChatToolsBar: () => null,
  ChatHistoryDrawer: () => null,
  useIntakePastLines: () => [],
}));

vi.mock("@/components/papers/export-actions", () => ({
  ExportActions: () => null,
}));

vi.mock("@/components/papers/hand-graded-export-actions", () => ({
  HandGradedExportActions: () => null,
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

async function flush(ms = 60) {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}


const RECAP = "Welcome back. You already drafted one sentence in Body 1.";
const TRANSCRIPT = [
  { who: "pau", text: "What draws you to servant leadership for this paper?" },
  { who: "you", text: "My manager at the bakery always asked how we were doing first." },
  { who: "pau", text: "That is a strong lived example. What did that change for the team?" },
];

beforeEach(() => {
  resetSharedDocumentStoreForTests();
  resetFloatingSkeletonSeenForTests();
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.includes("/autosave")) {
      return new Response(JSON.stringify({ drafts: [], answers: [], session: { transcript: TRANSCRIPT } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    return new Response(JSON.stringify({ ok: true, enabled: false }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  });
});

afterEach(() => {
  unmount();
  vi.restoreAllMocks();
});

describe("Phase 6 ride-along: legacy transcript plus recap in one continuous chat", () => {
  it("projects the stored legacy transcript first and adds the recap after it", async () => {
    const { ContinuousCoachChat } = await import("@/components/stages/chat/continuous-coach-chat");
    mount(createElement(ContinuousCoachChat, { paperId: PAPER_ID, demoMode: false, memoryRecap: RECAP }));
    await flush(120);

    const text = host!.textContent ?? "";
    for (const row of TRANSCRIPT) expect(text).toContain(row.text);
    expect(text).toContain(RECAP);
    const firstAt = text.search(TRANSCRIPT[0]!.text.replace(/[?.]/g, "."));
    const lastAt = text.search(TRANSCRIPT[2]!.text.replace(/[?.]/g, "."));
    const recapAt = text.search(RECAP.replace(/[?.]/g, "."));
    expect(firstAt).toBeGreaterThanOrEqual(0);
    expect(firstAt).toBeLessThan(lastAt);
    expect(recapAt).toBeGreaterThan(lastAt);
    expect(text.split(RECAP).length - 1).toBe(1);
  });

  it("still shows the recap alone when there is no stored history", async () => {
    vi.restoreAllMocks();
    vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      new Response(JSON.stringify({ drafts: [], answers: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const { ContinuousCoachChat } = await import("@/components/stages/chat/continuous-coach-chat");
    mount(createElement(ContinuousCoachChat, { paperId: PAPER_ID, demoMode: false, memoryRecap: RECAP }));
    await flush(120);
    const text = host!.textContent ?? "";
    expect(text.split(RECAP).length - 1).toBe(1);
  });
});
