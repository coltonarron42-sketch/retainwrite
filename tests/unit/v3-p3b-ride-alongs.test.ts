// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { SkeletonDock } from "@/components/skeleton/skeleton-dock";
import { FloatingSkeletonControl } from "@/components/skeleton/floating-skeleton-control";
import { FlowChecksStage } from "@/components/stages/flow-checks/flow-checks-stage";
import {
  applyDocumentPatch,
  createEmptySharedDocument,
} from "@/lib/papers/shared-document";
import { resetSharedDocumentStoreForTests } from "@/lib/papers/use-shared-document";
import { resetFloatingSkeletonSeenForTests } from "@/lib/skeleton/floating-state";
import { explainFlag } from "@/lib/flow-checks/flag-ask-coach";

const PAPER_ID = "3b600000-1111-4111-8111-111111111111";
const USER_ID = "u3b60000-1111-4111-8111-111111111111";

const grokCalls: { system: string; user: string }[] = [];
const grokQueue: { ok: true; model: string; text: string }[] = [];

vi.mock("server-only", () => ({}));
vi.mock("next/server", async (orig) => ({
  ...(await orig<typeof import("next/server")>()),
  after: () => undefined,
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/app/papers/test/chat",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/lib/demo/session-server", () => ({ getDemoSession: async () => null }));
vi.mock("@/lib/env", async (orig) => ({
  ...(await orig<typeof import("@/lib/env")>()),
  hasSupabaseConfig: () => true,
}));
vi.mock("@/lib/server/ghost/store", () => ({
  readGhost: async () => null,
  backfillGhost: async () => undefined,
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getClaims: async () => ({ data: { claims: { sub: USER_ID } }, error: null }),
    },
    from: (table: string) => {
      const q: Record<string, unknown> = {
        select: () => q,
        eq: () => q,
        in: () => q,
        or: () => q,
        order: () => q,
        limit: () => q,
        update: () => q,
        insert: async () => ({ error: null }),
        upsert: async () => ({ error: null }),
        maybeSingle: async () => ({
          data: table === "papers" ? { id: PAPER_ID, user_id: USER_ID, title: "Test Paper" } : null,
          error: null,
        }),
        then: (resolve: (v: { data: unknown[]; error: null }) => unknown) =>
          Promise.resolve({ data: [], error: null }).then(resolve),
      };
      return q;
    },
  }),
}));
vi.mock("@/lib/ai/grok", async (orig) => ({
  ...(await orig<typeof import("@/lib/ai/grok")>()),
  grokChatJson: async (args: { model: string; system: string; user: string }) => {
    grokCalls.push({ system: args.system, user: args.user });
    return (
      grokQueue.shift() ?? {
        ok: true,
        model: args.model,
        text: JSON.stringify({
          paras: [
            "I flagged this sentence because it cites a specific rate without naming a source. Look at where that percentage came from. Which study supports it?",
          ],
        }),
      }
    );
  },
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let realPost: typeof import("@/app/api/papers/[paperId]/coach/answer/route").POST;

beforeAll(async () => {
  ({ POST: realPost } = await import("@/app/api/papers/[paperId]/coach/answer/route"));
});

let root: Root | null = null;
let host: HTMLDivElement | null = null;
let viewportWidth = 1920;
const mediaListeners = new Set<(ev: MediaQueryListEvent) => void>();

function installMediaMock(width: number) {
  viewportWidth = width;
  mediaListeners.clear();
  Object.defineProperty(globalThis, "innerWidth", {
    writable: true,
    configurable: true,
    value: viewportWidth,
  });
  Object.defineProperty(globalThis, "matchMedia", {
    writable: true,
    configurable: true,
    value: (query: string) => ({
      get matches() {
        return query.includes("1024px") ? viewportWidth >= 1024 : false;
      },
      media: query,
      onchange: null,
      addListener: (fn: (ev: MediaQueryListEvent) => void) => mediaListeners.add(fn),
      removeListener: (fn: (ev: MediaQueryListEvent) => void) => mediaListeners.delete(fn),
      addEventListener: (_type: string, fn: (ev: MediaQueryListEvent) => void) => mediaListeners.add(fn),
      removeEventListener: (_type: string, fn: (ev: MediaQueryListEvent) => void) => mediaListeners.delete(fn),
      dispatchEvent: () => false,
    }),
  });
}

function resizeViewport(nextWidth: number) {
  viewportWidth = nextWidth;
  Object.defineProperty(globalThis, "innerWidth", {
    writable: true,
    configurable: true,
    value: viewportWidth,
  });
  const ev = { matches: viewportWidth >= 1024, media: "(min-width: 1024px)" } as MediaQueryListEvent;
  for (const fn of mediaListeners) fn(ev);
  globalThis.dispatchEvent(new Event("resize"));
}

function unmount() {
  if (root) {
    act(() => root!.unmount());
    root = null;
  }
  host?.remove();
  host = null;
}

async function flush(ms = 45) {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}

function setTextarea(el: HTMLTextAreaElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

const CITATION_FLAG = {
  id: "citation_claim:body:1",
  type: "citation_claim",
  reason: "This 22% drop in missed shifts needs a named source to back it up.",
  sectionTitle: "Body 1",
  sectionKey: "body1",
  suggestion: "Name the study supporting the 22% figure.",
  structureNote: null,
  leadIn: null,
  exampleSentence: null,
  exampleProtected: false,
  articleSearchOffered: true,
  context: {
    prev: "Hospitals tested four-day nurse schedules across three wards.",
    current: "Missed shifts dropped by 22% after the new schedule started.",
    next: "Ward supervisors tracked overtime hours each month.",
  },
};

function buildOutlinedDoc() {
  const base = createEmptySharedDocument(PAPER_ID, { title: "Nurse Scheduling Study" });
  const res = applyDocumentPatch({
    current: base,
    revisions: [],
    baseVersion: 0,
    actor: "pau",
    ops: [{ type: "add_section", id: "intro", title: "Introduction", role: "intro", status: "confirmed" }],
  });
  if (!res.ok) throw new Error("failed to create doc");
  return res.document;
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  resetSharedDocumentStoreForTests();
  resetFloatingSkeletonSeenForTests();
  grokCalls.length = 0;
  grokQueue.length = 0;
  delete (globalThis as { __rwAskTimings?: unknown[] }).__rwAskTimings;
  Element.prototype.scrollIntoView = vi.fn();
  installMediaMock(1920);
});

afterEach(() => {
  unmount();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Ride-along (a): compact right-edge phone button and FlowChecks bottom clearance", () => {
  it("renders phone control as a compact ~48px round icon-only button hugging the right edge with sr-only Skeleton label and locked bottom formula", () => {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => {
      root!.render(
        createElement(FloatingSkeletonControl, {
          state: "new",
          isOpen: false,
          isDesktop: false,
          onOpen: () => {},
        }),
      );
    });

    const btn = host.querySelector<HTMLButtonElement>("[data-skeleton-floating-control]")!;
    expect(btn).not.toBeNull();
    expect(btn.getAttribute("data-skeleton-control-variant")).toBe("phone-pill");
    expect(btn.getAttribute("aria-label")).toBe("Open The Skeleton");
    expect(btn.getAttribute("title")).toBe("The Skeleton");
    expect(btn.querySelector("[data-skeleton-new-dot]")).not.toBeNull();
    expect(btn.className).toContain("h-12");
    expect(btn.className).toContain("w-12");
    expect(btn.className).toContain("rounded-full");
    expect(btn.style.right).toContain("max(12px, env(safe-area-inset-right))");
    expect(btn.style.bottom).toContain("var(--rw-dock-h, 88px)");
    expect(btn.style.bottom).toContain("12px");

    const labelSpan = btn.querySelector("span.sr-only");
    expect(labelSpan).not.toBeNull();
    expect(labelSpan!.textContent).toBe("Skeleton");
  });

  it("FlowChecksStage adds small-screen bottom padding so last rows scroll clear of the phone button", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("/flow-checks/open")) {
          return new Response(JSON.stringify({ ok: true, phase: "flag", flag: CITATION_FLAG }), {
            status: 200,
          });
        }
        return new Response(JSON.stringify({ examples: [] }), { status: 200 });
      }),
    );

    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(createElement(FlowChecksStage, { paperId: PAPER_ID, laterStep: "flow_checks" }));
    });
    await flush();

    const wrapper = host.querySelector<HTMLElement>("[data-flow-stage-wrapper]")!;
    expect(wrapper).not.toBeNull();
    expect(wrapper.className).toContain("pb-24");
  });
});

