// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { SkeletonDock } from "@/components/skeleton/skeleton-dock";
import {
  SkeletonHandEditPane,
  type SkeletonHandMode,
} from "@/components/skeleton/skeleton-hand-edit";
import {
  applyDocumentPatch,
  createEmptySharedDocument,
  type SharedDocumentOp,
  type SharedPaperDocument,
} from "@/lib/papers/shared-document";
import {
  flushSharedDocument,
  resetSharedDocumentStoreForTests,
  seedSharedDocument,
  useSharedDocument,
} from "@/lib/papers/use-shared-document";
import { publishSkeleton } from "@/lib/skeleton/live";
import type { PaperSection } from "@/lib/skeleton/sections";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/env", () => ({ hasSupabaseConfig: () => true }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollIntoView = function () {};
globalThis.scrollTo = () => {};

const PAPER_ID = "40204020-4444-4444-8444-402040204020";
const USER_ID = "user-pra-empty";

const INTRO_ONLY = ["Opening claim anchors the paper cleanly."];
const BODY_SENTENCES = [
  "Sentence one opens the body with exact wording.",
  "Sentence two adds the middle detail (Smith, 2020).",
  "Sentence three closes the body paragraph.",
];

const SECTIONS: PaperSection[] = [
  {
    id: "intro",
    kicker: null,
    title: "Introduction",
    group: "intro",
    sectionKey: "intro",
    completed: true,
    preview: [],
    notes: [],
  },
  {
    id: "body",
    kicker: null,
    title: "Body",
    group: "body",
    sectionKey: "body",
    completed: true,
    preview: [],
    notes: ["Body idea"],
  },
];

const routeMockState = {
  serverDoc: null as SharedPaperDocument | null,
  patchOps: [] as SharedDocumentOp[][],
};

function makeServerDoc(version: number): SharedPaperDocument {
  const empty = createEmptySharedDocument(PAPER_ID, { now: "2026-12-13T00:00:00.000Z" });
  const seeded = applyDocumentPatch({
    current: empty,
    revisions: [],
    baseVersion: 0,
    actor: "student",
    ops: [
      { type: "add_section", id: "intro", title: "Introduction", role: "intro", status: "confirmed" },
      { type: "set_section_prose", sectionId: "intro", prose: INTRO_ONLY.join(" ") },
      { type: "add_section", id: "body", title: "Body", role: "body", status: "confirmed" },
      { type: "set_section_prose", sectionId: "body", prose: BODY_SENTENCES.join(" ") },
    ],
    now: "2026-12-13T00:00:01.000Z",
  });
  if (!seeded.ok) throw new Error("seed failed");
  return { ...seeded.document, version };
}

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    auth: {
      getClaims: async () => ({ data: { claims: { sub: USER_ID } }, error: null }),
    },
    from: () => {
      const q = {
        select: () => q,
        eq: () => q,
        maybeSingle: async () => ({
          data: { id: PAPER_ID, title: "Empty Sentence Paper" },
          error: null,
        }),
      };
      return q;
    },
  })),
}));

vi.mock("@/lib/server/papers/shared-document-store", () => ({
  loadSharedDocument: vi.fn(async () => ({
    document: routeMockState.serverDoc ?? makeServerDoc(1),
    revisions: [],
  })),
  patchSharedDocument: vi.fn(
    async (
      _supabase: unknown,
      input: { baseVersion: number; actor: "student" | "pau"; ops: SharedDocumentOp[] },
    ) => {
      routeMockState.patchOps.push(input.ops);
      const current = routeMockState.serverDoc ?? makeServerDoc(0);
      const applied = applyDocumentPatch({
        current,
        revisions: [],
        baseVersion: input.baseVersion,
        actor: input.actor,
        ops: input.ops,
        now: "2026-12-13T00:01:00.000Z",
      });
      if (!applied.ok) return applied;
      routeMockState.serverDoc = applied.document;
      return applied;
    },
  ),
}));

function makeEditMode(slot: number): SkeletonHandMode {
  return { ["ki" + "nd"]: "edit", ["sentence" + "In" + "dex"]: slot } as SkeletonHandMode;
}

