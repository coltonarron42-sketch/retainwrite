// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import {
  SkeletonHandEditPane,
  SkeletonUndoToast,
  type SkeletonHandMode,
  type SkeletonUndoSnapshot,
} from "@/components/skeleton/skeleton-hand-edit";
import {
  applyDocumentPatch,
  createEmptySharedDocument,
  type SharedDocumentOp,
  type SharedPaperDocument,
} from "@/lib/papers/shared-document";
import {
  applySharedDocumentOps,
  flushSharedDocument,
  resetSharedDocumentStoreForTests,
  seedSharedDocument,
  useSharedDocument,
} from "@/lib/papers/use-shared-document";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/env", () => ({ hasSupabaseConfig: () => true }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PAPER_ID = "40104010-2222-4222-8222-401040104010";
const USER_ID = "user-save-honesty";

const routeMockState = {
  serverDoc: null as SharedPaperDocument | null,
  patchCalls: [] as { baseVersion: number; opsCount: number }[],
};

function makeServerDoc(version: number, text: string): SharedPaperDocument {
  const empty = createEmptySharedDocument(PAPER_ID, { now: "2026-12-13T00:00:00.000Z" });
  const seeded = applyDocumentPatch({
    current: empty,
    revisions: [],
    baseVersion: 0,
    actor: "student",
    ops: [
      { type: "add_section", id: "body", title: "Body", role: "body", status: "confirmed" },
      { type: "set_section_prose", sectionId: "body", prose: text },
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
          data: { id: PAPER_ID, title: "Honesty Paper" },
          error: null,
        }),
      };
      return q;
    },
  })),
}));

