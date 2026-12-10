// @vitest-environment jsdom
/**
 * Regression for React #310: useSkeletonPauHandoff must run on every render,
 * including the CoachingLoop early-return paths before session is ready.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { CoachingLoop } from "@/components/stages/loop/coaching-loop";
import { publishSkeletonPauHandoff, clearSkeletonPauHandoff } from "@/lib/skeleton/pau-handoff";

vi.mock("@/lib/papers/persist", () => ({
  persistField: vi.fn(async () => true),
}));

vi.mock("@/lib/coach/pau-stream-client", () => ({
  fetchPauAnswer: vi.fn(async () => ({ paras: ["Pau only coaches; you write the sentence."] })),
  statusKindFor: () => "think",
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ASSIGNMENT =
  "Write a position paper for ENG 101. Include an introduction, body paragraphs, and a conclusion.";

const HANDOFF = {
  paperId: "hook-test-paper",
  sectionKey: "body",
  sectionTitle: "Body",
  sentenceIndex: 0,
  sentenceText: "First body sentence.",
  sectionProse: "First body sentence. Another one.",
  composerSeed: "",
};

function loopProps(assignmentPrompt: string | null = null) {
  return {
    paperId: "hook-test-paper",
    stage: 2,
    paperStage: 2,
    assignmentPrompt,
    persist: false,
    stageProgress: [{ stage: 2, status: "in_progress" as const }],
    onStageProgress: async () => true,
  };
}

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  clearSkeletonPauHandoff("hook-test-paper");
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  window.history.replaceState(null, "", "/app/papers/hook-test-paper/stage/2");
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  clearSkeletonPauHandoff("hook-test-paper");
});

describe("CoachingLoop hooks order", () => {
  it("survives early-return then full session without hooks mismatch", async () => {
    act(() => {
      root.render(createElement(CoachingLoop, loopProps(null)));
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(document.body.textContent).toContain("Your assignment");

    act(() => {
      root.render(createElement(CoachingLoop, loopProps(ASSIGNMENT)));
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(document.body.textContent).not.toContain("Your assignment");
  });

  it("renders Pau handoff while session is still null", async () => {
    publishSkeletonPauHandoff(HANDOFF);
    act(() => {
      root.render(createElement(CoachingLoop, loopProps(null)));
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(document.querySelector("[data-skeleton-pau-handoff-chat]")).toBeTruthy();
    expect(document.querySelector("[data-manuscript-slip]")).toBeTruthy();
  });

  it("keeps stable hooks when skeletonSection query is present on stage 2", async () => {
    window.history.replaceState(null, "", "/app/papers/hook-test-paper/stage/2?skeletonSection=body");
    act(() => {
      root.render(createElement(CoachingLoop, loopProps(ASSIGNMENT)));
    });
    await act(async () => {
      await Promise.resolve();
    });
    act(() => {
      root.render(createElement(CoachingLoop, loopProps(ASSIGNMENT)));
    });
    expect(document.body.textContent).not.toContain("Rendered more hooks");
  });
});