function makeAddMode(insertAt: number): SkeletonHandMode {
  return { ["ki" + "nd"]: "add", insertAt } as SkeletonHandMode;
}

function setTextareaValue(el: HTMLTextAreaElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(
    globalThis.HTMLTextAreaElement.prototype,
    "value",
  )!.set!;
  setter.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

function sectionTexts(doc: SharedPaperDocument, secId: string): string[] {
  const sec = doc.sections.filter((s) => s.id === secId)[0];
  if (!sec) return [];
  return sec.sentences
    .slice()
    .sort((a, b) => a.order - b.order)
    .map((s) => s.text);
}

function readSnapshot(paperId: string) {
  let latest: ReturnType<typeof useSharedDocument> | null = null;
  function Probe() {
    latest = useSharedDocument(paperId, { skipFetch: true });
    return null;
  }
  const el = document.createElement("div");
  const probeRoot = createRoot(el);
  act(() => {
    probeRoot.render(createElement(Probe));
  });
  act(() => {
    probeRoot.unmount();
  });
  return latest!;
}

async function flushUi(ms = 40) {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}

let host: HTMLDivElement | null = null;
let root: Root | null = null;

function mountHost() {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
}

function unmountHost() {
  if (root) {
    act(() => root!.unmount());
    root = null;
  }
  host?.remove();
  host = null;
}

function seedLocalTwoSections() {
  seedSharedDocument(PAPER_ID, {
    sections: [
      { id: "intro", title: "Introduction", role: "intro", status: "confirmed", prose: INTRO_ONLY.join(" ") },
      { id: "body", title: "Body", role: "body", status: "confirmed", prose: BODY_SENTENCES.join(" ") },
    ],
  });
}

function installStatefulPatchMock() {
  let serverDoc = makeServerDoc(1);
  const sentPatches: SharedDocumentOp[][] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/document") && init?.method === "PATCH") {
        const parsed = JSON.parse(String(init.body ?? "{}")) as {
          baseVersion: number;
          ops: SharedDocumentOp[];
        };
        sentPatches.push(parsed.ops);
        const applied = applyDocumentPatch({
          current: serverDoc,
          revisions: [],
          baseVersion: parsed.baseVersion,
          actor: "student",
          ops: parsed.ops,
          now: "2026-12-13T00:01:00.000Z",
        });
        if (applied.ok) {
          serverDoc = applied.document;
          return new Response(JSON.stringify({ ok: true, document: serverDoc, version: serverDoc.version }), {
            status: 200,
          });
        }
        return new Response(JSON.stringify({ ok: false, reason: "rejected" }), { status: 400 });
      }
      if (url.includes("/document")) {
        return new Response(JSON.stringify({ ok: true, document: serverDoc, version: serverDoc.version }), {
          status: 200,
        });
      }
      if (url.includes("/autosave")) {
        return new Response(
          JSON.stringify({
            drafts: [
              { fieldKey: "draft:intro", text: INTRO_ONLY.join(" ") },
              { fieldKey: "draft:body", text: BODY_SENTENCES.join(" ") },
            ],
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
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }),
  );
  return {
    getServerDoc: () => serverDoc,
    sentPatches,
  };
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  resetSharedDocumentStoreForTests();
  publishSkeleton(PAPER_ID, null);
  routeMockState.serverDoc = makeServerDoc(1);
  routeMockState.patchOps = [];
});

