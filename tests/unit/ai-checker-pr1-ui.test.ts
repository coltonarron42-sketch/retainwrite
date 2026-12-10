// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { AI_CHECKER_RUBRIC_EMPTY_WARNING } from "@/lib/ai-checker/copy";
import { AiCheckerLanding } from "@/components/ai-checker/ai-checker-landing";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({}) })));
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

describe("AI checker rubric warning UI (#285)", () => {
  it("shows the prominent warning when rubric is empty", async () => {
    await act(async () => {
      root.render(createElement(AiCheckerLanding));
      await Promise.resolve();
    });
    const node = document.querySelector("[data-ai-checker-rubric-warning]");
    expect(node).toBeTruthy();
    expect(node?.textContent).toBe(AI_CHECKER_RUBRIC_EMPTY_WARNING);
  });
});