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

vi.mock("@/lib/papers/persist", () => ({
  persistField: vi.fn(async () => true),
}));

import { persistField } from "@/lib/papers/persist";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.mocked(persistField).mockClear();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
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

  it("shows Saving… while persist is in flight", async () => {
    let resolve: (v: boolean) => void = () => {};
    vi.mocked(persistField).mockImplementationOnce(
      () =>
        new Promise((r) => {
          resolve = r;
        }),
    );
    renderEdit({ kind: "edit", sentenceIndex: 0 });
    const input = document.querySelector<HTMLTextAreaElement>("[data-skeleton-hand-input]")!;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")!.set!;
      setter.call(input, "Revised first.");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    act(() => {
      document.querySelector<HTMLButtonElement>("[data-skeleton-hand-save]")!.click();
    });
    expect(document.querySelector<HTMLButtonElement>("[data-skeleton-hand-save]")!.textContent).toMatch(/Saving/);
    await act(async () => {
      resolve(true);
      await Promise.resolve();
    });
  });

  it("disables Save while the box is empty", () => {
    renderEdit({ kind: "add", insertAt: 1 });
    const save = document.querySelector<HTMLButtonElement>("[data-skeleton-hand-save]")!;
    expect(save.disabled).toBe(true);
    expect(document.querySelector<HTMLTextAreaElement>("[data-skeleton-hand-input]")!.value).toBe("");
  });

  it("enables Save when draft has text and persists on save", async () => {
    const onSaved = vi.fn();
    renderEdit({ kind: "edit", sentenceIndex: 0 }, onSaved);
    const input = document.querySelector<HTMLTextAreaElement>("[data-skeleton-hand-input]")!;
    await act(async () => {
      input.focus();
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")!.set!;
      setter.call(input, "Revised first.");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const save = document.querySelector<HTMLButtonElement>("[data-skeleton-hand-save]")!;
    expect(save.disabled).toBe(false);
    await act(async () => {
      save.click();
    });
    expect(persistField).toHaveBeenCalled();
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it("asks before discarding unsaved text on Back", async () => {
    const confirm = vi.spyOn(window, "confirm");
    const onBack = vi.fn();
    renderEdit({ kind: "edit", sentenceIndex: 0 }, vi.fn(), onBack);
    const input = document.querySelector<HTMLTextAreaElement>("[data-skeleton-hand-input]")!;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")!.set!;
      setter.call(input, "Changed but not saved.");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    confirm.mockReturnValueOnce(false);
    act(() => {
      document.querySelector<HTMLButtonElement>("[data-skeleton-edit-back]")!.click();
    });
    expect(confirm).toHaveBeenCalled();
    expect(onBack).not.toHaveBeenCalled();
    confirm.mockReturnValueOnce(true);
    act(() => {
      document.querySelector<HTMLButtonElement>("[data-skeleton-edit-back]")!.click();
    });
    expect(onBack).toHaveBeenCalledTimes(1);
    confirm.mockRestore();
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
      mode: { kind: "edit", sentenceIndex: 0 },
      onBack: () => setView("overview"),
      onSaved: (snap, _next) => {
        setUndo(snap);
        setView("overview");
      },
    });
  }

  it("lands on overview with undo after save", async () => {
    act(() => {
      root.render(createElement(HandFlowHarness));
    });
    const input = document.querySelector<HTMLTextAreaElement>("[data-skeleton-hand-input]")!;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")!.set!;
      setter.call(input, "Saved revision.");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      document.querySelector<HTMLButtonElement>("[data-skeleton-hand-save]")!.click();
    });
    expect(document.querySelector("[data-test-overview]")).toBeTruthy();
    expect(document.querySelector("[data-skeleton-undo-toast]")).toBeTruthy();
  });
});