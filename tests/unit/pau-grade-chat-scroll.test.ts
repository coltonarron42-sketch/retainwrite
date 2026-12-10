// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MAIN_CHAT_THREAD_COMPOSER_PAD } from "@/components/stages/chat/main-chat-chrome";
import { PauGradeInChat, scrollPauGradeBlockIntoView } from "@/components/stages/chat/pau-grade-in-chat";
import {
  composerDockClearanceStyle,
  composerDockHeightCSSValue,
  COMPOSER_DOCK_HEIGHT_VAR,
} from "@/lib/chat/composer-dock-metrics";
import { criterionMissingAfterDedupe } from "@/lib/pau-grade/criterion-assessment";
import type { PauGradeSnapshot } from "@/lib/pau-grade/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SNAP: PauGradeSnapshot = {
  v: 1,
  at: 1,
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
  ],
};

let host: HTMLDivElement;
let root: Root;
let scrollIntoView: ReturnType<typeof vi.fn>;

beforeEach(() => {
  scrollIntoView = vi.fn();
  HTMLElement.prototype.scrollIntoView = scrollIntoView;
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    cb(0);
    return 1;
  });
  vi.stubGlobal("cancelAnimationFrame", () => {});
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

describe("Pau grade thread vs composer (#339)", () => {
  it("measures the full fixed dock (chips + composer) and skips 0px CSS var", () => {
    const drafting = readFileSync("components/stages/chat/drafting-main-chat.tsx", "utf8");
    const dock = readFileSync("components/stages/stage1/chat-bubbles.tsx", "utf8");
    expect(drafting).toMatch(/<ComposerDock>[\s\S]*CoachingComposerChips/);
    expect(dock).toContain("data-composer-dock");
    expect(dock).toContain("ResizeObserver");
    expect(dock).toContain("composerDockHeightCSSValue");
    expect(composerDockHeightCSSValue(0)).toBeNull();
    expect(composerDockHeightCSSValue(142)).toBe("142px");
    expect(composerDockHeightCSSValue(0)).not.toBe("0px");
  });

  it("applies composer-height padding and scroll-margin from the dock variable", () => {
    const chrome = readFileSync("components/stages/chat/main-chat-chrome.tsx", "utf8");
    expect(chrome).toContain("data-main-chat-composer-pad");
    expect(chrome).toContain("MAIN_CHAT_THREAD_COMPOSER_PAD");
    expect(MAIN_CHAT_THREAD_COMPOSER_PAD).toContain(COMPOSER_DOCK_HEIGHT_VAR);
    const report = readFileSync("components/stages/chat/pau-grade-report-card.tsx", "utf8");
    const inchat = readFileSync("components/stages/chat/pau-grade-in-chat.tsx", "utf8");
    expect(report).toContain("composerDockClearanceStyle");
    expect(inchat).toContain("composerDockClearanceStyle");
    expect(inchat).toContain("improveOfferRef");
    expect(composerDockClearanceStyle().scrollMarginBottom).toContain(COMPOSER_DOCK_HEIGHT_VAR);
  });

  it("scrolls the stored card into view when a grade loads", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({ ok: true, snapshot: SNAP, outOfDate: false }),
      })),
    );
    await act(async () => {
      root.render(createElement(PauGradeInChat, { paperId: "p1", enabled: true }));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(scrollIntoView).toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("scrolls the unchanged offer into view", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url.includes("/pau-grade") && url.endsWith("/pau-grade")) {
        return {
          ok: true,
          json: async () => ({ ok: true, snapshot: SNAP, outOfDate: false }),
        };
      }
      return { ok: true, json: async () => ({}) };
    });
    vi.stubGlobal("fetch", fetchMock);
    await act(async () => {
      root.render(createElement(PauGradeInChat, { paperId: "p1", enabled: true, draftRevision: 0 }));
      await Promise.resolve();
      await Promise.resolve();
    });
    scrollIntoView.mockClear();
    const postFetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        ok: true,
        snapshot: SNAP,
        unchanged: true,
        outOfDate: false,
      }),
    }));
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo, init?: RequestInit) => {
        if (init?.method === "POST") return postFetch();
        return {
          ok: true,
          json: async () => ({ ok: true, snapshot: SNAP, outOfDate: false }),
        };
      }),
    );
    const button = document.querySelector("[data-pau-grade-regrade]") as HTMLButtonElement | null;
    expect(button).toBeTruthy();
    await act(async () => {
      button?.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(document.querySelector("[data-pau-grade-unchanged]")).toBeTruthy();
    expect(scrollIntoView).toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("exposes scroll helper for tests", () => {
    const el = document.createElement("div");
    document.body.appendChild(el);
    scrollPauGradeBlockIntoView(el);
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "end", behavior: "smooth" });
  });
});

describe("criterion works/missing dedupe (#338)", () => {
  it("replaces identical missing text with a gap note", () => {
    const line = "This section meets the bar for what you have so far.";
    expect(criterionMissingAfterDedupe(line, line, 72)).not.toBe(line);
    expect(criterionMissingAfterDedupe(line, line, 72)).toMatch(/gap/i);
  });

  it("omits missing when duplicate at high scores", () => {
    const line = "Strong thesis.";
    expect(criterionMissingAfterDedupe(line, line, 90)).toBe("");
  });
});

describe("Add something keeps main chat (#340)", () => {
  it("does not unmount DraftingMainChat when suppressPrompts is true", () => {
    const src = readFileSync("components/stages/drafting/drafting-stage.tsx", "utf8");
    expect(src).toContain("{mainChatV3 ? (");
    expect(src).not.toContain("mainChatV3 && !suppressPrompts");
    expect(src).toContain('currentPrompt={suppressPrompts ? "" : currentPauPrompt}');
  });
});