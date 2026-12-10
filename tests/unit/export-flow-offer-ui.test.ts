// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ExportActions } from "@/components/papers/export-actions";

const assign = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  assign.mockClear();
  Object.defineProperty(window, "location", {
    configurable: true,
    value: { assign },
  });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.includes("/export/flow-offer")) {
        return { ok: true, json: async () => ({ offer: true }) };
      }
      return { ok: false, json: async () => ({}) };
    }),
  );
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

describe("ExportActions flow offer UI", () => {
  it("skip and export proceeds to the download route", async () => {
    act(() => {
      root.render(createElement(ExportActions, { paperId: "p-offer", emptyTitles: [] }));
    });
    const pdf = host.querySelector("button:nth-of-type(2)") as HTMLButtonElement;
    await act(async () => {
      pdf.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(host.querySelector("[data-export-flow-offer]")).toBeTruthy();
    const skip = host.querySelector<HTMLButtonElement>("[data-export-skip-flow]")!;
    await act(async () => {
      skip.click();
    });
    expect(assign).toHaveBeenCalledWith("/api/papers/p-offer/export?format=pdf");
  });
});