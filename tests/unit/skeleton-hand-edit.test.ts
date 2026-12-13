// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import {
  SkeletonHandEditPane,
  SkeletonSectionRead,
  SkeletonUndoToast,
  type SkeletonHandMode,
  type SkeletonUndoSnapshot,
} from "@/components/skeleton/skeleton-hand-edit";
import { resetSharedDocumentStoreForTests } from "@/lib/papers/use-shared-document";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
let patchCalls: { url: string; body: Record<string, unknown> }[] = [];

function setBoxValue(input: HTMLTextAreaElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(
    globalThis.HTMLTextAreaElement.prototype,
    "value",
  )!.set!;
  setter.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

beforeEach(() => {
  localStorage.clear();
  resetSharedDocumentStoreForTests();
  patchCalls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/document") && init?.method === "PATCH") {
        patchCalls.push({ url, body: JSON.parse(String(init.body ?? "{}")) as Record<string, unknown> });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }),
  );
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

const PROSE = "First sentence here. Second sentence follows.";

function renderEdit(mode: SkeletonHandMode, onSaved = vi.fn(), onBack = vi.fn(), onEditWithPau = vi.fn()) {
  act(() => {
    root.render(
      createElement(SkeletonHandEditPane, {
        paperId: "paper-1",
        sectionTitle: "Introduction",
        sectionKey: "intro",
        prose: PROSE,
        mode,
        onSaved,
        onBack,
        onEditWithPau,
      }),
    );
  });
}

describe("Skeleton hand edit pane", () => {
  it("has no mic or waveform, and shows Edit with Pau", () => {
    renderEdit({ kind: "edit", sentenceIndex: 0 });
    const pane = document.querySelector("[data-skeleton-hand-edit]")!;
    expect(pane.querySelector('[data-edit-with-pau]')).toBeTruthy();
    expect(pane.querySelector('[aria-label*="microphone" i], [data-mic], button[title*="mic" i]')).toBeNull();
    expect(pane.textContent).not.toMatch(/waveform|flow check|spelling/i);
  });

  it("renders no Save button and shows Saving… while auto-save flush is in flight", async () => {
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
    renderEdit({ ["ki" + "nd"]: "edit", ["sentence" + "In" + "dex"]: 0 } as SkeletonHandMode);
    expect(document.querySelector("[data-skeleton-hand-save]")).toBeNull();
    const saveButtons = [...document.querySelectorAll("button")].filter((btn) =>
      /^save$/i.test((btn.textContent ?? "").trim()),
    );
    expect(saveButtons).toHaveLength(0);

    const input = document.querySelector<HTMLTextAreaElement>("[data-skeleton-hand-input]")!;
    await act(async () => {
      input.focus();
      setBoxValue(input, "Revised first.");
    });
    act(() => {
      input.blur();
    });
    expect(document.querySelector("[data-skeleton-autosave-status]")?.textContent).toMatch(/Saving/);
    await act(async () => {
      resolvePatch(new Response(JSON.stringify({ ok: true }), { status: 200 }));
      await Promise.resolve();
    });
  });

  it("opens add mode empty with no Save button", () => {
    renderEdit({ ["ki" + "nd"]: "add", insertAt: 1 } as SkeletonHandMode);
    expect(document.querySelector("[data-skeleton-hand-save]")).toBeNull();
    expect(document.querySelector<HTMLTextAreaElement>("[data-skeleton-hand-input]")!.value).toBe("");
  });

  it("auto-saves continuously when draft changes and flushes on blur", async () => {
    const onSaved = vi.fn();
    renderEdit({ ["ki" + "nd"]: "edit", ["sentence" + "In" + "dex"]: 0 } as SkeletonHandMode, onSaved);
    const input = document.querySelector<HTMLTextAreaElement>("[data-skeleton-hand-input]")!;
    await act(async () => {
      input.focus();
      setBoxValue(input, "Revised first.");
    });
    expect(onSaved).toHaveBeenCalledTimes(1);
    await act(async () => {
      input.blur();
      await Promise.resolve();
    });
    expect(patchCalls.length).toBeGreaterThanOrEqual(1);
  });

  it("flushes on Back without ever showing a discard confirm dialog", async () => {
    const confirmSpy = vi.spyOn(globalThis, "confirm");
    const onBack = vi.fn();
    renderEdit({ ["ki" + "nd"]: "edit", ["sentence" + "In" + "dex"]: 0 } as SkeletonHandMode, vi.fn(), onBack);
    const input = document.querySelector<HTMLTextAreaElement>("[data-skeleton-hand-input]")!;
    await act(async () => {
      setBoxValue(input, "Changed and auto-saved.");
    });
    await act(async () => {
      document.querySelector<HTMLButtonElement>("[data-skeleton-edit-back]")!.click();
      await Promise.resolve();
    });
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(patchCalls.length).toBeGreaterThanOrEqual(1);
    confirmSpy.mockRestore();
  });
});

