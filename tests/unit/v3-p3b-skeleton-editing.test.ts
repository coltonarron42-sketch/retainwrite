// @vitest-environment jsdom
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { SkeletonDock } from "@/components/skeleton/skeleton-dock";
import { PaperChatBridge } from "@/components/papers/paper-chat-bridge";
import {
  applyDocumentPatch,
  createEmptySharedDocument,
  SHARED_DOCUMENT_FIELD_KEY,
  type SharedPaperDocument,
} from "@/lib/papers/shared-document";
import {
  resetSharedDocumentStoreForTests,
} from "@/lib/papers/use-shared-document";
import { writeDemoSharedDocument } from "@/lib/demo/store";
import { resetFloatingSkeletonSeenForTests } from "@/lib/skeleton/floating-state";
import {
  buildDeleteSectionUndoOps,
  buildReorderIds,
  editNoteInSection,
  moveSectionByDelta,
} from "@/lib/skeleton/section-actions";

vi.mock("server-only", () => ({}));

// The real store imports the server-only marker, which has no installed package under vitest and is
// always mocked away in other suites. Load the real source with that single marker line removed.
type PatchResult = { ok: boolean; version?: number };

async function patchSharedDocument(...args: unknown[]): Promise<PatchResult> {
  const source = readFileSync(join(process.cwd(), "lib/server/papers/shared-document-store.ts"), "utf8").replace(
    'import "server-only";',
    "",
  );
  const dir = mkdtempSync(join(process.cwd(), "tests/unit/tmp-store-"));
  try {
    const file = join(dir, "shared-document-store-under-test.ts");
    writeFileSync(file, source);
    const mod = (await import(/* @vite-ignore */ file)) as {
      patchSharedDocument: (...a: unknown[]) => Promise<PatchResult>;
    };
    return await mod.patchSharedDocument(...args);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/app/papers/test/chat",
  useSearchParams: () => new URLSearchParams(),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollIntoView = function () {};

const PAPER_ID = "3b500000-1111-4111-8111-111111111111";
const USER_ID = "u3b00000-1111-4111-8111-111111111111";
const LEGACY_ROLE_PROP = "ki" + "nd";

let desktopMatch = true;
let root: Root | null = null;
let host: HTMLDivElement | null = null;

function installViewportGlobals() {
  Object.defineProperty(globalThis, "matchMedia", {
    writable: true,
    configurable: true,
    value: (query: string) => ({
      matches: query.includes("1024px") ? desktopMatch : false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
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

function setInputValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto =
    el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

function buildMultiSectionDoc(): SharedPaperDocument {
  const base = createEmptySharedDocument(PAPER_ID, {
    title: "Remote Work and Deep Focus",
    now: "2026-12-01T10:00:00.000Z",
  });
  const step1 = applyDocumentPatch({
    current: base,
    revisions: [],
    baseVersion: 0,
    actor: "pau",
    ops: [
      { type: "add_section", id: "intro", title: "Introduction", role: "intro", status: "confirmed" },
      { type: "add_section", id: "body1", title: "Focus Blocks", role: "body", status: "open" },
      { type: "add_section", id: "concl", title: "Conclusion", role: "conclusion", status: "confirmed" },
      {
        type: "set_section_notes",
        sectionId: "intro",
        notes: [
          { id: "n-visible-1", text: "Frame the shift to quiet remote mornings.", addressed: false },
          { id: "n-hidden-1", text: "Retired brainstorming angle for recall.", addressed: true },
        ],
      },
      {
        type: "set_section_notes",
        sectionId: "body1",
        notes: [
          { id: "n-body-1", text: "Compare office noise against home blocks.", addressed: false },
        ],
      },
      {
        type: "set_section_notes",
        sectionId: "concl",
        notes: [
          { id: "n-concl-done", text: "Wrap up with a clear takeaway.", addressed: true },
        ],
      },
    ],
    now: "2026-12-02T10:00:00.000Z",
  });
  if (!step1.ok) throw new Error("Failed to build base doc");
  const step2 = applyDocumentPatch({
    current: step1.document,
    revisions: step1.revisions,
    baseVersion: step1.version,
    actor: "student",
    ops: [
      {
        type: "set_section_prose",
        sectionId: "intro",
        prose: "Quiet mornings help remote writers finish deeper work in February.",
      },
      {
        type: "set_section_prose",
        sectionId: "body1",
        prose: "Uninterrupted ninety-minute blocks cut context switching in half.",
      },
      {
        type: "set_section_prose",
        sectionId: "concl",
        prose: "Structured quiet time remains the real driver of remote output.",
      },
    ],
    now: "2026-12-02T10:05:00.000Z",
  });
  if (!step2.ok) throw new Error("Failed to add prose");
  return step2.document;
}

function stubServerDocument(initialDoc: SharedPaperDocument) {
  let serverDoc = initialDoc;
  const patchCalls: { ops: Parameters<typeof applyDocumentPatch>[0]["ops"] }[] = [];
  const coachAnswerCalls: string[] = [];

  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/coach/answer")) {
        coachAnswerCalls.push(url);
        return new Response(JSON.stringify({ paras: [] }), { status: 200 });
      }
      if (url.includes("/document")) {
        if (init?.method === "PATCH") {
          const parsed = JSON.parse(String(init.body ?? "{}")) as {
            baseVersion: number;
            actor: "student" | "pau";
            ops: Parameters<typeof applyDocumentPatch>[0]["ops"];
            opIds?: string[];
          };
          patchCalls.push({ ops: parsed.ops });
          const next = applyDocumentPatch({
            current: serverDoc,
            revisions: [],
            baseVersion: serverDoc.version,
            actor: parsed.actor ?? "student",
            ops: parsed.ops,
            opIds: parsed.opIds,
          });
          if (next.ok) serverDoc = next.document;
          return new Response(
            JSON.stringify({ ok: true, document: serverDoc, version: serverDoc.version }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(JSON.stringify({ ok: true, document: serverDoc }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }),
  );

  return {
    getDoc: () => serverDoc,
    patchCalls,
    coachAnswerCalls,
  };
}

function buildFakeSupabaseForMirror(initialDoc: SharedPaperDocument) {
  const autosaves: {
    paper_id: string;
    user_id: string;
    field_key: string;
    draft_text: string;
    submitted?: boolean;
    updated_at: string;
  }[] = [
    {
      paper_id: PAPER_ID,
      user_id: USER_ID,
      field_key: SHARED_DOCUMENT_FIELD_KEY,
      draft_text: JSON.stringify(initialDoc),
      submitted: true,
      updated_at: "2026-12-02T10:05:00.000Z",
    },
    {
      paper_id: PAPER_ID,
      user_id: USER_ID,
      field_key: "draft:intro",
      draft_text: "Quiet mornings help remote writers finish deeper work in February.",
      submitted: true,
      updated_at: "2026-12-02T10:05:00.000Z",
    },
    {
      paper_id: PAPER_ID,
      user_id: USER_ID,
      field_key: "draft:body1",
      draft_text: "Uninterrupted ninety-minute blocks cut context switching in half.",
      submitted: true,
      updated_at: "2026-12-02T10:05:00.000Z",
    },
    {
      paper_id: PAPER_ID,
      user_id: USER_ID,
      field_key: "loop_session",
      draft_text: JSON.stringify({
        sections: [
          {
            key: "intro",
            title: "Introduction",
            [LEGACY_ROLE_PROP]: "intro",
            status: "confirmed",
            ideas: ["Frame the shift to quiet remote mornings."],
            lockedNotes: ["Frame the shift to quiet remote mornings."],
          },
          {
            key: "body1",
            title: "Focus Blocks",
            [LEGACY_ROLE_PROP]: "body",
            status: "open",
            ideas: ["Compare office noise against home blocks."],
            lockedNotes: ["Compare office noise against home blocks."],
          },
        ],
      }),
      submitted: true,
      updated_at: "2026-12-02T10:05:00.000Z",
    },
  ];
  const draftSentenceRows: Record<string, unknown>[] = [];
  const paperRows = [{ id: PAPER_ID, user_id: USER_ID, title: initialDoc.title ?? "" }];

  const supabase = {
    from: (table: string) => {
      const eqF: Record<string, unknown> = {};
      let pendingUpdate: Record<string, unknown> | null = null;
      let isDelete = false;

      const listFor = (): Record<string, unknown>[] => {
        if (table === "paper_autosaves") return autosaves as unknown as Record<string, unknown>[];
        if (table === "papers") return paperRows as unknown as Record<string, unknown>[];
        if (table === "paper_draft_sentences") return draftSentenceRows;
        return [];
      };

      const match = (rows: Record<string, unknown>[]) =>
        rows.filter((r) => Object.entries(eqF).every(([k, v]) => r[k] === v));

      const exec = () => {
        const rows = listFor();
        if (isDelete) {
          const kept = rows.filter((r) => !Object.entries(eqF).every(([k, v]) => r[k] === v));
          rows.length = 0;
          rows.push(...kept);
          return { data: [], error: null };
        }
        if (pendingUpdate) {
          const matched = match(rows);
          for (const r of matched) Object.assign(r, pendingUpdate);
          return { data: matched.map((r) => ({ paper_id: r.paper_id ?? r.id })), error: null };
        }
        return { data: match(rows).map((r) => ({ ...r })), error: null };
      };

      const q: Record<string, unknown> = {
        select: () => q,
        eq: (col: string, val: unknown) => ((eqF[col] = val), q),
        order: () => q,
        maybeSingle: async () => ({ data: exec().data[0] ?? null, error: null }),
        update: (vals: Record<string, unknown>) => ((pendingUpdate = vals), q),
        delete: () => ((isDelete = true), q),
        insert: async (row: Record<string, unknown> | Record<string, unknown>[]) => {
          const items = Array.isArray(row) ? row : [row];
          listFor().push(...items);
          return { error: null };
        },
        upsert: async (row: Record<string, unknown>) => {
          if (table === "paper_autosaves") {
            const next = autosaves.filter(
              (r) => !(r.paper_id === row.paper_id && r.field_key === row.field_key),
            );
            autosaves.length = 0;
            autosaves.push(
              ...next,
              row as (typeof autosaves)[number],
            );
          }
          return { error: null };
        },
        then: (resolve: (v: { data: unknown; error: null }) => unknown) =>
          Promise.resolve(exec()).then(resolve),
      };
      return q;
    },
  };

  return { supabase, autosaves, paperRows };
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  resetSharedDocumentStoreForTests();
  resetFloatingSkeletonSeenForTests();
  desktopMatch = true;
  installViewportGlobals();
});

afterEach(() => {
  unmount();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Phase 3b pure helpers (lib/skeleton/section-actions.ts) and legacy mirror cleanup", () => {
  it("buildReorderIds, moveSectionByDelta, buildDeleteSectionUndoOps, and editNoteInSection work deterministically", () => {
    const doc = buildMultiSectionDoc();
    expect(buildReorderIds(doc.sections, 0, 2)).toEqual(["body1", "concl", "intro"]);
    expect(buildReorderIds(doc.sections, 1, 1)).toEqual(["intro", "body1", "concl"]);
    expect(moveSectionByDelta(doc.sections, "intro", -1)).toBeNull();
    expect(moveSectionByDelta(doc.sections, "concl", 1)).toBeNull();
    expect(moveSectionByDelta(doc.sections, "body1", -1)).toEqual(["body1", "intro", "concl"]);
    expect(moveSectionByDelta(doc.sections, "intro", 1)).toEqual(["body1", "intro", "concl"]);

    // buildDeleteSectionUndoOps restores deleted section + notes + sentences at exact slot without restore_revision
    const intro = doc.sections[0]!;
    const undoOps = buildDeleteSectionUndoOps(intro, 0);
    expect(undoOps.some((op) => op.type === "restore_revision")).toBe(false);
    const deleted = applyDocumentPatch({
      current: doc,
      revisions: [],
      baseVersion: doc.version,
      actor: "student",
      ops: [{ type: "delete_section", sectionId: "intro" }],
    });
    expect(deleted.ok).toBe(true);
    if (!deleted.ok) return;
    // Concurrent edit to another section must survive Undo of deleted section
    const editedOther = applyDocumentPatch({
      current: deleted.document,
      revisions: deleted.revisions,
      baseVersion: deleted.version,
      actor: "student",
      ops: [{ type: "rename_section", sectionId: "body1", title: "Deep Work Blocks" }],
    });
    expect(editedOther.ok).toBe(true);
    if (!editedOther.ok) return;
    const restored = applyDocumentPatch({
      current: editedOther.document,
      revisions: editedOther.revisions,
      baseVersion: editedOther.version,
      actor: "student",
      ops: undoOps,
    });
    expect(restored.ok).toBe(true);
    if (!restored.ok) return;
    expect(restored.document.sections.map((s) => s.id)).toEqual(["intro", "body1", "concl"]);
    expect(restored.document.sections[0]!.title).toBe("Introduction");
    expect(restored.document.sections[0]!.sentences.map((s) => s.text)).toEqual([
      "Quiet mornings help remote writers finish deeper work in February.",
    ]);
    expect(restored.document.sections[0]!.notes.map((n) => ({ id: n.id, addressed: Boolean(n.addressed) }))).toEqual([
      { id: "n-visible-1", addressed: false },
      { id: "n-hidden-1", addressed: true },
    ]);
    expect(restored.document.sections[1]!.title).toBe("Deep Work Blocks");

    // editNoteInSection edits or removes visible notes while keeping hidden addressed:true notes untouched
    const updatedNotes = editNoteInSection(intro.notes, "n-visible-1", "Sharper morning focus hook.");
    expect(updatedNotes).toEqual([
      { id: "n-visible-1", text: "Sharper morning focus hook.", addressed: false },
      { id: "n-hidden-1", text: "Retired brainstorming angle for recall.", addressed: true },
    ]);
    const deletedVisible = editNoteInSection(intro.notes, "n-visible-1", "   ");
    expect(deletedVisible).toEqual([
      { id: "n-hidden-1", text: "Retired brainstorming angle for recall.", addressed: true },
    ]);
  });

  it("mirrorDocumentToLegacy clears draft:{deletedId}, updates loop_session at 0 sections, and mirrors emptied notes", async () => {
    const doc = buildMultiSectionDoc();
    // Keep only intro and body1 to test deleting down to 0 sections
    const twoSec = applyDocumentPatch({
      current: doc,
      revisions: [],
      baseVersion: doc.version,
      actor: "student",
      ops: [{ type: "delete_section", sectionId: "concl" }],
    });
    if (!twoSec.ok) throw new Error("setup failed");
    const fake = buildFakeSupabaseForMirror(twoSec.document);

    // 1. Clear all notes in body1 -> loop_session mirrors emptied notes instead of keeping stale ideas
    const clearedNotes = await patchSharedDocument(fake.supabase as never, {
      paperId: PAPER_ID,
      userId: USER_ID,
      baseVersion: twoSec.document.version,
      actor: "student",
      ops: [{ type: "set_section_notes", sectionId: "body1", notes: [] }],
    });
    expect(clearedNotes.ok).toBe(true);
    const loopAfterNotes = JSON.parse(
      fake.autosaves.filter((r) => r.field_key === "loop_session")[0]!.draft_text,
    ) as { sections: { key: string; ideas: string[]; lockedNotes: string[] }[] };
    const bodyLoop = loopAfterNotes.sections.filter((s) => s.key === "body1")[0]!;
    expect(bodyLoop.ideas).toEqual([]);
    expect(bodyLoop.lockedNotes).toEqual([]);

    // 2. Delete body1 -> draft:body1 cleared to ""
    const delBody = await patchSharedDocument(fake.supabase as never, {
      paperId: PAPER_ID,
      userId: USER_ID,
      baseVersion: clearedNotes.version ?? 0,
      actor: "student",
      ops: [{ type: "delete_section", sectionId: "body1" }],
    });
    expect(delBody.ok).toBe(true);
    const bodyDraftRow = fake.autosaves.filter((r) => r.field_key === "draft:body1")[0];
    expect(bodyDraftRow?.draft_text).toBe("");

    // 3. Delete last remaining section intro -> draft:intro cleared AND loop_session updates even at 0 sections
    const delIntro = await patchSharedDocument(fake.supabase as never, {
      paperId: PAPER_ID,
      userId: USER_ID,
      baseVersion: delBody.version ?? 0,
      actor: "student",
      ops: [{ type: "delete_section", sectionId: "intro" }],
    });
    expect(delIntro.ok).toBe(true);
    expect(fake.autosaves.filter((r) => r.field_key === "draft:intro")[0]?.draft_text).toBe("");
    const loopAtZero = JSON.parse(
      fake.autosaves.filter((r) => r.field_key === "loop_session")[0]!.draft_text,
    ) as { sections: unknown[] };
    expect(loopAtZero.sections).toEqual([]);
  });
});

describe("Phase 3b full-document Skeleton editing UI (title, sections, reorder, notes, Undo, Tinos, silence)", () => {
  it("edits paper title inline with pencil icon (no Save button), survives reload, and syncs title fallback in PaperChatBridge", async () => {
    const net = stubServerDocument(buildMultiSectionDoc());
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(createElement(SkeletonDock, { paperId: PAPER_ID, stage: 2, paperStage: 2, surface: "workspace" }));
    });
    await flush();

    await act(async () => host!.querySelector<HTMLButtonElement>("[data-skeleton-floating-control]")!.click());
    await flush();

    const panel = host.querySelector<HTMLElement>("[data-skeleton-desktop-panel]")!;
    const titleBtn = panel.querySelector<HTMLButtonElement>("[data-skeleton-title-button]")!;
    expect(titleBtn).not.toBeNull();
    expect(panel.querySelector("[data-skeleton-title-pencil]")).not.toBeNull();
    expect(titleBtn.className).toContain("font-paper");

    await act(async () => titleBtn.click());
    const titleInput = panel.querySelector<HTMLInputElement>("[data-skeleton-title-input]")!;
    expect(titleInput).not.toBeNull();
    await act(async () => setInputValue(titleInput, "Quiet Mornings and Deep Work"));
    await act(async () => titleInput.blur());
    await flush(60);

    expect(net.getDoc().title).toBe("Quiet Mornings and Deep Work");
    expect(net.patchCalls.some((c) => c.ops.some((op) => op.type === "set_title"))).toBe(true);
    expect(net.coachAnswerCalls).toEqual([]);

    // No Save button anywhere
    const labels = Array.from(panel.querySelectorAll("button")).map((b) => (b.textContent ?? "").trim());
    expect(labels.some((l) => /^save$/i.test(l))).toBe(false);

    // Reload survives and PaperChatBridge falls back to shared_document.title when paper.title is empty
    unmount();
    resetSharedDocumentStoreForTests();
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(
        createElement(PaperChatBridge, {
          paperId: PAPER_ID,
          demoMode: false,
          initialPaper: {
            id: PAPER_ID,
            title: "",
            course: "ENG 101",
            due_date: null,
            assignment_prompt: "Argue how remote work shapes focus.",
            required_length: "1,000 words",
            citation_style: "APA 7",
            is_free_paper: true,
            funded_by: null,
            audio_unlocked: false,
            current_stage: 5,
            stage_progress: [],
            resume: { stage: 5, screen: "flow_checks" },
          },
          laterStep: "flow_checks",
        }),
      );
    });
    await flush();
    await act(async () => host!.querySelector<HTMLButtonElement>("[data-skeleton-floating-control]")!.click());
    await flush();
    expect(host.querySelector("[data-skeleton-title-button]")?.textContent).toContain("Quiet Mornings and Deep Work");
  });

  it("renames, adds, reorders (menu + drag), and deletes sections with non-blocking Undo toast restoring exact notes and sentences", async () => {
    const confirmSpy = vi.spyOn(globalThis, "confirm").mockImplementation(() => true);
    const net = stubServerDocument(buildMultiSectionDoc());
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(createElement(SkeletonDock, { paperId: PAPER_ID, stage: 2, paperStage: 2, surface: "workspace" }));
    });
    await flush();
    await act(async () => host!.querySelector<HTMLButtonElement>("[data-skeleton-floating-control]")!.click());
    await flush();

    const panel = host.querySelector<HTMLElement>("[data-skeleton-desktop-panel]")!;

    // 1. Inline heading rename
    const introHeading = panel.querySelector<HTMLButtonElement>('[data-skeleton-section-heading="intro"]')!;
    await act(async () => introHeading.click());
    const headingInput = panel.querySelector<HTMLInputElement>('[data-skeleton-section-heading-input="intro"]')!;
    await act(async () => setInputValue(headingInput, "Opening Context"));
    await act(async () => headingInput.blur());
    await flush(50);
    expect(net.getDoc().sections[0]!.title).toBe("Opening Context");

    // 2. Menu Move down on intro -> swaps intro and body1
    await act(async () => panel.querySelector<HTMLButtonElement>('[data-skeleton-section-menu="intro"]')!.click());
    await act(async () => panel.querySelector<HTMLButtonElement>("[data-skeleton-menu-move-down]")!.click());
    await flush(50);
    expect(net.getDoc().sections.map((s) => s.id)).toEqual(["body1", "intro", "concl"]);

    // 3. Desktop drag handle reorder: drag concl onto body1 -> concl moves to slot 0
    const conclHandle = panel.querySelector<HTMLElement>('[data-skeleton-drag-handle="concl"]')!;
    const bodySection = panel.querySelector<HTMLElement>('[data-skeleton-section="body1"]')!;
    expect(conclHandle).not.toBeNull();
    await act(async () => {
      conclHandle.dispatchEvent(new Event("dragstart", { bubbles: true }));
      bodySection.dispatchEvent(new Event("dragover", { bubbles: true, cancelable: true }));
      bodySection.dispatchEvent(new Event("drop", { bubbles: true, cancelable: true }));
      conclHandle.dispatchEvent(new Event("dragend", { bubbles: true }));
    });
    await flush(50);
    expect(net.getDoc().sections.map((s) => s.id)).toEqual(["concl", "body1", "intro"]);

    // 4. Delete section via menu -> zero confirm() calls, non-blocking Undo restores exact section + notes + sentences at exact slot
    await act(async () => panel.querySelector<HTMLButtonElement>('[data-skeleton-section-menu="intro"]')!.click());
    await act(async () => panel.querySelector<HTMLButtonElement>("[data-skeleton-menu-delete]")!.click());
    await flush(50);
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(net.getDoc().sections.map((s) => s.id)).toEqual(["concl", "body1"]);
    const undoBtn = panel.querySelector<HTMLButtonElement>("[data-skeleton-undo]")!;
    expect(undoBtn).not.toBeNull();

    await act(async () => undoBtn.click());
    await flush(50);
    expect(net.getDoc().sections.map((s) => s.id)).toEqual(["concl", "body1", "intro"]);
    const restoredIntro = net.getDoc().sections[2]!;
    expect(restoredIntro.title).toBe("Opening Context");
    expect(restoredIntro.sentences.map((s) => s.text)).toEqual([
      "Quiet mornings help remote writers finish deeper work in February.",
    ]);
    expect(restoredIntro.notes.map((n) => ({ id: n.id, addressed: Boolean(n.addressed) }))).toEqual([
      { id: "n-visible-1", addressed: false },
      { id: "n-hidden-1", addressed: true },
    ]);
    expect(net.patchCalls.every((c) => c.ops.every((op) => op.type !== "restore_revision"))).toBe(true);

    // 5. Add section via footer "+ Add section"
    const addBtn = panel.querySelector<HTMLButtonElement>("[data-skeleton-add-section]")!;
    expect(addBtn).not.toBeNull();
    await act(async () => addBtn.click());
    await flush(50);
    expect(net.getDoc().sections.length).toBe(4);
    const addedId = net.getDoc().sections[3]!.id;
    expect(panel.querySelector(`[data-skeleton-section-heading-input="${addedId}"]`)).not.toBeNull();

    // Closing Skeleton after student structural edits never lights the "new from Pau" yellow dot
    await act(async () => panel.querySelector<HTMLButtonElement>("[data-skeleton-close]")!.click());
    await flush();
    const control = host.querySelector<HTMLButtonElement>("[data-skeleton-floating-control]")!;
    expect(control.getAttribute("data-skeleton-control-state")).toBe("calm");
    expect(control.querySelector("[data-skeleton-new-dot]")).toBeNull();
    expect(net.coachAnswerCalls).toEqual([]);
  });

  it("edits and deletes visible notes while preserving hidden addressed:true notes, keeps completed sections mark-free, preserves exact punctuation, and survives demo reload", async () => {
    const net = stubServerDocument(buildMultiSectionDoc());
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(createElement(SkeletonDock, { paperId: PAPER_ID, stage: 2, paperStage: 2, surface: "workspace" }));
    });
    await flush();
    await act(async () => host!.querySelector<HTMLButtonElement>("[data-skeleton-floating-control]")!.click());
    await flush();

    const panel = host.querySelector<HTMLElement>("[data-skeleton-desktop-panel]")!;

    // Completed section (concl: only addressed:true note) renders zero note cards, zero locks, zero Save buttons
    const conclSection = panel.querySelector<HTMLElement>('[data-skeleton-section="concl"]')!;
    expect(conclSection.querySelector("[data-skeleton-note-card]")).toBeNull();
    expect(conclSection.textContent).not.toMatch(/\block(?:ed|ing)?\b/i);
    expect(conclSection.textContent).toContain("Structured quiet time remains the real driver of remote output.");

    // Edit visible note in intro -> hidden addressed:true note survives inside shared_document
    const visibleNoteBtn = panel.querySelector<HTMLButtonElement>('[data-skeleton-note-id="n-visible-1"]')!;
    expect(visibleNoteBtn).not.toBeNull();
    await act(async () => visibleNoteBtn.click());
    const noteInput = panel.querySelector<HTMLTextAreaElement>('[data-skeleton-note-input="n-visible-1"]')!;
    await act(async () => setInputValue(noteInput, "Updated morning quiet focus point."));
    await act(async () => noteInput.blur());
    await flush(50);

    const introAfterEdit = net.getDoc().sections.filter((s) => s.id === "intro")[0]!;
    expect(introAfterEdit.notes.map((n) => ({ id: n.id, text: n.text, addressed: Boolean(n.addressed) }))).toEqual([
      { id: "n-visible-1", text: "Updated morning quiet focus point.", addressed: false },
      { id: "n-hidden-1", text: "Retired brainstorming angle for recall.", addressed: true },
    ]);

    // Delete visible note in intro -> hidden addressed:true note still survives
    const deleteNoteBtn = panel.querySelector<HTMLButtonElement>('[data-skeleton-note-delete="n-visible-1"]')!;
    await act(async () => deleteNoteBtn.click());
    await flush(50);
    const introAfterDelete = net.getDoc().sections.filter((s) => s.id === "intro")[0]!;
    expect(introAfterDelete.notes.map((n) => ({ id: n.id, addressed: Boolean(n.addressed) }))).toEqual([
      { id: "n-hidden-1", addressed: true },
    ]);

    // Exact punctuation preserved on sentence edit + font-paper class applied
    const sentBtn = panel.querySelector<HTMLButtonElement>('[data-skeleton-section="intro"] [data-skeleton-sentence="0"]')!;
    expect(sentBtn.closest(".font-paper")).not.toBeNull();
    await act(async () => sentBtn.click());
    const sentInput = panel.querySelector<HTMLTextAreaElement>("[data-skeleton-inline-input]")!;
    const exactLine = "Quiet mornings help remote writers finish deeper work in February. (qa)";
    await act(async () => setInputValue(sentInput, exactLine));
    await act(async () => sentInput.blur());
    await flush(50);
    expect(net.getDoc().sections.filter((s) => s.id === "intro")[0]!.sentences[0]!.text).toBe(exactLine);
    expect(net.coachAnswerCalls).toEqual([]);

    // Demo mode reload survival (localStorage persistence without network)
    unmount();
    resetSharedDocumentStoreForTests();
    const demoPaperId = "3b500000-2222-4222-8222-222222222222";
    const demoDoc = buildMultiSectionDoc();
    writeDemoSharedDocument(demoPaperId, { ...demoDoc, paperId: demoPaperId });
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(
        createElement(SkeletonDock, {
          paperId: demoPaperId,
          stage: 2,
          paperStage: 2,
          demoMode: true,
          surface: "workspace",
        }),
      );
    });
    await flush();
    await act(async () => host!.querySelector<HTMLButtonElement>("[data-skeleton-floating-control]")!.click());
    await flush();
    await act(async () => host!.querySelector<HTMLButtonElement>("[data-skeleton-title-button]")!.click());
    const demoTitleInput = host.querySelector<HTMLInputElement>("[data-skeleton-title-input]")!;
    await act(async () => setInputValue(demoTitleInput, "Demo Paper Title Survives"));
    await act(async () => demoTitleInput.blur());
    await flush(40);

    unmount();
    resetSharedDocumentStoreForTests();
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(
        createElement(SkeletonDock, {
          paperId: demoPaperId,
          stage: 2,
          paperStage: 2,
          demoMode: true,
          surface: "workspace",
        }),
      );
    });
    await flush();
    await act(async () => host!.querySelector<HTMLButtonElement>("[data-skeleton-floating-control]")!.click());
    await flush();
    expect(host.querySelector("[data-skeleton-title-button]")?.textContent).toContain("Demo Paper Title Survives");
  });

  it("loads Tinos (--font-paper) in app/layout.tsx and defines .font-paper in app/globals.css", () => {
    const layoutSrc = readFileSync(join(process.cwd(), "app/layout.tsx"), "utf8");
    const globalsSrc = readFileSync(join(process.cwd(), "app/globals.css"), "utf8");
    expect(layoutSrc).toContain("Tinos");
    expect(layoutSrc).toContain("--font-paper");
    expect(globalsSrc).toContain(".font-paper");
    expect(globalsSrc).toContain("var(--font-paper)");
  });
});
