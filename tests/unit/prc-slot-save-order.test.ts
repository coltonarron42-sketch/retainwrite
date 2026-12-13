// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { SkeletonWorkspacePanel } from "@/components/skeleton/skeleton-workspace-panel";
import {
  buildWorkspaceSections,
  resolveSkeletonSyncStatus,
} from "@/lib/skeleton/floating-state";
import {
  applyDocumentPatch,
  createEmptySharedDocument,
  type SharedDocumentOp,
  type SharedDocumentRevision,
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

const PAPER_ID = "40404040-4040-4040-8040-404040404040";
const USER_ID = "user-prc-slot-save-order";

const routeHarness = {
  serverDoc: null as SharedPaperDocument | null,
  serverRevisions: [] as SharedDocumentRevision[],
  writeCount: 0,
  patchCalls: [] as { baseVersion: number; ops: SharedDocumentOp[]; opIds?: string[] }[],
};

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
          data: { id: PAPER_ID, title: "Slot Save Order Paper" },
          error: null,
        }),
      };
      return q;
    },
  })),
}));

vi.mock("@/lib/server/papers/shared-document-store", () => ({
  loadSharedDocument: vi.fn(async () => ({
    document: routeHarness.serverDoc ?? makeDocWithSentences(["One.", "Two."], 1),
    revisions: routeHarness.serverRevisions,
  })),
  patchSharedDocument: vi.fn(
    async (
      _supabase: unknown,
      input: {
        baseVersion: number;
        actor: "student" | "pau";
        ops: SharedDocumentOp[];
        opIds?: string[];
      },
    ) => {
      routeHarness.patchCalls.push({
        baseVersion: input.baseVersion,
        ops: input.ops,
        opIds: input.opIds,
      });
      const current = routeHarness.serverDoc ?? makeDocWithSentences(["One.", "Two."], 1);
      const applied = applyDocumentPatch({
        current,
        revisions: routeHarness.serverRevisions,
        baseVersion: input.baseVersion,
        actor: input.actor,
        ops: input.ops,
        opIds: input.opIds,
        now: "2026-12-13T00:05:00.000Z",
      });
      if (!applied.ok) return applied;
      if (!applied.duplicate) {
        routeHarness.writeCount += 1;
        routeHarness.serverDoc = applied.document;
        routeHarness.serverRevisions = applied.revisions;
      }
      return applied;
    },
  ),
}));

function makeDocWithSentences(sentences: readonly string[], version = 1): SharedPaperDocument {
  const empty = createEmptySharedDocument(PAPER_ID, { now: "2026-12-13T00:00:00.000Z" });
  const seeded = applyDocumentPatch({
    current: empty,
    revisions: [],
    baseVersion: 0,
    actor: "student",
    ops: [
      { type: "add_section", id: "body", title: "Body", role: "body", status: "confirmed" },
      { type: "set_section_prose", sectionId: "body", prose: sentences.join(" ") },
    ],
    now: "2026-12-13T00:00:01.000Z",
  });
  if (!seeded.ok) throw new Error("seed failed");
  return { ...seeded.document, version };
}

