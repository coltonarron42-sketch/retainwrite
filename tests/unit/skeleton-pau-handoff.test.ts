// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { SkeletonPauHandoffChat } from "@/components/stages/loop/skeleton-pau-handoff-chat";
import { publishSkeletonPauHandoff, readSkeletonPauHandoff, clearSkeletonPauHandoff } from "@/lib/skeleton/pau-handoff";
import { readsAsFullReplacementSentence } from "@/lib/skeleton/replacement-sentence";

vi.mock("@/lib/papers/persist", () => ({
  persistField: vi.fn(async () => true),
}));

vi.mock("@/lib/coach/pau-stream-client", () => ({
  fetchPauAnswer: vi.fn(async () => ({ paras: ["Pau only coaches; you write the sentence."] })),
  statusKindFor: () => "think",
}));

import { persistField } from "@/lib/papers/persist";
import { fetchPauAnswer } from "@/lib/coach/pau-stream-client";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const HANDOFF = {
  paperId: "p1",
  sectionKey: "intro",
  sectionTitle: "Introduction",
  sentenceIndex: 0,
  sentenceText: "Original sentence here.",
  sectionProse: "Original sentence here. Second one.",
  composerSeed: "Draft in box",
};

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.mocked(persistField).mockClear();
  vi.mocked(fetchPauAnswer).mockClear();
  clearSkeletonPauHandoff("p1");
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  clearSkeletonPauHandoff("p1");
});

function renderChat() {
  act(() => {
    root.render(
      createElement(SkeletonPauHandoffChat, {
        paperId: "p1",
        stage: 2,
        handoff: HANDOFF,
      }),
    );
  });
}

function setComposer(text: string) {
  const input = document.querySelector<HTMLTextAreaElement>("[data-skeleton-pau-composer] textarea")!;
  const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")!.set!;
  act(() => {
    setter.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function clickSend() {
  const send = document.querySelector<HTMLButtonElement>('[data-skeleton-pau-composer] button[aria-label="Send"]')!;
  act(() => {
    send.click();
  });
}

describe("readsAsFullReplacementSentence", () => {
  it("accepts a full declarative sentence", () => {
    expect(readsAsFullReplacementSentence("Mission, vision and values matter for every company.")).toBe(true);
  });
  it("rejects short chat questions", () => {
    expect(readsAsFullReplacementSentence("How can I say this better?")).toBe(false);
  });
});

describe("SkeletonPauHandoffChat", () => {
  it("shows manuscript slip and rewrite placeholder", () => {
    publishSkeletonPauHandoff(HANDOFF);
    renderChat();
    expect(document.querySelector("[data-manuscript-slip]")).toBeTruthy();
    expect(document.querySelector<HTMLTextAreaElement>("[data-skeleton-pau-composer] textarea")!.placeholder).toBe(
      "Rewrite this sentence or ask Pau",
    );
    expect(readSkeletonPauHandoff("p1")?.composerSeed).toBe("Draft in box");
  });

  it("confirms Yes with exact student text only", async () => {
    renderChat();
    setComposer("Mission, vision and values matter for every company.");
    clickSend();
    expect(document.querySelector("[data-sentence-replace-confirm]")).toBeTruthy();
    await act(async () => {
      document.querySelector<HTMLButtonElement>("[data-sentence-replace-yes]")!.click();
    });
    expect(persistField).toHaveBeenCalledWith(
      "p1",
      expect.objectContaining({
        fieldKey: "draft:intro",
        text: "Mission, vision and values matter for every company. Second one.",
      }),
    );
    expect(readSkeletonPauHandoff("p1")).toBeNull();
  });

  it("Not yet leaves persist untouched", async () => {
    renderChat();
    setComposer("Mission, vision and values matter for every company.");
    clickSend();
    await act(async () => {
      document.querySelector<HTMLButtonElement>("[data-sentence-replace-not-yet]")!.click();
    });
    expect(persistField).not.toHaveBeenCalled();
  });

  it("does not persist Pau coaching text", async () => {
    renderChat();
    setComposer("What is wrong with my grammar?");
    clickSend();
    await act(async () => {
      await Promise.resolve();
    });
    expect(fetchPauAnswer).toHaveBeenCalled();
    expect(persistField).not.toHaveBeenCalled();
  });
});