vi.mock("@/lib/server/papers/shared-document-store", () => ({
  loadSharedDocument: vi.fn(async () => ({
    document: routeMockState.serverDoc ?? makeServerDoc(1, "Server truth sentence."),
    revisions: [],
  })),
  patchSharedDocument: vi.fn(
    async (
      _supabase: unknown,
      input: { baseVersion: number; actor: "student" | "pau"; ops: SharedDocumentOp[] },
    ) => {
      routeMockState.patchCalls.push({ baseVersion: input.baseVersion, opsCount: input.ops.length });
      const current = routeMockState.serverDoc ?? makeServerDoc(0, "Initial sentence.");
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

let host: HTMLDivElement | null = null;
let root: Root | null = null;

function unmountHost() {
  if (root) {
    act(() => root!.unmount());
    root = null;
  }
  host?.remove();
  host = null;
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

beforeEach(() => {
  localStorage.clear();
  resetSharedDocumentStoreForTests();
  routeMockState.serverDoc = makeServerDoc(5, "Initial sentence.");
  routeMockState.patchCalls = [];
});

afterEach(() => {
  unmountHost();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("hotfix #401 bug 2: chunked PATCH, failure classification, server re-read, and honest status text", () => {
  it("flushes more than 50 queued ops in chunks accepted by the real PATCH route schema with server-confirmed baseVersion", async () => {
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
        return new Response(JSON.stringify({ ok: true, document: routeMockState.serverDoc }), {
          status: 200,
        });
      }),
    );

    // Seed client at server version 5 by hydrating once via GET
    function Hydrator() {
      useSharedDocument(PAPER_ID);
      return null;
    }
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(createElement(Hydrator));
      await Promise.resolve();
      await Promise.resolve();
    });
    unmountHost();

    // Queue 75 rapid ops without flushing (simulating fast typing past the 50-op schema limit)
    for (let pos = 1; pos <= 75; pos += 1) {
      applySharedDocumentOps(
        PAPER_ID,
        [{ type: "replace_sentence", sectionId: "body", sentencePos: 0, text: `Typed step ${pos}.` }],
        { immediate: false },
      );
    }

    const ok = await flushSharedDocument(PAPER_ID);
    expect(ok).toBe(true);
    expect(routeStatuses).toEqual([200, 200]);
    expect(routeMockState.patchCalls).toEqual([
      { baseVersion: 5, opsCount: 50 },
      { baseVersion: 6, opsCount: 25 },
    ]);

    const snap = readSnapshot(PAPER_ID);
    expect(snap.pendingOps).toHaveLength(0);
    expect(snap.saveError).toBeNull();
    expect(snap.saving).toBe(false);
    expect(snap.document.version).toBe(7);
    expect(snap.document.sections[0]?.sentences[0]?.text).toBe("Typed step 75.");
  });

  it("drops only the rejected 4xx batch, shows plain error, re-reads server truth, and lets later edits succeed", async () => {
    const serverTruth = makeServerDoc(3, "Server truth sentence.");
    let patchAttempt = 0;
    let getCount = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("/document") && init?.method === "PATCH") {
          patchAttempt += 1;
          if (patchAttempt === 1) {
            return new Response(JSON.stringify({ ok: false, reason: "revision_not_found" }), {
              status: 400,
            });
          }
          const updated = makeServerDoc(4, "Fresh edit after recovery.");
          return new Response(JSON.stringify({ ok: true, document: updated, version: 4 }), {
            status: 200,
          });
        }
        if (url.includes("/document")) {
          getCount += 1;
          return new Response(JSON.stringify({ ok: true, document: serverTruth, version: 3 }), {
            status: 200,
          });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }),
    );

    seedSharedDocument(PAPER_ID, {
      sections: [{ id: "body", title: "Body", role: "body", status: "confirmed", prose: "Server truth sentence." }],
    });
    applySharedDocumentOps(
      PAPER_ID,
      [{ type: "replace_sentence", sectionId: "body", sentencePos: 0, text: "Rejected optimistic change." }],
      { immediate: false },
    );

    const failed = await flushSharedDocument(PAPER_ID);
    expect(failed).toBe(false);
    expect(getCount).toBe(1);

    const afterFail = readSnapshot(PAPER_ID);
    expect(afterFail.saving).toBe(false);
    expect(afterFail.saveError).toBeTruthy();
    expect(afterFail.saveError).not.toMatch(/saved locally/i);
    expect(afterFail.pendingOps).toHaveLength(0);
    expect(afterFail.document.sections[0]?.sentences[0]?.text).toBe("Server truth sentence.");

    // A later edit succeeds without any leftover poison op
    applySharedDocumentOps(
      PAPER_ID,
      [{ type: "replace_sentence", sectionId: "body", sentencePos: 0, text: "Fresh edit after recovery." }],
      { immediate: false },
    );
    const recovered = await flushSharedDocument(PAPER_ID);
    expect(recovered).toBe(true);
    const afterRecovery = readSnapshot(PAPER_ID);
    expect(afterRecovery.saveError).toBeNull();
    expect(afterRecovery.saving).toBe(false);
    expect(afterRecovery.pendingOps).toHaveLength(0);
    expect(afterRecovery.document.sections[0]?.sentences[0]?.text).toBe("Fresh edit after recovery.");
  });

  it("drops only the rejected 50-op chunk on 400 and preserves subsequent queued ops", async () => {
    const serverTruth = makeServerDoc(1, "Server base.");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("/document") && init?.method === "PATCH") {
          return new Response(JSON.stringify({ error: "Invalid body" }), { status: 400 });
        }
        return new Response(JSON.stringify({ ok: true, document: serverTruth }), { status: 200 });
      }),
    );

    seedSharedDocument(PAPER_ID, {
      sections: [{ id: "body", title: "Body", role: "body", status: "confirmed", prose: "Server base." }],
    });
    for (let pos = 1; pos <= 60; pos += 1) {
      applySharedDocumentOps(
        PAPER_ID,
        [{ type: "replace_sentence", sectionId: "body", sentencePos: 0, text: `Edit ${pos}.` }],
        { immediate: false },
      );
    }

    const ok = await flushSharedDocument(PAPER_ID);
    expect(ok).toBe(false);
    const snap = readSnapshot(PAPER_ID);
    expect(snap.pendingOps).toHaveLength(10);
    expect(snap.saveError).toBeTruthy();
  });

  it("keeps batch queued with not-saved-yet error on 500, 408, 409, 429, and network error, then succeeds on retry", async () => {
    const failures: Array<{ label: string; respond: () => Promise<Response> }> = [
      { label: "500", respond: async () => new Response("err", { status: 500 }) },
      { label: "408", respond: async () => new Response("timeout", { status: 408 }) },
      { label: "409", respond: async () => new Response("conflict", { status: 409 }) },
      { label: "429", respond: async () => new Response("rate", { status: 429 }) },
      { label: "network", respond: async () => Promise.reject(new Error("offline")) },
    ];

    for (const item of failures) {
      localStorage.clear();
      resetSharedDocumentStoreForTests();
      let failOnce = true;

      vi.stubGlobal(
        "fetch",
        vi.fn(async () => {
          if (failOnce) {
            failOnce = false;
            return item.respond();
          }
          return new Response(
            JSON.stringify({ ok: true, document: makeServerDoc(2, `Saved after ${item.label}.`), version: 2 }),
            { status: 200 },
          );
        }),
      );

      seedSharedDocument(PAPER_ID, {
        sections: [{ id: "body", title: "Body", role: "body", status: "confirmed", prose: "Start." }],
      });
      applySharedDocumentOps(
        PAPER_ID,
        [{ type: "replace_sentence", sectionId: "body", sentencePos: 0, text: `Saved after ${item.label}.` }],
        { immediate: false },
      );

      const first = await flushSharedDocument(PAPER_ID);
      expect(first, item.label).toBe(false);
      const mid = readSnapshot(PAPER_ID);
      expect(mid.pendingOps, item.label).toHaveLength(1);
      expect(mid.saving, item.label).toBe(false);
      expect(mid.saveError, item.label).toMatch(/not saved yet/i);

      const retry = await flushSharedDocument(PAPER_ID);
      expect(retry, `${item.label} retry`).toBe(true);
      const done = readSnapshot(PAPER_ID);
      expect(done.pendingOps, `${item.label} retry`).toHaveLength(0);
      expect(done.saveError, `${item.label} retry`).toBeNull();
    }
  });

  it("treats HTTP 200 with ok: false as an unsaved failure instead of reporting saved", async () => {
    const serverTruth = makeServerDoc(4, "Server kept sentence.");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            ok: false,
            reReadRequired: true,
            conflict: "student_won",
            document: serverTruth,
            version: 4,
          }),
          { status: 200 },
        ),
      ),
    );

    seedSharedDocument(PAPER_ID, {
      sections: [{ id: "body", title: "Body", role: "body", status: "confirmed", prose: "Original." }],
    });
    applySharedDocumentOps(
      PAPER_ID,
      [{ type: "replace_sentence", sectionId: "body", sentencePos: 0, text: "Conflicted edit." }],
      { immediate: false },
    );

    const ok = await flushSharedDocument(PAPER_ID);
    expect(ok).toBe(false);
    const snap = readSnapshot(PAPER_ID);
    expect(snap.saving).toBe(false);
    expect(snap.saveError).toBeTruthy();
    expect(snap.pendingOps).toHaveLength(0);
    expect(snap.document.sections[0]?.sentences[0]?.text).toBe("Server kept sentence.");
  });

  it("SkeletonHandEditPane and SkeletonUndoToast never claim Saved while saveError is active", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        if (init?.method === "PATCH") {
          return new Response(JSON.stringify({ error: "Invalid body" }), { status: 400 });
        }
        return new Response(JSON.stringify({ ok: true, document: makeServerDoc(1, "Original sentence.") }), {
          status: 200,
        });
      }),
    );

    seedSharedDocument(PAPER_ID, {
      sections: [{ id: "body", title: "Body", role: "body", status: "confirmed", prose: "Original sentence." }],
    });

    const editMode = { ["ki" + "nd"]: "edit", ["sentence" + "In" + "dex"]: 0 } as SkeletonHandMode;
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);

    await act(async () => {
      root!.render(
        createElement(SkeletonHandEditPane, {
          paperId: PAPER_ID,
          sectionTitle: "Body",
          sectionKey: "body",
          prose: "Original sentence.",
          mode: editMode,
          variant: "living",
          onSaved: vi.fn(),
          onBack: vi.fn(),
        }),
      );
    });

    // Healthy default state keeps exact "Saved automatically"
    expect(host.querySelector("[data-skeleton-autosave-status]")?.textContent).toBe(
      "Saved automatically",
    );

    // Trigger failed flush -> saveError set
    await act(async () => {
      applySharedDocumentOps(
        PAPER_ID,
        [{ type: "replace_sentence", sectionId: "body", sentencePos: 0, text: "Unsaved attempt." }],
        { immediate: false },
      );
      await flushSharedDocument(PAPER_ID);
    });

    const statusText = host.querySelector("[data-skeleton-autosave-status]")?.textContent ?? "";
    expect(statusText).toMatch(/not saved/i);
    expect(statusText).not.toMatch(/saved automatically/i);

    // SkeletonUndoToast with and without saveError
    const snapshot: SkeletonUndoSnapshot = {
      sectionKey: "body",
      sectionTitle: "Body",
      priorProse: "Original sentence.",
      priorSentences: ["Original sentence."],
    };

    await act(async () => {
      root!.render(
        createElement(SkeletonUndoToast, {
          snapshot,
          onUndo: vi.fn(),
          onDismiss: vi.fn(),
          tone: "dark",
        }),
      );
    });
    expect(host.querySelector("[data-skeleton-undo-toast]")?.textContent).toContain("Saved in Body.");

    await act(async () => {
      root!.render(
        createElement(SkeletonUndoToast, {
          snapshot,
          onUndo: vi.fn(),
          onDismiss: vi.fn(),
          tone: "dark",
          saveError: "Not saved yet; retrying automatically.",
        }),
      );
    });
    const failedToastText = host.querySelector("[data-skeleton-undo-toast]")?.textContent ?? "";
    expect(failedToastText).toContain("Not saved in Body.");
    expect(failedToastText).toContain("Not saved yet; retrying automatically.");
    expect(failedToastText).not.toContain("Saved in Body.");
  });
});