function sectionTexts(doc: SharedPaperDocument, secId = "body"): string[] {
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

function setTextareaValue(el: HTMLTextAreaElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(
    globalThis.HTMLTextAreaElement.prototype,
    "value",
  )!.set!;
  setter.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

type FailAfterCommit = "none" | "status500" | "network";

function installSimulatedServer(opts: {
  initialSentences: readonly string[];
  latenciesMs?: number[];
  failSchedule?: FailAfterCommit[];
}) {
  let serverDoc = makeDocWithSentences(opts.initialSentences, 1);
  let serverRevisions: SharedDocumentRevision[] = [];
  let inFlightCount = 0;
  let maxConcurrent = 0;
  let patchCalls = 0;
  const sentBatches: { ops: SharedDocumentOp[]; opIds?: string[] }[] = [];
  const schedule = [...(opts.failSchedule ?? [])];
  const latencies = [...(opts.latenciesMs ?? [])];

  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/document") && init?.method === "PATCH") {
        patchCalls += 1;
        inFlightCount += 1;
        maxConcurrent = Math.max(maxConcurrent, inFlightCount);
        const delayMs = latencies.length > 0 ? latencies.shift()! : 0;
        if (delayMs > 0) {
          await new Promise((r) => setTimeout(r, delayMs));
        }
        try {
          const parsed = JSON.parse(String(init.body ?? "{}")) as {
            baseVersion: number;
            actor: "student" | "pau";
            ops: SharedDocumentOp[];
            opIds?: string[];
          };
          sentBatches.push({ ops: parsed.ops, opIds: parsed.opIds });

          const applied = applyDocumentPatch({
            current: serverDoc,
            revisions: serverRevisions,
            baseVersion: parsed.baseVersion,
            actor: parsed.actor ?? "student",
            ops: parsed.ops,
            opIds: parsed.opIds,
            now: `2026-12-13T00:01:${String(patchCalls).padStart(2, "0")}.000Z`,
          });

          if (!applied.ok) {
            return new Response(JSON.stringify({ ok: false, reason: "rejected" }), { status: 400 });
          }

          if (!applied.duplicate) {
            serverDoc = applied.document;
            serverRevisions = applied.revisions;
          }

          const failMode = schedule.length > 0 ? schedule.shift()! : "none";
          if (failMode === "status500") {
            return new Response(JSON.stringify({ error: "Server error after commit." }), {
              status: 500,
            });
          }
          if (failMode === "network") {
            throw new Error("Network connection dropped after commit.");
          }

          return new Response(
            JSON.stringify({
              ok: true,
              merged: applied.merged,
              studentWon: applied.studentWon,
              ...(applied.duplicate ? { duplicate: true } : {}),
              document: applied.document,
              version: applied.version,
            }),
            { status: 200 },
          );
        } finally {
          inFlightCount -= 1;
        }
      }

      return new Response(
        JSON.stringify({ ok: true, document: serverDoc, version: serverDoc.version }),
        { status: 200 },
      );
    }),
  );

  return {
    getServerDoc: () => serverDoc,
    getServerRevisions: () => serverRevisions,
    getMaxConcurrent: () => maxConcurrent,
    getPatchCalls: () => patchCalls,
    sentBatches,
  };
}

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

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  resetSharedDocumentStoreForTests();
  routeHarness.serverDoc = makeDocWithSentences(["One.", "Two."], 1);
  routeHarness.serverRevisions = [];
  routeHarness.writeCount = 0;
  routeHarness.patchCalls = [];
});

