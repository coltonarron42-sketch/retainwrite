// @vitest-environment jsdom
import { existsSync, readFileSync } from "node:fs";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as skeletonDockModule from "@/components/skeleton/skeleton-dock";
import { SkeletonDock } from "@/components/skeleton/skeleton-dock";
import { SkeletonWorkspacePanel } from "@/components/skeleton/skeleton-workspace-panel";
import {
  applyDocumentPatch,
  createEmptySharedDocument,
  type SharedDocumentOp,
  type SharedPaperDocument,
} from "@/lib/papers/shared-document";
import {
  resetSharedDocumentStoreForTests,
  seedSharedDocument,
  useSharedDocument,
} from "@/lib/papers/use-shared-document";
import { publishSkeleton } from "@/lib/skeleton/live";
import type { SkeletonWorkspaceSection } from "@/lib/skeleton/floating-state";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PAPER_ID = "p4b-overlay-removed-paper";

function setTextareaValue(el: HTMLTextAreaElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

async function flushUi() {
  for (let tick = 0; tick < 6; tick += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

describe("Phase 4b: legacy dark SkeletonOverlay family removed", () => {
  let host: HTMLDivElement | null = null;
  let root: Root | null = null;

  beforeEach(() => {
    resetSharedDocumentStoreForTests();
    publishSkeleton(PAPER_ID, null);
    globalThis.scrollTo = vi.fn() as unknown as typeof globalThis.scrollTo;
    Object.defineProperty(globalThis, "matchMedia", {
      writable: true,
      configurable: true,
      value: () => ({
        matches: true,
        media: "(min-width: 1024px)",
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }),
    });
  });

  afterEach(() => {
    if (root) {
      act(() => root!.unmount());
      root = null;
    }
    host?.remove();
    host = null;
    document.body.innerHTML = "";
    publishSkeleton(PAPER_ID, null);
    resetSharedDocumentStoreForTests();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("removes legacy living-skeleton-views.tsx, living-nav.ts, and living-skeleton-ui.test.ts from disk", () => {
    expect(existsSync("components/skeleton/living-skeleton-views.tsx")).toBe(false);
    expect(existsSync("lib/skeleton/living-nav.ts")).toBe(false);
    expect(existsSync("tests/unit/living-skeleton-ui.test.ts")).toBe(false);
  });

  it("removes SkeletonOverlay export and legacy overlay imports/markers from skeleton-dock.tsx", () => {
    expect("SkeletonOverlay" in skeletonDockModule).toBe(false);
    const src = readFileSync("components/skeleton/skeleton-dock.tsx", "utf8");
    expect(src).not.toContain("SkeletonOverlay");
    expect(src).not.toContain("living-skeleton-views");
    expect(src).not.toContain("living-nav");
    expect(src).not.toContain("MarginRuleRail");
    expect(src).not.toContain("CheckBadge");
    expect(src).not.toContain("AttentionLabel");
    expect(src).not.toContain("NEEDS_ATTENTION");
    expect(src).not.toContain("Needs attention");
    expect(src).not.toContain('surface === "legacy"');
    expect(src).not.toContain('surface = "legacy"');
    expect(src).not.toContain("data-skeleton-overlay");
  });

  it("mounts v3 FloatingSkeletonControl by default when SkeletonDock has no surface prop", async () => {
    const doc = createEmptySharedDocument(PAPER_ID);
    const seeded: SharedPaperDocument = {
      ...doc,
      version: 1,
      title: "Sample Essay",
      sections: [
        {
          id: "intro",
          title: "Introduction",
          role: "intro",
          order: 0,
          status: "confirmed",
          prose: "First line of the intro.",
          sentences: [
            {
              id: "s0",
              text: "First line of the intro.",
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
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(JSON.stringify({ ok: true, document: seeded, version: seeded.version }), {
          status: 200,
        }),
      ),
    );

    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);

    await act(async () => {
      root!.render(createElement(SkeletonDock, { paperId: PAPER_ID, stage: 2, paperStage: 2 }));
    });
    await flushUi();

    const trigger = host.querySelector<HTMLButtonElement>("[data-skeleton-floating-control]");
    expect(trigger).not.toBeNull();
    expect(host.querySelector("[data-skeleton-tab]")).toBeNull();

    await act(async () => {
      trigger!.click();
    });
    await flushUi();

    expect(document.querySelector("[data-skeleton-panel]")).not.toBeNull();
    expect(document.querySelector("[data-skeleton-overlay]")).toBeNull();
  });

  it("sets sentence undo banner after + Add sentence in SkeletonWorkspacePanel so Undo deletes the added sentence", async () => {
    let serverDoc: SharedPaperDocument = {
      ...createEmptySharedDocument(PAPER_ID),
      version: 1,
      title: "Draft Essay",
      sections: [
        {
          id: "body",
          title: "Body",
          role: "body",
          order: 0,
          status: "confirmed",
          prose: "Existing sentence one.",
          sentences: [
            {
              id: "b0",
              text: "Existing sentence one.",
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
    };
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
            now: "2026-12-13T10:05:00.000Z",
          });
          if (applied.ok) {
            serverDoc = applied.document;
            return new Response(
              JSON.stringify({ ok: true, document: serverDoc, version: serverDoc.version }),
              { status: 200 },
            );
          }
          return new Response(JSON.stringify({ ok: false }), { status: 400 });
        }
        return new Response(
          JSON.stringify({ ok: true, document: serverDoc, version: serverDoc.version }),
          { status: 200 },
        );
      }),
    );

    const toWorkspaceSections = (doc: SharedPaperDocument): SkeletonWorkspaceSection[] =>
      doc.sections.map((sec) => ({
        id: sec.id,
        title: sec.title,
        role: sec.role,
        status: sec.status,
        prose: sec.prose,
        sentences: sec.sentences.map((s) => ({ id: s.id, text: s.text, order: s.order })),
        notes: [],
      }));

    seedSharedDocument(PAPER_ID, {
      title: serverDoc.title,
      sections: [
        {
          id: "body",
          title: "Body",
          role: "body",
          status: "confirmed",
          prose: "Existing sentence one.",
        },
      ],
    });

    function Harness() {
      const { document: doc } = useSharedDocument(PAPER_ID);
      return createElement(SkeletonWorkspacePanel, {
        mode: "desktop",
        paperId: PAPER_ID,
        paperTitle: doc.title,
        sharedDoc: doc,
        sections: toWorkspaceSections(doc),
        syncStatus: { label: "All changes saved", tone: "calm" },
        onClose: () => {},
      });
    }

    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);

    await act(async () => {
      root!.render(createElement(Harness));
    });
    await flushUi();

    await act(async () => {
      document.querySelector<HTMLButtonElement>('[data-skeleton-add-sentence="body"]')!.click();
    });
    const addBox = document.querySelector<HTMLTextAreaElement>("[data-skeleton-inline-add-input]")!;
    await act(async () => {
      addBox.focus();
      setTextareaValue(addBox, "Added sentence two.");
    });
    await act(async () => {
      addBox.blur();
    });
    await flushUi();

    const undoBtn = document.querySelector<HTMLButtonElement>("[data-skeleton-undo]");
    expect(undoBtn).not.toBeNull();

    const patchesBeforeUndo = sentPatches.length;
    await act(async () => {
      undoBtn!.click();
    });
    await flushUi();

    expect(sentPatches.slice(patchesBeforeUndo).flat()).toEqual([
      { type: "delete_sentence", sectionId: "body", sentencePos: 1 },
    ]);
  });
});