describe("Ride-along (b): desktop-tab variant from first rendered control at 1920px, phone-pill at 390px, and resize", () => {
  it("never renders phone-pill at 1920px, renders phone-pill at 390px, and switches on resize", async () => {
    const doc = buildOutlinedDoc();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(JSON.stringify({ ok: true, document: doc }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );

    // Observe every variant ever placed into the DOM at 1920px
    installMediaMock(1920);
    host = document.createElement("div");
    document.body.appendChild(host);
    const seenVariantsAt1920: string[] = [];
    const observer = new MutationObserver(() => {
      const btn = host?.querySelector<HTMLButtonElement>("[data-skeleton-floating-control]");
      const v = btn?.getAttribute("data-skeleton-control-variant");
      if (v) seenVariantsAt1920.push(v);
    });
    observer.observe(host, { childList: true, subtree: true, attributes: true });

    root = createRoot(host);
    await act(async () => {
      root!.render(
        createElement(SkeletonDock, { paperId: PAPER_ID, stage: 2, paperStage: 2, surface: "workspace" }),
      );
    });
    await flush();
    observer.disconnect();

    expect(seenVariantsAt1920.length).toBeGreaterThan(0);
    expect(seenVariantsAt1920.every((v) => v === "desktop-tab")).toBe(true);
    expect(seenVariantsAt1920).not.toContain("phone-pill");

    // Resize down to 390px -> flips to phone-pill
    await act(async () => resizeViewport(390));
    await flush();
    expect(
      host.querySelector<HTMLButtonElement>("[data-skeleton-floating-control]")?.getAttribute(
        "data-skeleton-control-variant",
      ),
    ).toBe("phone-pill");

    // Fresh mount at 390px -> phone-pill directly
    unmount();
    installMediaMock(390);
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(
        createElement(SkeletonDock, { paperId: PAPER_ID, stage: 2, paperStage: 2, surface: "workspace" }),
      );
    });
    await flush();
    expect(
      host.querySelector<HTMLButtonElement>("[data-skeleton-floating-control]")?.getAttribute(
        "data-skeleton-control-variant",
      ),
    ).toBe("phone-pill");
  });
});

