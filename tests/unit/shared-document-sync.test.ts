// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { SkeletonDock } from "@/components/skeleton/skeleton-dock";
import { publishSkeleton, useLiveSkeleton } from "@/lib/skeleton/live";
import {
  applySharedDocumentOps,
  flushSharedDocument,
  resetSharedDocumentStoreForTests,
  seedSharedDocument,
  useSharedDocument,
} from "@/lib/papers/use-shared-document";
import type { PaperSection } from "@/lib/skeleton/sections";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollIntoView = function () {};
globalThis.scrollTo = () => {};

const PAPER_ID = "88888888-1111-4111-8111-111111111111";
const DEMO_PAPER_ID = "demo-9999-4111-8111-111111111111";

const SECTIONS: PaperSection[] = [
  {
    id: "intro",
    kicker: null,
    title: "Introduction",
    group: "intro",
    sectionKey: "intro",
    completed: true,
    preview: [],
    notes: ["Lead with why sleep matters for teens."],
  },
  {
    id: "body1",
    kicker: null,
    title: "Body 1",
    group: "body",
    sectionKey: "body1",
    completed: true,
    preview: [],
    notes: ["Later bells improve first-period focus."],
  },
];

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

function setTextareaValue(el: HTMLTextAreaElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
  setter.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

async function flush(ms = 40) {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  resetSharedDocumentStoreForTests();
  publishSkeleton(PAPER_ID, null);
  publishSkeleton(DEMO_PAPER_ID, null);
});