afterEach(() => {
  unmountHost();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("PR C (#404): idempotent per-op slot save order", () => {
  it("a. serializes rapid s4/s5 edits, insert, and delete under random latency with max concurrent PATCH = 1", async () => {
    const initial = ["S1.", "S2.", "S3.", "S4.", "S5.", "S6."];
    const server = installSimulatedServer({
      initialSentences: initial,
      latenciesMs: [18, 4, 15, 7],
    });

    seedSharedDocument(PAPER_ID, {
      sections: [{ id: "body", title: "Body", role: "body", status: "confirmed", prose: initial.join(" ") }],
    });

    applySharedDocumentOps(
      PAPER_ID,
      [{ type: "replace_sentence", sectionId: "body", sentencePos: 3, text: "S4 edited." }],
      { immediate: false },
    );
    const p1 = flushSharedDocument(PAPER_ID);

    applySharedDocumentOps(
      PAPER_ID,
      [{ type: "replace_sentence", sectionId: "body", sentencePos: 4, text: "S5 edited." }],
      { immediate: false },
    );
    const p2 = flushSharedDocument(PAPER_ID);

    applySharedDocumentOps(
      PAPER_ID,
      [{ type: "insert_sentence", sectionId: "body", insertAt: 4, text: "S4b inserted." }],
      { immediate: false },
    );
    const p3 = flushSharedDocument(PAPER_ID);

    applySharedDocumentOps(
      PAPER_ID,
      [{ type: "delete_sentence", sectionId: "body", sentencePos: 1 }],
      { immediate: false },
    );
    const p4 = flushSharedDocument(PAPER_ID);

    const results = await Promise.all([p1, p2, p3, p4]);
    expect(results.every(Boolean)).toBe(true);
    expect(server.getMaxConcurrent()).toBe(1);

    const expected = ["S1.", "S3.", "S4 edited.", "S4b inserted.", "S5 edited.", "S6."];
    expect(sectionTexts(server.getServerDoc())).toEqual(expected);
    expect(sectionTexts(readSnapshot(PAPER_ID).document)).toEqual(expected);
  });

  it("b. 500 after commit on insert_sentence leaves exactly one copy on the server after automatic retry", async () => {
    vi.useFakeTimers();
    const initial = ["S1.", "S2.", "S3.", "S4.", "S5."];
    const server = installSimulatedServer({
      initialSentences: initial,
      failSchedule: ["status500", "none"],
    });

    seedSharedDocument(PAPER_ID, {
      sections: [{ id: "body", title: "Body", role: "body", status: "confirmed", prose: initial.join(" ") }],
    });

    applySharedDocumentOps(
      PAPER_ID,
      [{ type: "insert_sentence", sectionId: "body", insertAt: 4, text: "Inserted between s4 and s5." }],
      { immediate: false },
    );

    const firstOk = await flushSharedDocument(PAPER_ID);
    expect(firstOk).toBe(false);
    expect(server.getPatchCalls()).toBe(1);

    // Wait for the automatic retry timer (2000ms)
    await vi.advanceTimersByTimeAsync(2100);

    expect(server.getPatchCalls()).toBe(2);
    expect(sectionTexts(server.getServerDoc())).toEqual([
      "S1.",
      "S2.",
      "S3.",
      "S4.",
      "Inserted between s4 and s5.",
      "S5.",
    ]);
    const snap = readSnapshot(PAPER_ID);
    expect(snap.pendingOps).toHaveLength(0);
    expect(snap.saveError).toBeNull();
    expect(snap.saving).toBe(false);
    expect(sectionTexts(snap.document)).toEqual(sectionTexts(server.getServerDoc()));
  });

  it("c. network error after commit on delete_sentence removes exactly one slot and keeps neighbors intact after retry", async () => {
    vi.useFakeTimers();
    const initial = ["S1.", "S2.", "S3.", "S4.", "S5."];
    const server = installSimulatedServer({
      initialSentences: initial,
      failSchedule: ["network", "none"],
    });

    seedSharedDocument(PAPER_ID, {
      sections: [{ id: "body", title: "Body", role: "body", status: "confirmed", prose: initial.join(" ") }],
    });

    applySharedDocumentOps(
      PAPER_ID,
      [{ type: "delete_sentence", sectionId: "body", sentencePos: 3 }],
      { immediate: false },
    );

    const firstOk = await flushSharedDocument(PAPER_ID);
    expect(firstOk).toBe(false);
    expect(server.getPatchCalls()).toBe(1);

    await vi.advanceTimersByTimeAsync(2100);

    expect(server.getPatchCalls()).toBe(2);
    expect(sectionTexts(server.getServerDoc())).toEqual(["S1.", "S2.", "S3.", "S5."]);
    const snap = readSnapshot(PAPER_ID);
    expect(snap.pendingOps).toHaveLength(0);
    expect(snap.saveError).toBeNull();
    expect(sectionTexts(snap.document)).toEqual(["S1.", "S2.", "S3.", "S5."]);
  });

  it("d. rapid edits to s4 then s5 across a failed-after-commit batch re-slice end in exact order with no duplicates or lost slot", async () => {
    vi.useFakeTimers();
    const initial = ["S1.", "S2.", "S3.", "S4.", "S5."];
    const server = installSimulatedServer({
      initialSentences: initial,
      failSchedule: ["status500", "none"],
    });

    seedSharedDocument(PAPER_ID, {
      sections: [{ id: "body", title: "Body", role: "body", status: "confirmed", prose: initial.join(" ") }],
    });

    // Batch 1 edits s4 and inserts a bridge slot right after it
    applySharedDocumentOps(
      PAPER_ID,
      [
        { type: "replace_sentence", sectionId: "body", sentencePos: 3, text: "S4 revised." },
        { type: "insert_sentence", sectionId: "body", insertAt: 4, text: "S4b bridge." },
      ],
      { immediate: false },
    );

    const firstOk = await flushSharedDocument(PAPER_ID);
    expect(firstOk).toBe(false);
    expect(server.sentBatches).toHaveLength(1);
    expect(server.sentBatches[0]?.ops).toHaveLength(2);

    // Before retry runs, student edits s5 (now at slot 5), re-slicing the retry batch to 3 ops
    applySharedDocumentOps(
      PAPER_ID,
      [{ type: "replace_sentence", sectionId: "body", sentencePos: 5, text: "S5 revised." }],
      { immediate: false },
    );

    await vi.advanceTimersByTimeAsync(2100);

    expect(server.getPatchCalls()).toBe(2);
    expect(server.sentBatches[1]?.ops).toHaveLength(3);

    const expected = ["S1.", "S2.", "S3.", "S4 revised.", "S4b bridge.", "S5 revised."];
    expect(sectionTexts(server.getServerDoc())).toEqual(expected);
    expect(server.sentBatches[1]?.opIds).toHaveLength(3);
    expect(server.sentBatches[1]?.opIds?.slice(0, 2)).toEqual(server.sentBatches[0]?.opIds);
    const snap = readSnapshot(PAPER_ID);
    expect(snap.pendingOps).toHaveLength(0);
    expect(snap.saveError).toBeNull();
    expect(sectionTexts(snap.document)).toEqual(expected);
  });

  it("e. reload mid-failure reuses the exact same opIds from localStorage and does not apply ops twice", async () => {
    const initial = ["S1.", "S2.", "S3.", "S4.", "S5."];
    const server = installSimulatedServer({
      initialSentences: initial,
      failSchedule: ["status500", "none"],
    });

    seedSharedDocument(PAPER_ID, {
      sections: [{ id: "body", title: "Body", role: "body", status: "confirmed", prose: initial.join(" ") }],
    });

    applySharedDocumentOps(
      PAPER_ID,
      [{ type: "insert_sentence", sectionId: "body", insertAt: 3, text: "Survived reload once." }],
      { immediate: false },
    );

    const firstOk = await flushSharedDocument(PAPER_ID);
    expect(firstOk).toBe(false);
    const firstOpIds = server.sentBatches[0]?.opIds;

    // Simulate reload: reset in-memory store WITHOUT clearing localStorage
    resetSharedDocumentStoreForTests();

    const restoredSnap = readSnapshot(PAPER_ID);
    expect(restoredSnap.pendingOps).toHaveLength(1);

    const retryOk = await flushSharedDocument(PAPER_ID);
    expect(retryOk).toBe(true);
    expect(server.getPatchCalls()).toBe(2);
    expect(sectionTexts(server.getServerDoc())).toEqual([
      "S1.",
      "S2.",
      "S3.",
      "Survived reload once.",
      "S4.",
      "S5.",
    ]);
    expect(firstOpIds).toBeDefined();
    expect(firstOpIds).toHaveLength(1);
    expect(server.sentBatches[1]?.opIds).toEqual(firstOpIds);

    // Older localStorage envelope whose pendingOps lack opId gets ids assigned when read
    const storageKey = Object.keys(localStorage).filter((k) => k.includes(PAPER_ID))[0]!;
    const legacyDoc = server.getServerDoc();
    localStorage.setItem(
      storageKey,
      JSON.stringify({
        document: legacyDoc,
        revisions: [],
        pendingOps: [{ type: "replace_sentence", sectionId: "body", sentencePos: 0, text: "S1 legacy." }],
      }),
    );
    resetSharedDocumentStoreForTests();
    const legacySnap = readSnapshot(PAPER_ID);
    expect(legacySnap.pendingOps).toHaveLength(1);
    const legacyOk = await flushSharedDocument(PAPER_ID);
    expect(legacyOk).toBe(true);
    expect(server.sentBatches[2]?.opIds).toHaveLength(1);
    expect(server.sentBatches[2]?.opIds?.[0]?.length).toBeGreaterThan(0);
    expect(sectionTexts(server.getServerDoc())[0]).toBe("S1 legacy.");
  });

  it("f. applyDocumentPatch handles duplicate opIds, same-batch duplicate opIds, partial overlap, and omitted opIds", () => {
    const baseDoc = makeDocWithSentences(["Alpha.", "Beta."], 1);
    const baseRevs: SharedDocumentRevision[] = [];

    // 1. First apply records opIds on revision
    const first = applyDocumentPatch({
      current: baseDoc,
      revisions: baseRevs,
      baseVersion: 1,
      actor: "student",
      ops: [{ type: "insert_sentence", sectionId: "body", insertAt: 2, text: "Gamma." }],
      opIds: ["op-gamma"],
      now: "2026-12-13T00:02:00.000Z",
    });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.duplicate).toBeUndefined();
    expect(first.version).toBe(2);
    expect(sectionTexts(first.document)).toEqual(["Alpha.", "Beta.", "Gamma."]);
    expect(first.revisions[first.revisions.length - 1]?.opIds).toEqual(["op-gamma"]);

    // 2. Same opId sent again returns duplicate:true with document, version, and revisions unchanged
    const dup = applyDocumentPatch({
      current: first.document,
      revisions: first.revisions,
      baseVersion: 1,
      actor: "student",
      ops: [{ type: "insert_sentence", sectionId: "body", insertAt: 2, text: "Gamma." }],
      opIds: ["op-gamma"],
      now: "2026-12-13T00:02:01.000Z",
    });
    expect(dup.ok).toBe(true);
    if (!dup.ok) return;
    expect(dup.duplicate).toBe(true);
    expect(dup.merged).toBe(false);
    expect(dup.studentWon).toBe(false);
    expect(dup.touchedSectionIds).toEqual([]);
    expect(dup.titleChanged).toBe(false);
    expect(dup.version).toBe(2);
    expect(dup.document).toBe(first.document);
    expect(dup.revisions).toBe(first.revisions);

    // 3. Partial overlap applies only the unseen op and records only its opId
    const partial = applyDocumentPatch({
      current: first.document,
      revisions: first.revisions,
      baseVersion: 1,
      actor: "student",
      ops: [
        { type: "insert_sentence", sectionId: "body", insertAt: 2, text: "Gamma." },
        { type: "insert_sentence", sectionId: "body", insertAt: 3, text: "Delta." },
      ],
      opIds: ["op-gamma", "op-delta"],
      now: "2026-12-13T00:02:02.000Z",
    });
    expect(partial.ok).toBe(true);
    if (!partial.ok) return;
    expect(partial.duplicate).toBeUndefined();
    expect(partial.version).toBe(3);
    expect(sectionTexts(partial.document)).toEqual(["Alpha.", "Beta.", "Gamma.", "Delta."]);
    expect(partial.revisions[partial.revisions.length - 1]?.opIds).toEqual(["op-delta"]);

    // 4. Duplicate id inside the same batch applies only the first occurrence
    const sameBatch = applyDocumentPatch({
      current: partial.document,
      revisions: partial.revisions,
      baseVersion: 3,
      actor: "student",
      ops: [
        { type: "insert_sentence", sectionId: "body", insertAt: 4, text: "Epsilon." },
        { type: "insert_sentence", sectionId: "body", insertAt: 4, text: "Epsilon." },
      ],
      opIds: ["op-eps", "op-eps"],
      now: "2026-12-13T00:02:03.000Z",
    });
    expect(sameBatch.ok).toBe(true);
    if (!sameBatch.ok) return;
    expect(sameBatch.version).toBe(4);
    expect(sectionTexts(sameBatch.document)).toEqual(["Alpha.", "Beta.", "Gamma.", "Delta.", "Epsilon."]);
    expect(sameBatch.revisions[sameBatch.revisions.length - 1]?.opIds).toEqual(["op-eps"]);

    // 5. Omitted opIds behaves identically to before
    const omitted = applyDocumentPatch({
      current: sameBatch.document,
      revisions: sameBatch.revisions,
      baseVersion: 4,
      actor: "student",
      ops: [{ type: "replace_sentence", sectionId: "body", sentencePos: 0, text: "Alpha two." }],
      now: "2026-12-13T00:02:04.000Z",
    });
    expect(omitted.ok).toBe(true);
    if (!omitted.ok) return;
    expect(omitted.duplicate).toBeUndefined();
    expect(omitted.version).toBe(5);
    expect(sectionTexts(omitted.document)[0]).toBe("Alpha two.");
    expect(omitted.revisions[omitted.revisions.length - 1]?.opIds).toBeUndefined();
  });

  it("g. real PATCH route accepts opIds, passes them through, skips store writes on duplicate, and still accepts bodies without opIds", async () => {
    const { PATCH } = await import("@/app/api/papers/[paperId]/document/route");
    const ctx = { params: Promise.resolve({ paperId: PAPER_ID }) };

    // 1. First PATCH with opIds succeeds and passes opIds through to patchSharedDocument
    const req1 = new Request(`http://localhost/api/papers/${PAPER_ID}/document`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        baseVersion: 1,
        actor: "student",
        ops: [{ type: "insert_sentence", sectionId: "body", insertAt: 2, text: "Three." }],
        opIds: ["route-op-1"],
      }),
    });
    const res1 = await PATCH(req1, ctx);
    expect(res1.status).toBe(200);
    const data1 = (await res1.json()) as {
      ok: boolean;
      duplicate?: boolean;
      version: number;
      document: SharedPaperDocument;
    };
    expect(data1.ok).toBe(true);
    expect(data1.duplicate).toBeUndefined();
    expect(data1.version).toBe(2);
    expect(sectionTexts(data1.document)).toEqual(["One.", "Two.", "Three."]);
    expect(routeHarness.patchCalls[0]?.opIds).toEqual(["route-op-1"]);
    expect(routeHarness.writeCount).toBe(1);

    // 2. Duplicate PATCH with same opIds returns duplicate:true and performs zero store writes
    routeHarness.writeCount = 0;
    const req2 = new Request(`http://localhost/api/papers/${PAPER_ID}/document`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        baseVersion: 1,
        actor: "student",
        ops: [{ type: "insert_sentence", sectionId: "body", insertAt: 2, text: "Three." }],
        opIds: ["route-op-1"],
      }),
    });
    const res2 = await PATCH(req2, ctx);
    expect(res2.status).toBe(200);
    const data2 = (await res2.json()) as {
      ok: boolean;
      duplicate?: boolean;
      version: number;
      document: SharedPaperDocument;
    };
    expect(data2.ok).toBe(true);
    expect(data2.duplicate).toBe(true);
    expect(data2.version).toBe(2);
    expect(sectionTexts(data2.document)).toEqual(["One.", "Two.", "Three."]);
    expect(routeHarness.writeCount).toBe(0);

    // 3. Body without opIds is still accepted
    const req3 = new Request(`http://localhost/api/papers/${PAPER_ID}/document`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        baseVersion: 2,
        actor: "student",
        ops: [{ type: "replace_sentence", sectionId: "body", sentencePos: 0, text: "One updated." }],
      }),
    });
    const res3 = await PATCH(req3, ctx);
    expect(res3.status).toBe(200);
    const data3 = (await res3.json()) as {
      ok: boolean;
      duplicate?: boolean;
      version: number;
      document: SharedPaperDocument;
    };
    expect(data3.ok).toBe(true);
    expect(data3.duplicate).toBeUndefined();
    expect(data3.version).toBe(3);
    expect(sectionTexts(data3.document)).toEqual(["One updated.", "Two.", "Three."]);
  });

  it("h. normal single flush sends opIds equal in length to ops and status text shows Saved only after ok:true", async () => {
    const sentBodies: { ops: SharedDocumentOp[]; opIds?: string[] }[] = [];
    let resolvePatch!: (res: Response) => void;
    vi.stubGlobal(
      "fetch",
      vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
        if (init?.method === "PATCH") {
          const parsed = JSON.parse(String(init.body ?? "{}")) as {
            ops: SharedDocumentOp[];
            opIds?: string[];
          };
          sentBodies.push(parsed);
          return new Promise<Response>((r) => {
            resolvePatch = r;
          });
        }
        return Promise.resolve(
          new Response(JSON.stringify({ ok: true, document: makeDocWithSentences(["S1.", "S2."], 1) }), {
            status: 200,
          }),
        );
      }),
    );

    seedSharedDocument(PAPER_ID, {
      sections: [{ id: "body", title: "Body", role: "body", status: "confirmed", prose: "S1. S2." }],
    });

    function PanelHarness() {
      const shared = useSharedDocument(PAPER_ID, { skipFetch: true });
      return createElement(SkeletonWorkspacePanel, {
        mode: "desktop",
        paperId: PAPER_ID,
        sharedDoc: shared.document,
        sections: buildWorkspaceSections({ sharedDoc: shared.document }),
        syncStatus: resolveSkeletonSyncStatus({
          saving: shared.saving,
          saveError: shared.saveError,
          pendingCount: shared.pendingOps.length,
        }),
        onClose: vi.fn(),
      });
    }

    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);

    await act(async () => {
      root!.render(createElement(PanelHarness));
    });

    await act(async () => {
      host!.querySelector<HTMLButtonElement>('[data-skeleton-section="body"] [data-skeleton-sentence="1"]')!.click();
    });

    const input = host.querySelector<HTMLTextAreaElement>("[data-skeleton-inline-input]")!;
    await act(async () => {
      input.focus();
      setTextareaValue(input, "S2 clean edit.");
    });
    expect(host.querySelector("[data-skeleton-sync-status]")?.textContent).toBe("Saving…");

    act(() => {
      input.blur();
    });
    expect(host.querySelector("[data-skeleton-sync-status]")?.textContent).toBe("Saving…");

    expect(sentBodies).toHaveLength(1);
    expect(Array.isArray(sentBodies[0]?.opIds)).toBe(true);
    expect(sentBodies[0]?.opIds).toHaveLength(sentBodies[0]!.ops.length);
    for (const id of sentBodies[0]?.opIds ?? []) {
      expect(typeof id).toBe("string");
      expect(id.length).toBeGreaterThan(0);
    }

    await act(async () => {
      resolvePatch(new Response(JSON.stringify({ ok: true, version: 2 }), { status: 200 }));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(host.querySelector("[data-skeleton-sync-status]")?.textContent).toBe("All changes saved");

    // A 2xx ok:true response with duplicate:true also acknowledges and shows All changes saved
    await act(async () => {
      host!.querySelector<HTMLButtonElement>('[data-skeleton-section="body"] [data-skeleton-sentence="1"]')!.click();
    });
    const input2 = host.querySelector<HTMLTextAreaElement>("[data-skeleton-inline-input]")!;
    await act(async () => {
      input2.focus();
      setTextareaValue(input2, "S2 duplicate ack.");
    });
    expect(host.querySelector("[data-skeleton-sync-status]")?.textContent).toBe("Saving…");
    act(() => {
      input2.blur();
    });
    expect(host.querySelector("[data-skeleton-sync-status]")?.textContent).toBe("Saving…");
    await act(async () => {
      resolvePatch(new Response(JSON.stringify({ ok: true, duplicate: true, version: 2 }), { status: 200 }));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(host.querySelector("[data-skeleton-sync-status]")?.textContent).toBe("All changes saved");
  });
});
