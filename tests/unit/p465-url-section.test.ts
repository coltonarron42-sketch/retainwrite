// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyDocumentPatch, createEmptySharedDocument, type SharedPaperDocument } from "@/lib/papers/shared-document";
import { resetSharedDocumentStoreForTests } from "@/lib/papers/use-shared-document";
import { resetFloatingSkeletonSeenForTests } from "@/lib/skeleton/floating-state";
import { fetchPauAnswer } from "@/lib/coach/pau-stream-client";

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

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => `/app/papers/${PAPER_ID}/chat`,
}));
vi.mock("@/lib/skeleton/use-skeleton", () => ({ useSkeleton: () => null }));
vi.mock("@/components/chat/history-drawer", () => ({
  ChatToolsBar: () => null,
  ChatHistoryDrawer: () => null,
  useIntakePastLines: () => [],
}));
vi.mock("@/components/papers/export-actions", () => ({ ExportActions: () => null }));
vi.mock("@/components/papers/hand-graded-export-actions", () => ({ HandGradedExportActions: () => null }));

let root: Root | null = null;
let host: HTMLDivElement | null = null;
const flush = async (ms = 40) => {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
};

function doc(): SharedPaperDocument {
  const res = applyDocumentPatch({
    current: createEmptySharedDocument(PAPER_ID),
    revisions: [],
    baseVersion: 0,
    actor: "pau",
    ops: [
      { type: "set_title", title: "Phones in Class" },
      { type: "add_section", id: "intro", title: "Introduction", role: "intro", status: "open" },
      { type: "add_section", id: "conclusion", title: "Conclusion", role: "conclusion", status: "open" },
    ],
  });
  if (!res.ok) throw new Error("fixture");
  return res.document;
}

/** A coach/answer stream the test controls line by line. */
function controlledStream() {
  const enc = new TextEncoder();
  let ctl!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({ start: (c) => void (ctl = c) });
  return {
    body,
    send: (o: unknown) => ctl.enqueue(enc.encode(`${JSON.stringify(o)}\n`)),
    close: () => ctl.close(),
  };
}

describe("P465 #2: the page address follows the section as soon as Pau's reply names it", () => {
  beforeEach(() => {
    localStorage.clear();
    resetSharedDocumentStoreForTests();
    resetFloatingSkeletonSeenForTests();
    globalThis.history.replaceState(null, "", `/app/papers/${PAPER_ID}/chat?mode=coach&section=intro`);
  });
  afterEach(() => {
    if (root) act(() => root!.unmount());
    host?.remove();
    root = null;
    host = null;
    vi.restoreAllMocks();
  });

  it("changes the URL when the reply arrives, before the full answer is done", async () => {
    const stream = controlledStream();
    const serverDoc = doc();
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method ?? "GET").toUpperCase();
      if (url.includes("/coach/answer") && method === "POST") {
        return new Response(stream.body, { status: 200, headers: { "content-type": "application/x-ndjson" } });
      }
      if (url.includes("/document")) return new Response(JSON.stringify({ ok: true, document: serverDoc }), { status: 200, headers: { "Content-Type": "application/json" } });
      if (url.includes("/voice/realtime")) return new Response(JSON.stringify({ enabled: false }), { status: 200, headers: { "Content-Type": "application/json" } });
      return new Response(JSON.stringify({ drafts: [], answers: [] }), { status: 200, headers: { "Content-Type": "application/json" } });
    });

    const { ContinuousCoachChat } = await import("@/components/stages/chat/continuous-coach-chat");
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => {
      root!.render(createElement(ContinuousCoachChat, { paperId: PAPER_ID, demoMode: false, focusSection: "intro", initialOpeningTurn: "What is your topic?" }));
    });
    await flush(80);

    const ta = host.querySelector("textarea") as HTMLTextAreaElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(ta, "The introduction is done.");
      ta.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      (host!.querySelector('button[aria-label="Send"]') as HTMLButtonElement).click();
    });
    await flush(30);

    expect(new URL(globalThis.location.href).searchParams.get("section")).toBe("intro");

    await act(async () => {
      stream.send({ type: "delta", text: "Next up is the conclusion." });
      stream.send({ type: "reply", paras: ["Next up is the conclusion."], activeSectionId: "conclusion" });
    });
    await flush(30);
    // The answer is not done yet (the bookkeeping is still running), but the section is known.
    expect(new URL(globalThis.location.href).searchParams.get("section")).toBe("conclusion");

    await act(async () => {
      stream.send({ type: "done", paras: ["Next up is the conclusion."], activeSectionId: "conclusion" });
      stream.close();
    });
    await flush(60);
    expect(new URL(globalThis.location.href).searchParams.get("section")).toBe("conclusion");
  });

  it("the stream client hands the section to onReply with the final paragraphs", async () => {
    const stream = controlledStream();
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(stream.body, { status: 200, headers: { "content-type": "application/x-ndjson" } }));
    const got: { paras: string[]; section: string | null | undefined }[] = [];
    const p = fetchPauAnswer("/x", {}, {}, { onReply: (paras, meta) => void got.push({ paras, section: meta?.activeSectionId }) });
    await flush(10);
    stream.send({ type: "reply", paras: ["Hi."], activeSectionId: "intro" });
    stream.send({ type: "done", paras: ["Hi."] });
    stream.close();
    await p;
    expect(got).toEqual([{ paras: ["Hi."], section: "intro" }]);
  });
});