afterEach(() => {
  unmount();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("shared document client sync, continuous auto-save, and silent Skeleton awareness", () => {
  it("renders zero Save buttons and zero confirm dialogs, auto-saves continuously, and updates chat subscriber silently", async () => {
    const patchCalls: { url: string; body: Record<string, unknown>; keepalive?: boolean }[] = [];
    const chatModelCalls: string[] = [];
    const confirmSpy = vi.spyOn(globalThis, "confirm");

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("/document") && init?.method === "PATCH") {
          const parsed = JSON.parse(String(init.body ?? "{}")) as Record<string, unknown>;
          patchCalls.push({ url, body: parsed, keepalive: init.keepalive });
          return new Response(
            JSON.stringify({
              ok: true,
              merged: false,
              studentWon: false,
              version: 2,
              document: {
                v: 1,
                paperId: PAPER_ID,
                version: 2,
                title: "Later School Starts",
                titleUpdatedBy: "student",
                sections: [
                  {
                    id: "intro",
                    title: "Introduction",
                    role: "intro",
                    order: 0,
                    status: "confirmed",
                    prose: "Revised intro sentence from Skeleton.",
                    sentences: [
                      {
                        id: "s1",
                        text: "Revised intro sentence from Skeleton.",
                        order: 0,
                        sourceIdeaIds: [],
                        updatedAt: "2026-12-13T10:01:00.000Z",
                        updatedBy: "student",
                      },
                    ],
                    notes: [],
                    sectionVersion: 2,
                    lastStudentEditAt: "2026-12-13T10:01:00.000Z",
                    updatedAt: "2026-12-13T10:01:00.000Z",
                    updatedBy: "student",
                  },
                ],
                updatedAt: "2026-12-13T10:01:00.000Z",
                updatedBy: "student",
              },
            }),
            { status: 200 },
          );
        }
        if (url.includes("/document")) {
          return new Response(
            JSON.stringify({
              ok: true,
              version: 1,
              document: {
                v: 1,
                paperId: PAPER_ID,
                version: 1,
                title: "Later School Starts",
                titleUpdatedBy: "student",
                sections: [
                  {
                    id: "intro",
                    title: "Introduction",
                    role: "intro",
                    order: 0,
                    status: "confirmed",
                    prose: "Original intro sentence.",
                    sentences: [
                      {
                        id: "s1",
                        text: "Original intro sentence.",
                        order: 0,
                        sourceIdeaIds: [],
                        updatedAt: "2026-12-13T10:00:00.000Z",
                        updatedBy: "student",
                      },
                    ],
                    notes: [],
                    sectionVersion: 1,
                    lastStudentEditAt: "2026-12-13T10:00:00.000Z",
                    updatedAt: "2026-12-13T10:00:00.000Z",
                    updatedBy: "student",
                  },
                ],
                updatedAt: "2026-12-13T10:00:00.000Z",
                updatedBy: "student",
              },
            }),
            { status: 200 },
          );
        }
        if (url.includes("/autosave")) {
          return new Response(
            JSON.stringify({
              drafts: [{ fieldKey: "draft:intro", text: "Original intro sentence." }],
              resume: null,
              session: null,
              sentenceRecords: {},
            }),
            { status: 200 },
          );
        }
        if (url.includes("/skeleton")) {
          return new Response(JSON.stringify({ view: null, building: false }), { status: 200 });
        }
        if (url.includes("/chat") || url.includes("/stance") || url.includes("/coach")) {
          chatModelCalls.push(url);
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }),
    );

    const chatTurns: string[] = [];
    function ChatMirrorSubscriber() {
      const { document: doc } = useSharedDocument(PAPER_ID, { demoMode: false });
      const live = useLiveSkeleton(PAPER_ID);
      const introProse = doc.sections.filter((s) => s.id === "intro")[0]?.prose ?? "";
      return createElement(
        "div",
        { "data-chat-subscriber": "true" },
        createElement("span", { "data-chat-prose": "true" }, introProse),
        createElement("span", { "data-live-prose": "true" }, live?.drafts?.intro ?? ""),
        createElement("span", { "data-chat-turns": "true" }, String(chatTurns.length)),
      );
    }

    publishSkeleton(PAPER_ID, {
      view: null,
      words: {},
      rows: SECTIONS,
      drafts: { intro: "Original intro sentence." },
      sentenceRecords: {},
    });

    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);

    await act(async () => {
      root!.render(
        createElement(
          "div",
          null,
          createElement(ChatMirrorSubscriber),
          createElement(SkeletonDock, { paperId: PAPER_ID, stage: 2, paperStage: 2, demoMode: false }),
        ),
      );
    });
    await flush();

    // Open Skeleton -> expand Intro -> tap sentence 0 -> open hand edit
    await act(async () => {
      host!.querySelector<HTMLButtonElement>("[data-skeleton-open]")!.click();
    });
    await flush();
    await act(async () => {
      document.querySelector<HTMLButtonElement>('[data-skeleton-block="intro"]')!.click();
    });
    await act(async () => {
      document.querySelector<HTMLButtonElement>('[data-skeleton-sentence="0"]')!.click();
    });
    await act(async () => {
      document.querySelector<HTMLButtonElement>("[data-skeleton-edit-sentence]")!.click();
    });

    // Zero Save buttons anywhere in Skeleton edit view
    expect(document.querySelector("[data-skeleton-hand-save]")).toBeNull();
    const saveButtons = [...document.querySelectorAll("button")].filter((btn) =>
      /^save$/i.test((btn.textContent ?? "").trim()),
    );
    expect(saveButtons).toHaveLength(0);

    // Type an edit and blur -> auto-saves and updates chat subscriber silently!
    const box = document.querySelector<HTMLTextAreaElement>("[data-skeleton-hand-input]")!;
    await act(async () => {
      box.focus();
      setTextareaValue(box, "Revised intro sentence from Skeleton.");
    });
    await act(async () => {
      box.blur();
    });
    await flush();

    expect(host.querySelector("[data-chat-prose]")?.textContent).toBe(
      "Revised intro sentence from Skeleton.",
    );
    expect(host.querySelector("[data-live-prose]")?.textContent).toBe(
      "Revised intro sentence from Skeleton.",
    );
    expect(host.querySelector("[data-chat-turns]")?.textContent).toBe("0");
    expect(chatModelCalls).toEqual([]);
    expect(patchCalls.length).toBeGreaterThanOrEqual(1);

    // Back / close never invokes confirm()
    await act(async () => {
      document.querySelector<HTMLButtonElement>("[data-skeleton-back]")!.click();
    });
    expect(confirmSpy).not.toHaveBeenCalled();
    confirmSpy.mockRestore();
  });

  it("persists edits across reload in demo mode and replays unacknowledged edits in live mode", async () => {
    // Demo mode: edit -> unmount + clear memory store -> remount recovers edited prose from localStorage
    seedSharedDocument(DEMO_PAPER_ID, {
      title: "Demo Paper",
      sections: [{ id: "body1", title: "Body 1", role: "body", status: "confirmed", prose: "Initial demo line." }],
      demoMode: true,
    });
    applySharedDocumentOps(
      DEMO_PAPER_ID,
      [{ type: "set_section_prose", sectionId: "body1", prose: "Edited demo sentence kept on reload." }],
      { demoMode: true },
    );

    // Simulate full page reload by clearing in-memory map
    resetSharedDocumentStoreForTests();

    function DemoReader() {
      const { document: doc } = useSharedDocument(DEMO_PAPER_ID, { demoMode: true });
      const prose = doc.sections.filter((s) => s.id === "body1")[0]?.prose ?? "";
      return createElement("div", { "data-demo-prose": "true" }, prose);
    }

    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(createElement(DemoReader));
    });
    expect(host.querySelector("[data-demo-prose]")?.textContent).toBe(
      "Edited demo sentence kept on reload.",
    );
    unmount();

    // Live mode reload recovery + concurrent Pau edit: student's pending edit survives and replays cleanly
    const replayedPatches: Record<string, unknown>[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("/document") && init?.method === "PATCH") {
          const body = JSON.parse(String(init.body ?? "{}")) as Record<string, unknown>;
          replayedPatches.push(body);
          return new Response(
            JSON.stringify({
              ok: true,
              merged: true,
              studentWon: true,
              version: 3,
              document: {
                v: 1,
                paperId: PAPER_ID,
                version: 3,
                title: "Recovered Paper",
                titleUpdatedBy: "student",
                sections: [
                  {
                    id: "body1",
                    title: "Body 1",
                    role: "body",
                    order: 0,
                    status: "confirmed",
                    prose: "Unsent student edit survived reload.",
                    sentences: [
                      {
                        id: "s1",
                        text: "Unsent student edit survived reload.",
                        order: 0,
                        sourceIdeaIds: [],
                        updatedAt: "2026-12-13T10:02:00.000Z",
                        updatedBy: "student",
                      },
                    ],
                    notes: [{ id: "n1", text: "Pau note", updatedAt: "2026-12-13T10:01:00.000Z", updatedBy: "pau" }],
                    sectionVersion: 3,
                    lastStudentEditAt: "2026-12-13T10:02:00.000Z",
                    updatedAt: "2026-12-13T10:02:00.000Z",
                    updatedBy: "student",
                  },
                ],
                updatedAt: "2026-12-13T10:02:00.000Z",
                updatedBy: "student",
              },
            }),
            { status: 200 },
          );
        }
        if (url.includes("/document")) {
          // Server has a newer version from Pau while student's edit was still pending locally
          return new Response(
            JSON.stringify({
              ok: true,
              version: 2,
              document: {
                v: 1,
                paperId: PAPER_ID,
                version: 2,
                title: "Recovered Paper",
                titleUpdatedBy: "pau",
                sections: [
                  {
                    id: "body1",
                    title: "Body 1",
                    role: "body",
                    order: 0,
                    status: "confirmed",
                    prose: "Older server prose.",
                    sentences: [
                      {
                        id: "s1",
                        text: "Older server prose.",
                        order: 0,
                        sourceIdeaIds: [],
                        updatedAt: "2026-12-13T10:00:00.000Z",
                        updatedBy: "student",
                      },
                    ],
                    notes: [{ id: "n1", text: "Pau note", updatedAt: "2026-12-13T10:01:00.000Z", updatedBy: "pau" }],
                    sectionVersion: 2,
                    lastStudentEditAt: "2026-12-13T10:00:00.000Z",
                    updatedAt: "2026-12-13T10:01:00.000Z",
                    updatedBy: "pau",
                  },
                ],
                updatedAt: "2026-12-13T10:01:00.000Z",
                updatedBy: "pau",
              },
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }),
    );

    resetSharedDocumentStoreForTests();
    applySharedDocumentOps(
      PAPER_ID,
      [{ type: "set_section_prose", sectionId: "body1", prose: "Unsent student edit survived reload." }],
      { demoMode: false, immediate: false },
    );
    // Simulate reload before debounce flushed
    resetSharedDocumentStoreForTests();

    function LiveReloadReader() {
      const { document: doc } = useSharedDocument(PAPER_ID, { demoMode: false });
      const prose = doc.sections.filter((s) => s.id === "body1")[0]?.prose ?? "";
      return createElement("div", { "data-live-reloaded": "true" }, prose);
    }

    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(createElement(LiveReloadReader));
    });
    await flush(60);

    expect(host.querySelector("[data-live-reloaded]")?.textContent).toBe(
      "Unsent student edit survived reload.",
    );
    expect(replayedPatches.length).toBeGreaterThanOrEqual(1);
    expect(host.querySelector('[role="alertdialog"]')).toBeNull();
    await flushSharedDocument(PAPER_ID);
  });
});
