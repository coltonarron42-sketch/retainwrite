// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

// P3 (QA n=242): opening /app/papers/new created a blank paper right away. A paper should be
// created only when the student chooses to start one.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const calls: { url: string; method: string }[] = [];
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  calls.push({ url: String(input), method: init?.method ?? "GET" });
  return new Response(JSON.stringify({ id: "6a6a0000-1111-4111-8111-111111111111" }), { status: 200 });
}) as typeof fetch;

let root: Root | null = null;
let host: HTMLDivElement | null = null;

afterEach(async () => {
  await act(async () => root?.unmount());
  host?.remove();
  root = null;
});

describe("P3: /app/papers/new does not create a paper on visit", () => {
  it("makes no POST /api/papers until the student starts one, then creates it", async () => {
    calls.length = 0;
    const { NewPaperFlow } = await import("@/components/app/new-paper-flow");
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(createElement(NewPaperFlow, { stripeConfigured: false, mode: "live" }));
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(calls.filter((c) => c.method === "POST" && c.url === "/api/papers")).toEqual([]);
    const start = [...host.querySelectorAll("button")].filter((b) => /start/i.test(b.textContent ?? ""))[0];
    expect(start, "a Start button").toBeTruthy();
    await act(async () => {
      start!.click();
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(calls.filter((c) => c.method === "POST" && c.url === "/api/papers")).toHaveLength(1);
  });
});
