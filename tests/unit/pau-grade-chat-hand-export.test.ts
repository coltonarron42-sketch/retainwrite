// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import {
  PauGradeInChat,
  type PauGradeImproveBridge,
} from "@/components/stages/chat/pau-grade-in-chat";
import { writeImproveWalkProgress } from "@/lib/pau-grade/improve-walk-storage";
import type { PauGradeSnapshot } from "@/lib/pau-grade/types";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

vi.mock("@/lib/local/user-scope", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/local/user-scope")>();
  const store = new Map<string, string>();
  return {
    ...actual,
    readScoped: (key: string) => store.get(key) ?? null,
    writeScoped: (key: string, value: string) => {
      if (value) store.set(key, value);
      else store.delete(key);
    },
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SNAP: PauGradeSnapshot = {
  v: 1,
  at: 42,
  totalPercent: 62,
  reasoning: "r",
  basis: "student_goals",
  sections: [],
  criteria: [
    {
      name: "Assignment fit",
      weight: 1,
      scorePercent: 62,
      works: "Good start.",
      missing: "More depth.",
      where: "Body",
      why: "y",
      sectionKeys: ["body1"],
    },
    {
      name: "Evidence",
      weight: 40,
      scorePercent: 50,
      works: "w",
      missing: "m",
      where: "Body",
      why: "y2",
      highlight: "biggest_opportunity",
      sectionKeys: ["body1"],
    },
  ],
};

const BRIDGE: PauGradeImproveBridge = {
  sections: [
    { key: "intro", title: "Introduction", kind: "intro" },
    { key: "body1", title: "Body", kind: "body" },
  ],
  thesis: "Schools should start later.",
  sentences: [],
  emptySectionTitles: [],
  onFocusSection: vi.fn(),
  onWalkExamples: vi.fn(),
};

function stubGradeFetch() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url.includes("/pau-grade/deliverable")) {
        return {
          ok: true,
          json: async () => ({ ok: true, status: "ready", ready: true }),
        };
      }
      if (url.endsWith("/pau-grade")) {
        return {
          ok: true,
          json: async () => ({ ok: true, snapshot: SNAP, outOfDate: false }),
        };
      }
      return { ok: true, json: async () => ({}) };
    }),
  );
}

function handExportBlockCount() {
  return document.querySelectorAll("[data-pau-grade-hand-export]").length;
}

function pdfReadyCount() {
  return document.querySelectorAll("[data-pau-grade-pdf-ready]").length;
}

async function mountInChat(paperId = "p1") {
  await act(async () => {
    root.render(
      createElement(PauGradeInChat, {
        paperId,
        enabled: true,
        improveBridge: BRIDGE,
      }),
    );
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    cb(0);
    return 1;
  });
  vi.stubGlobal("cancelAnimationFrame", () => {});
  writeImproveWalkProgress("p1", null);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  stubGradeFetch();
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("single hand-graded export block in drafting chat (#353)", () => {
  it("shows exactly one hand export block when the grade is visible", async () => {
    await mountInChat();
    expect(document.querySelector("[data-pau-grade-improve-offer]")).toBeTruthy();
    expect(handExportBlockCount()).toBe(1);
    expect(pdfReadyCount()).toBe(1);
  });

  it("keeps one hand export block with the improve offer visible", async () => {
    await mountInChat();
    expect(document.querySelector("[data-pau-grade-improve-offer]")).toBeTruthy();
    expect(handExportBlockCount()).toBe(1);
    expect(pdfReadyCount()).toBe(1);
  });

  it("keeps one hand export block when the export-only strip is open", async () => {
    await mountInChat();
    const exportBtn = document.querySelector("[data-pau-grade-improve-export]") as HTMLButtonElement | null;
    expect(exportBtn).toBeTruthy();
    await act(async () => {
      exportBtn?.click();
      await Promise.resolve();
    });
    expect(document.querySelector("[data-pau-grade-export-only]")).toBeTruthy();
    expect(handExportBlockCount()).toBe(1);
    expect(pdfReadyCount()).toBe(1);
  });

  it("keeps one hand export block during an improve walk stop", async () => {
    writeImproveWalkProgress("p1", { v: 1, snapshotAt: SNAP.at, stopIndex: 0, phase: "walking" });
    await mountInChat();
    expect(document.querySelector("[data-pau-grade-improve-stop]")).toBeTruthy();
    expect(handExportBlockCount()).toBe(1);
    expect(pdfReadyCount()).toBe(1);
  });

  it("keeps one hand export block on the end-of-walk regrade prompt", async () => {
    writeImproveWalkProgress("p1", { v: 1, snapshotAt: SNAP.at, stopIndex: 2, phase: "complete_prompt" });
    await mountInChat();
    expect(document.querySelector("[data-pau-grade-improve-end-prompt]")).toBeTruthy();
    expect(handExportBlockCount()).toBe(1);
    expect(pdfReadyCount()).toBe(1);
  });
});