describe("Ride-along (c): flag explanation order (explain-first prompt and reason-first fallback)", () => {
  async function postFlag(message: string) {
    const req = new Request(`http://localhost/api/papers/${PAPER_ID}/coach/answer`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "answer",
        stage: 3,
        section: CITATION_FLAG.sectionKey,
        message,
        ask: CITATION_FLAG.reason,
        flagContext: {
          id: CITATION_FLAG.id,
          type: CITATION_FLAG.type,
          reason: CITATION_FLAG.reason,
          sectionTitle: CITATION_FLAG.sectionTitle,
          sectionKey: CITATION_FLAG.sectionKey,
          current: CITATION_FLAG.context.current,
          prev: CITATION_FLAG.context.prev,
          next: CITATION_FLAG.context.next,
          suggestion: CITATION_FLAG.suggestion,
        },
      }),
    });
    return realPost(req, { params: Promise.resolve({ paperId: PAPER_ID }) });
  }

  it("includes explain-first ordering instruction and flag reason on explain-type asks, omits it on non-explain asks", async () => {
    const explainRes = await postFlag("What does this flag mean?");
    expect(explainRes.status).toBe(200);
    const nonExplainRes = await postFlag("Can I cite a government report here?");
    expect(nonExplainRes.status).toBe(200);

    expect(grokCalls).toHaveLength(2);
    const explainPrompt = `${grokCalls[0]!.system}\n${grokCalls[0]!.user}`;
    const nonExplainPrompt = `${grokCalls[1]!.system}\n${grokCalls[1]!.user}`;

    expect(explainPrompt).toContain(CITATION_FLAG.reason);
    expect(explainPrompt).toMatch(/first sentence/i);
    expect(explainPrompt).toMatch(/explain_flag_reason/i);
    expect(nonExplainPrompt).not.toMatch(/explain_flag_reason/i);
    expect(nonExplainPrompt).not.toMatch(/Explain-first order/i);
  });

  it("deterministic explainFlag fallback for an explain ask opens with the reason text before any advice", () => {
    const reply = explainFlag(CITATION_FLAG, "Why was this flagged?");
    const cleanReason = CITATION_FLAG.reason.replace(/[.!?]+$/, "");
    expect(reply.startsWith(cleanReason)).toBe(true);
    expect(reply).toContain(CITATION_FLAG.context.current);
    expect(reply.trim().endsWith("?")).toBe(true);
  });
});