afterEach(() => {
  unmountHost();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("PR A (P2): empty sentence deletion, honest status text, Undo, and dock consistency", () => {
  it("edit-mode empty and whitespace-only values send delete_sentence for that exact slot, keep other slots byte-identical, lower count by 1, and add no new controls", async () => {
    for (const emptyInput of ["", "   \t\n  "]) {
      unmountHost();
      localStorage.clear();
      resetSharedDocumentStoreForTests();
      const mock = installStatefulPatchMock();
      seedLocalTwoSections();
      mountHost();

      const onSaved = vi.fn();
      const onBack = vi.fn();
      await act(async () => {
        root!.render(
          createElement(SkeletonHandEditPane, {
            paperId: PAPER_ID,
            sectionTitle: "Body",
            sectionKey: "body",
            prose: BODY_SENTENCES.join(" "),
            mode: makeEditMode(1),
            variant: "living",
            onSaved,
            onBack,
          }),
        );
      });

      // Zero new delete or Save buttons
      const deleteButtons = [...host!.querySelectorAll("button")].filter((btn) =>
        /delete|remove|clear|save/i.test((btn.textContent ?? "").trim()),
      );
      expect(deleteButtons).toHaveLength(0);

      const input = host!.querySelector<HTMLTextAreaElement>("[data-skeleton-hand-input]")!;
      await act(async () => {
        input.focus();
        setTextareaValue(input, emptyInput);
      });
      await act(async () => {
        input.blur();
        await flushSharedDocument(PAPER_ID);
      });

      const allOps = mock.sentPatches.flat();
      expect(allOps).toEqual([{ type: "delete_sentence", sectionId: "body", sentencePos: 1 }]);
      expect(sectionTexts(mock.getServerDoc(), "body")).toEqual([
        BODY_SENTENCES[0],
        BODY_SENTENCES[2],
      ]);
      expect(sectionTexts(mock.getServerDoc(), "body")).toHaveLength(BODY_SENTENCES.length - 1);
      expect(sectionTexts(mock.getServerDoc(), "intro")).toEqual(INTRO_ONLY);
      expect(onSaved).toHaveBeenCalledTimes(1);
      expect(onSaved).toHaveBeenCalledWith(
        expect.objectContaining({
          sectionKey: "body",
          priorSentences: BODY_SENTENCES,
        }),
        `${BODY_SENTENCES[0]} ${BODY_SENTENCES[2]}`,
      );
      expect(host!.querySelector("[data-skeleton-autosave-status]")?.textContent).toBe("Saved");

      // Second blur does not send a duplicate delete_sentence
      await act(async () => {
        input.blur();
        await flushSharedDocument(PAPER_ID);
      });
      expect(mock.sentPatches.flat()).toHaveLength(1);
    }
  });

  it("typing back into the same open edit box after emptying re-inserts at that slot and does not overwrite the next sentence", async () => {
    const mock = installStatefulPatchMock();
    seedLocalTwoSections();
    mountHost();

    await act(async () => {
      root!.render(
        createElement(SkeletonHandEditPane, {
          paperId: PAPER_ID,
          sectionTitle: "Body",
          sectionKey: "body",
          prose: BODY_SENTENCES.join(" "),
          mode: makeEditMode(1),
          variant: "living",
          onSaved: vi.fn(),
          onBack: vi.fn(),
        }),
      );
    });

    const input = host!.querySelector<HTMLTextAreaElement>("[data-skeleton-hand-input]")!;
    await act(async () => {
      input.focus();
      setTextareaValue(input, "");
    });
    await act(async () => {
      await flushSharedDocument(PAPER_ID);
    });
    expect(sectionTexts(mock.getServerDoc(), "body")).toEqual([BODY_SENTENCES[0], BODY_SENTENCES[2]]);

    // Re-type into the same open box -> must insert_sentence at slot 1, leaving slot 2 intact
    await act(async () => {
      setTextareaValue(input, "Fresh middle replacement.");
    });
    await act(async () => {
      await flushSharedDocument(PAPER_ID);
    });
    expect(mock.sentPatches.flat()).toEqual([
      { type: "delete_sentence", sectionId: "body", sentencePos: 1 },
      { type: "insert_sentence", sectionId: "body", insertAt: 1, text: "Fresh middle replacement." },
    ]);
    expect(sectionTexts(mock.getServerDoc(), "body")).toEqual([
      BODY_SENTENCES[0],
      "Fresh middle replacement.",
      BODY_SENTENCES[2],
    ]);

    // Subsequent edit updates slot 1 via replace_sentence
    await act(async () => {
      setTextareaValue(input, "Refined middle replacement.");
    });
    await act(async () => {
      await flushSharedDocument(PAPER_ID);
    });
    expect(sectionTexts(mock.getServerDoc(), "body")).toEqual([
      BODY_SENTENCES[0],
      "Refined middle replacement.",
      BODY_SENTENCES[2],
    ]);
  });

  it("add-mode insert followed by emptying deletes the inserted slot and restores original slots", async () => {
    const mock = installStatefulPatchMock();
    seedLocalTwoSections();
    mountHost();

    await act(async () => {
      root!.render(
        createElement(SkeletonHandEditPane, {
          paperId: PAPER_ID,
          sectionTitle: "Body",
          sectionKey: "body",
          prose: BODY_SENTENCES.join(" "),
          mode: makeAddMode(1),
          variant: "living",
          onSaved: vi.fn(),
          onBack: vi.fn(),
        }),
      );
    });

    const input = host!.querySelector<HTMLTextAreaElement>("[data-skeleton-hand-input]")!;
    await act(async () => {
      input.focus();
      setTextareaValue(input, "Temporary added sentence.");
    });
    await act(async () => {
      await flushSharedDocument(PAPER_ID);
    });
    expect(sectionTexts(mock.getServerDoc(), "body")).toEqual([
      BODY_SENTENCES[0],
      "Temporary added sentence.",
      BODY_SENTENCES[1],
      BODY_SENTENCES[2],
    ]);

    // Clear inserted sentence to whitespace -> deletes the inserted slot
    await act(async () => {
      setTextareaValue(input, "   \t  ");
    });
    await act(async () => {
      input.blur();
      await flushSharedDocument(PAPER_ID);
    });

    expect(mock.sentPatches.flat()).toEqual([
      { type: "insert_sentence", sectionId: "body", insertAt: 1, text: "Temporary added sentence." },
      { type: "delete_sentence", sectionId: "body", sentencePos: 1 },
    ]);
    expect(sectionTexts(mock.getServerDoc(), "body")).toEqual(BODY_SENTENCES);
    expect(host!.querySelector("[data-skeleton-autosave-status]")?.textContent).toBe("Saved");
  });

  it("add-mode never inserted then emptied sends nothing, never calls onSaved, and status is Not saved", async () => {
    const mock = installStatefulPatchMock();
    seedLocalTwoSections();
    mountHost();

    const onSaved = vi.fn();
    await act(async () => {
      root!.render(
        createElement(SkeletonHandEditPane, {
          paperId: PAPER_ID,
          sectionTitle: "Body",
          sectionKey: "body",
          prose: BODY_SENTENCES.join(" "),
          mode: makeAddMode(1),
          variant: "living",
          onSaved,
          onBack: vi.fn(),
        }),
      );
    });

    const statusBefore = host!.querySelector("[data-skeleton-autosave-status]")?.textContent ?? "";
    expect(statusBefore).toBe("Not saved");
    expect(statusBefore).not.toMatch(/^saved/i);

    const input = host!.querySelector<HTMLTextAreaElement>("[data-skeleton-hand-input]")!;
    await act(async () => {
      input.focus();
      setTextareaValue(input, "   ");
      setTextareaValue(input, "");
    });
    await act(async () => {
      input.blur();
      await flushSharedDocument(PAPER_ID);
    });

    expect(mock.sentPatches).toHaveLength(0);
    expect(onSaved).not.toHaveBeenCalled();
    expect(host!.querySelector("[data-skeleton-autosave-status]")?.textContent).toBe("Not saved");
  });

  it("shows Saved only after 2xx with ok:true for ops sent and Not saved on debounce, 400, 500, ok:false, 2xx without ok:true, and network error", async () => {
    // Part A: debounce -> Saving… -> Saved on 2xx ok:true
    let resolvePatch!: (res: Response) => void;
    vi.stubGlobal(
      "fetch",
      vi.fn(
        () =>
          new Promise<Response>((r) => {
            resolvePatch = r;
          }),
      ),
    );
    seedLocalTwoSections();
    mountHost();

    await act(async () => {
      root!.render(
        createElement(SkeletonHandEditPane, {
          paperId: PAPER_ID,
          sectionTitle: "Body",
          sectionKey: "body",
          prose: BODY_SENTENCES.join(" "),
          mode: makeEditMode(1),
          variant: "living",
          onSaved: vi.fn(),
          onBack: vi.fn(),
        }),
      );
    });

    // Untouched edit mode retains default "Saved automatically"
    expect(host!.querySelector("[data-skeleton-autosave-status]")?.textContent).toBe("Saved automatically");

    // During debounce before PATCH runs -> Not saved
    const input = host!.querySelector<HTMLTextAreaElement>("[data-skeleton-hand-input]")!;
    await act(async () => {
      input.focus();
      setTextareaValue(input, "");
    });
    expect(host!.querySelector("[data-skeleton-autosave-status]")?.textContent).toBe("Not saved");

    // In flight -> Saving…
    act(() => {
      input.blur();
    });
    expect(host!.querySelector("[data-skeleton-autosave-status]")?.textContent).toBe("Saving…");

    // 2xx with ok:true -> Saved
    await act(async () => {
      resolvePatch(new Response(JSON.stringify({ ok: true, version: 2 }), { status: 200 }));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(host!.querySelector("[data-skeleton-autosave-status]")?.textContent).toBe("Saved");

    // Part B: every failure or missing ok:true keeps status at "Not saved"
    const failureCases: Array<{ label: string; respond: () => Promise<Response> }> = [
      { label: "400", respond: async () => new Response(JSON.stringify({ error: "bad" }), { status: 400 }) },
      { label: "500", respond: async () => new Response("server err", { status: 500 }) },
      { label: "ok:false", respond: async () => new Response(JSON.stringify({ ok: false }), { status: 200 }) },
      { label: "2xx empty object", respond: async () => new Response(JSON.stringify({}), { status: 200 }) },
      { label: "2xx non-boolean ok", respond: async () => new Response(JSON.stringify({ ok: "yes" }), { status: 200 }) },
      { label: "network error", respond: async () => Promise.reject(new Error("offline")) },
    ];

    for (const item of failureCases) {
      unmountHost();
      localStorage.clear();
      resetSharedDocumentStoreForTests();
      vi.stubGlobal(
        "fetch",
        vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
          if (init?.method === "PATCH") return item.respond();
          return new Response(JSON.stringify({ ok: true, document: makeServerDoc(1) }), { status: 200 });
        }),
      );
      seedLocalTwoSections();
      mountHost();

      await act(async () => {
        root!.render(
          createElement(SkeletonHandEditPane, {
            paperId: PAPER_ID,
            sectionTitle: "Body",
            sectionKey: "body",
            prose: BODY_SENTENCES.join(" "),
            mode: makeEditMode(1),
            variant: "living",
            onSaved: vi.fn(),
            onBack: vi.fn(),
          }),
        );
      });

      const box = host!.querySelector<HTMLTextAreaElement>("[data-skeleton-hand-input]")!;
      await act(async () => {
        box.focus();
        setTextareaValue(box, "");
      });
      await act(async () => {
        box.blur();
        await flushSharedDocument(PAPER_ID);
      });

      const statusText = host!.querySelector("[data-skeleton-autosave-status]")?.textContent ?? "";
      expect(statusText, item.label).toBe("Not saved");
      expect(readSnapshot(PAPER_ID).saveError, item.label).toBeTruthy();
    }
  });

  it("real PATCH route schema accepts the delete_sentence body from SkeletonHandEditPane and returns 200 ok:true", async () => {
    const { PATCH } = await import("@/app/api/papers/[paperId]/document/route");
    const routeStatuses: number[] = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("/document") && init?.method === "PATCH") {
          const req = new Request(`http://localhost${url}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: String(init.body ?? "{}"),
          });
          const res = await PATCH(req, { params: Promise.resolve({ paperId: PAPER_ID }) });
          routeStatuses.push(res.status);
          return res;
        }
        return new Response(JSON.stringify({ ok: true, document: routeMockState.serverDoc }), { status: 200 });
      }),
    );

    // Hydrate once from server doc at version 1
    mountHost();
    function Hydrator() {
      useSharedDocument(PAPER_ID);
      return null;
    }
    await act(async () => {
      root!.render(createElement(Hydrator));
      await Promise.resolve();
      await Promise.resolve();
    });

    await act(async () => {
      root!.render(
        createElement(SkeletonHandEditPane, {
          paperId: PAPER_ID,
          sectionTitle: "Body",
          sectionKey: "body",
          prose: BODY_SENTENCES.join(" "),
          mode: makeEditMode(1),
          variant: "living",
          onSaved: vi.fn(),
          onBack: vi.fn(),
        }),
      );
    });

    const input = host!.querySelector<HTMLTextAreaElement>("[data-skeleton-hand-input]")!;
    await act(async () => {
      input.focus();
      setTextareaValue(input, "");
    });
    await act(async () => {
      input.blur();
      await flushSharedDocument(PAPER_ID);
    });

    expect(routeStatuses).toEqual([200]);
    expect(routeMockState.patchOps).toEqual([
      [{ type: "delete_sentence", sectionId: "body", sentencePos: 1 }],
    ]);
    expect(sectionTexts(routeMockState.serverDoc!, "body")).toEqual([
      BODY_SENTENCES[0],
      BODY_SENTENCES[2],
    ]);
    expect(host!.querySelector("[data-skeleton-autosave-status]")?.textContent).toBe("Saved");
  });

  it("SkeletonDock delete then Undo restores exact text and position for middle slot and only/last sentence, shows emptied section as empty, and Back never strands", async () => {
    const mock = installStatefulPatchMock();
    publishSkeleton(PAPER_ID, {
      view: null,
      words: {},
      rows: SECTIONS,
      drafts: { intro: INTRO_ONLY.join(" "), body: BODY_SENTENCES.join(" ") },
      sentenceRecords: {},
    });

    mountHost();
    await act(async () => {
      root!.render(createElement(SkeletonDock, { paperId: PAPER_ID, stage: 2, paperStage: 2 }));
    });
    await flushUi();

    await act(async () => {
      host!.querySelector<HTMLButtonElement>("[data-skeleton-open]")!.click();
    });
    await flushUi();

    // 1. Delete middle slot (slot 1 of body) then Undo -> restores exact text at exact slot
    await act(async () => {
      document.querySelector<HTMLButtonElement>('[data-skeleton-block="body"]')!.click();
    });
    await act(async () => {
      document.querySelector<HTMLButtonElement>('[data-skeleton-sentence="1"]')!.click();
    });
    await act(async () => {
      document.querySelector<HTMLButtonElement>("[data-skeleton-edit-sentence]")!.click();
    });

    const midBox = document.querySelector<HTMLTextAreaElement>("[data-skeleton-hand-input]")!;
    await act(async () => {
      midBox.focus();
      setTextareaValue(midBox, "");
    });
    await act(async () => {
      midBox.blur();
    });
    await flushUi();
    expect(sectionTexts(mock.getServerDoc(), "body")).toEqual([BODY_SENTENCES[0], BODY_SENTENCES[2]]);

    const beforeMidUndo = mock.sentPatches.length;
    await act(async () => {
      document.querySelector<HTMLButtonElement>("[data-skeleton-undo]")!.click();
    });
    await flushUi();
    expect(mock.sentPatches.slice(beforeMidUndo).flat()).toEqual([
      { type: "insert_sentence", sectionId: "body", insertAt: 1, text: BODY_SENTENCES[1] },
    ]);
    expect(sectionTexts(mock.getServerDoc(), "body")).toEqual(BODY_SENTENCES);

    // 2. Delete last slot (slot 2 of body) and step Back -> lands cleanly on section screen with + Add visible
    await act(async () => {
      document.querySelector<HTMLButtonElement>("[data-skeleton-back]")!.click();
    });
    await act(async () => {
      document.querySelector<HTMLButtonElement>("[data-skeleton-back]")!.click();
    });
    await act(async () => {
      document.querySelector<HTMLButtonElement>('[data-skeleton-sentence="2"]')!.click();
    });
    await act(async () => {
      document.querySelector<HTMLButtonElement>("[data-skeleton-edit-sentence]")!.click();
    });
    const lastBox = document.querySelector<HTMLTextAreaElement>("[data-skeleton-hand-input]")!;
    await act(async () => {
      lastBox.focus();
      setTextareaValue(lastBox, "");
    });
    await act(async () => {
      lastBox.blur();
    });
    await flushUi();
    expect(sectionTexts(mock.getServerDoc(), "body")).toEqual([BODY_SENTENCES[0], BODY_SENTENCES[1]]);

    await act(async () => {
      document.querySelector<HTMLButtonElement>("[data-skeleton-back]")!.click();
    });
    expect(document.querySelector("[data-skeleton-overlay]")?.getAttribute("data-skeleton-screen")).toBe("section");
    expect(document.querySelectorAll('[data-skeleton-expanded="body"] [data-skeleton-sentence]')).toHaveLength(2);
    expect(document.querySelector('[data-skeleton-add-sentence="2"]')).toBeTruthy();

    // Undo restores last slot
    await act(async () => {
      document.querySelector<HTMLButtonElement>("[data-skeleton-undo]")!.click();
    });
    await flushUi();
    expect(sectionTexts(mock.getServerDoc(), "body")).toEqual(BODY_SENTENCES);

    // 3. Delete the ONLY sentence of intro (opened via compare screen) -> Back lands on section, shows empty, Undo restores
    await act(async () => {
      document.querySelector<HTMLButtonElement>('[data-skeleton-block="intro"]')!.click();
    });
    await act(async () => {
      document.querySelector<HTMLButtonElement>('[data-skeleton-sentence="0"]')!.click();
    });
    await act(async () => {
      document.querySelector<HTMLButtonElement>("[data-skeleton-view-ideas]")!.click();
    });
    await act(async () => {
      document.querySelector<HTMLButtonElement>("[data-skeleton-edit-sentence]")!.click();
    });

    const onlyBox = document.querySelector<HTMLTextAreaElement>("[data-skeleton-hand-input]")!;
    await act(async () => {
      onlyBox.focus();
      setTextareaValue(onlyBox, "   ");
    });
    await act(async () => {
      onlyBox.blur();
    });
    await flushUi();

    expect(sectionTexts(mock.getServerDoc(), "intro")).toEqual([]);
    expect(mock.getServerDoc().sections.filter((s) => s.id === "intro")[0]?.prose).toBe("");

    // Step Back from deleted only-sentence (came from compare) -> must NOT render blank compare screen
    await act(async () => {
      document.querySelector<HTMLButtonElement>("[data-skeleton-back]")!.click();
    });
    expect(document.querySelector("[data-skeleton-overlay]")?.getAttribute("data-skeleton-screen")).toBe("section");
    expect(document.querySelector("[data-skeleton-compare]")).toBeNull();
    expect(document.querySelector('[data-skeleton-row="intro"]')?.getAttribute("data-skeleton-progress")).toBe("empty");
    expect(document.querySelectorAll('[data-skeleton-expanded="intro"] [data-skeleton-sentence]')).toHaveLength(0);
    expect(document.querySelector('[data-skeleton-add-sentence="0"]')).toBeTruthy();

    // Undo restores the only sentence at slot 0 and marks intro drafted again
    const beforeOnlyUndo = mock.sentPatches.length;
    await act(async () => {
      document.querySelector<HTMLButtonElement>("[data-skeleton-undo]")!.click();
    });
    await flushUi();

    expect(mock.sentPatches.slice(beforeOnlyUndo).flat()).toEqual([
      { type: "insert_sentence", sectionId: "intro", insertAt: 0, text: INTRO_ONLY[0] },
    ]);
    expect(sectionTexts(mock.getServerDoc(), "intro")).toEqual(INTRO_ONLY);
    expect(document.querySelector('[data-skeleton-row="intro"]')?.getAttribute("data-skeleton-progress")).toBe("drafted");
  });
});