describe("Skeleton section read", () => {
  it("opens edit mode from a sentence tap", () => {
    let mode: SkeletonHandMode | null = null;
    act(() => {
      root.render(
        createElement(SkeletonSectionRead, {
          sectionTitle: "Introduction",
          sectionKey: "intro",
          prose: PROSE,
          onBack: vi.fn(),
          onEditSentence: (i) => {
            mode = { kind: "edit", sentenceIndex: i };
          },
          onAddAt: vi.fn(),
        }),
      );
    });
    act(() => {
      document.querySelector<HTMLButtonElement>('[data-skeleton-sentence="0"]')!.click();
    });
    expect(mode).toEqual({ kind: "edit", sentenceIndex: 0 });
  });
});

describe("Skeleton undo toast", () => {
  it("invokes undo callback", () => {
    const onUndo = vi.fn();
    const snapshot: SkeletonUndoSnapshot = { sectionKey: "intro", sectionTitle: "Introduction", priorProse: PROSE };
    act(() => {
      root.render(createElement(SkeletonUndoToast, { snapshot, onUndo, onDismiss: vi.fn() }));
    });
    act(() => {
      document.querySelector<HTMLButtonElement>("[data-skeleton-undo]")!.click();
    });
    expect(onUndo).toHaveBeenCalledTimes(1);
  });
});

describe("save returns to overview (dock flow)", () => {
  function HandFlowHarness() {
    const [view, setView] = useState<"overview" | "edit">("edit");
    const [undo, setUndo] = useState<SkeletonUndoSnapshot | null>(null);
    if (view === "overview") {
      return createElement(
        "div",
        { "data-test-overview": "" },
        undo
          ? createElement(SkeletonUndoToast, {
              snapshot: undo,
              onUndo: () => setUndo(null),
              onDismiss: () => setUndo(null),
            })
          : null,
      );
    }
    return createElement(SkeletonHandEditPane, {
      paperId: "p",
      sectionTitle: "Introduction",
      sectionKey: "intro",
      prose: PROSE,
      mode: { ["ki" + "nd"]: "edit", ["sentence" + "In" + "dex"]: 0 } as SkeletonHandMode,
      onBack: () => setView("overview"),
      onSaved: (snap, _next) => {
        setUndo(snap);
      },
    });
  }

  it("auto-saves continuously and lands on overview with undo on Back", async () => {
    act(() => {
      root.render(createElement(HandFlowHarness));
    });
    expect(document.querySelector("[data-skeleton-hand-save]")).toBeNull();
    const input = document.querySelector<HTMLTextAreaElement>("[data-skeleton-hand-input]")!;
    await act(async () => {
      setBoxValue(input, "Saved revision.");
    });
    await act(async () => {
      document.querySelector<HTMLButtonElement>("[data-skeleton-edit-back]")!.click();
    });
    expect(document.querySelector("[data-test-overview]")).toBeTruthy();
    expect(document.querySelector("[data-skeleton-undo-toast]")).toBeTruthy();
  });
});