describe("Ride-along (d): Ask client timing instrumentation, clientTiming relay, Server-Timing header, and scrollIntoView", () => {
  it("is a safe no-op when performance is missing", async () => {
    const origPerf = globalThis.performance;
    Object.defineProperty(globalThis, "performance", {
      writable: true,
      configurable: true,
      value: undefined,
    });
    try {
      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: RequestInfo | URL) => {
          const url = typeof input === "string" ? input : input.toString();
          if (url.includes("/flow-checks/open")) {
            return new Response(JSON.stringify({ ok: true, phase: "flag", flag: CITATION_FLAG }), {
              status: 200,
            });
          }
          if (url.includes("/coach/answer")) {
            return new Response(JSON.stringify({ paras: ["Plain answer without perf."] }), { status: 200 });
          }
          return new Response(JSON.stringify({ examples: [] }), { status: 200 });
        }),
      );

      host = document.createElement("div");
      document.body.appendChild(host);
      root = createRoot(host);
      await act(async () => {
        root!.render(createElement(FlowChecksStage, { paperId: PAPER_ID, laterStep: "flow_checks" }));
      });
      await flush();

      const askBox = host.querySelector<HTMLTextAreaElement>("[data-flow-panel-reply]")!;
      const sendBtn = host.querySelector<HTMLButtonElement>("[data-flow-panel-send]")!;
      await act(async () => setTextarea(askBox, "What does this flag mean?"));
      await act(async () => sendBtn.click());
      await flush(60);

      expect(host.querySelector("[data-flow-pau-reply-item]")?.textContent).toContain("Plain answer without perf.");
      expect((globalThis as { __rwAskTimings?: unknown[] }).__rwAskTimings).toBeUndefined();
    } finally {
      Object.defineProperty(globalThis, "performance", {
        writable: true,
        configurable: true,
        value: origPerf,
      });
    }
  });

  it("records timings on globalThis.__rwAskTimings, sets data attributes, sends clientTiming on second Ask, and scrolls reply into view", async () => {
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
    const scrollSpy = vi.fn();
    Element.prototype.scrollIntoView = scrollSpy;
    const coachBodies: Record<string, unknown>[] = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("/flow-checks/open")) {
          return new Response(JSON.stringify({ ok: true, phase: "flag", flag: CITATION_FLAG }), {
            status: 200,
          });
        }
        if (url.includes("/coach/answer")) {
          coachBodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
          return new Response(JSON.stringify({ paras: [`Reply #${coachBodies.length}`] }), {
            status: 200,
            headers: { "Server-Timing": "auth;dur=10, load;dur=20, model;dur=300, persist;dur=15, total;dur=345" },
          });
        }
        return new Response(JSON.stringify({ examples: [] }), { status: 200 });
      }),
    );

    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(createElement(FlowChecksStage, { paperId: PAPER_ID, laterStep: "flow_checks" }));
    });
    await flush();

    // First Ask
    const askBox = host.querySelector<HTMLTextAreaElement>("[data-flow-panel-reply]")!;
    const sendBtn = host.querySelector<HTMLButtonElement>("[data-flow-panel-send]")!;
    await act(async () => setTextarea(askBox, "What does this flag mean?"));
    await act(async () => sendBtn.click());
    await flush(80);

    const firstItem = host.querySelector<HTMLElement>("[data-flow-pau-reply-item]")!;
    expect(firstItem).not.toBeNull();
    expect(firstItem.getAttribute("data-ask-total-ms")).toMatch(/^\d+$/);
    expect(firstItem.getAttribute("data-ask-ttfb-ms")).toMatch(/^\d+$/);
    expect(scrollSpy).toHaveBeenCalledWith(expect.objectContaining({ block: "nearest" }));

    const timings = (globalThis as { __rwAskTimings?: Record<string, unknown>[] }).__rwAskTimings;
    expect(Array.isArray(timings)).toBe(true);
    expect(timings!.length).toBeGreaterThanOrEqual(1);
    expect(typeof timings![0]!.clickToFetchMs).toBe("number");
    expect(typeof timings![0]!.ttfbMs).toBe("number");
    expect(typeof timings![0]!.bodyMs).toBe("number");
    expect(typeof timings![0]!.renderMs).toBe("number");
    expect(typeof timings![0]!.totalMs).toBe("number");
    expect(infoSpy.mock.calls.some((args) => String(args[0]).includes("[ask-timing]"))).toBe(true);
    expect(coachBodies[0]!.clientTiming).toBeUndefined();

    // Second Ask carries previous turn's clientTiming
    await act(async () => setTextarea(askBox, "Can I cite the hospital study here?"));
    await act(async () => sendBtn.click());
    await flush(80);
    expect(coachBodies).toHaveLength(2);
    expect(coachBodies[1]!.clientTiming).toEqual(
      expect.objectContaining({
        clickToFetchMs: expect.any(Number),
        ttfbMs: expect.any(Number),
        bodyMs: expect.any(Number),
        renderMs: expect.any(Number),
        totalMs: expect.any(Number),
      }),
    );
  });

  it("route logs clientPrev when valid, ignores malformed clientTiming without 400, and sets Server-Timing header", async () => {
    const logged: Record<string, unknown>[] = [];
    const infoSpy = vi.spyOn(console, "info").mockImplementation((tag: unknown, payload: unknown) => {
      if (tag === "[coach-answer]" && payload && typeof payload === "object") {
        logged.push(payload as Record<string, unknown>);
      }
    });

    const postWithTiming = async (clientTiming: unknown) => {
      const req = new Request(`http://localhost/api/papers/${PAPER_ID}/coach/answer`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "answer",
          stage: 3,
          section: CITATION_FLAG.sectionKey,
          message: "What does this flag mean?",
          ask: CITATION_FLAG.reason,
          flagContext: {
            id: CITATION_FLAG.id,
            type: CITATION_FLAG.type,
            reason: CITATION_FLAG.reason,
            sectionTitle: CITATION_FLAG.sectionTitle,
            sectionKey: CITATION_FLAG.sectionKey,
            current: CITATION_FLAG.context.current,
          },
          clientTiming,
        }),
      });
      return realPost(req, { params: Promise.resolve({ paperId: PAPER_ID }) });
    };

    const validRes = await postWithTiming({
      clickToFetchMs: 3,
      ttfbMs: 420,
      bodyMs: 4,
      renderMs: 16,
      totalMs: 443,
    });
    expect(validRes.status).toBe(200);
    const st = validRes.headers.get("server-timing") ?? "";
    expect(st).toMatch(/auth;dur=\d+/);
    expect(st).toMatch(/load;dur=\d+/);
    expect(st).toMatch(/model;dur=\d+/);
    expect(st).toMatch(/persist;dur=\d+/);
    expect(st).toMatch(/total;dur=\d+/);
    expect(logged[0]?.clientPrev).toEqual({
      clickToFetchMs: 3,
      ttfbMs: 420,
      bodyMs: 4,
      renderMs: 16,
      totalMs: 443,
    });

    // Malformed clientTiming is ignored gracefully (200 OK, no clientPrev logged)
    const malformedRes = await postWithTiming("not-an-object");
    expect(malformedRes.status).toBe(200);
    expect(logged[1]?.clientPrev).toBeUndefined();

    const badFieldsRes = await postWithTiming({ totalMs: "nan", ttfbMs: null });
    expect(badFieldsRes.status).toBe(200);
    expect(logged[2]?.clientPrev).toBeUndefined();

    infoSpy.mockRestore();
  });
});
