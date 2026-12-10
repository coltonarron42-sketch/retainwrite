// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { PauScholarIcon } from "@/components/coach/pau-scholar-icon";
import { AppHeaderNav, PaperSessionHeader } from "@/components/app/paper-session-header";
import { CoachingComposerChips } from "@/components/stages/chat/coaching-composer-chips";
import { DraftingMainChat } from "@/components/stages/chat/drafting-main-chat";
import { PauPauGroup } from "@/components/stages/stage1/chat-bubbles";
import { showSectionFlowCheckButton } from "@/lib/drafting/section-flow-check";

vi.mock("next/navigation", () => ({
  usePathname: vi.fn(() => "/app/papers/p1/draft"),
}));

import { usePathname } from "next/navigation";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

describe("Pau Scholar icon", () => {
  it("renders 4b squared glasses SVG", () => {
    act(() => {
      root.render(createElement(PauScholarIcon, { size: 26 }));
    });
    expect(document.querySelector("[data-pau-scholar-icon] rect[rx='5.6']")).toBeTruthy();
  });
});

describe("paper session nav", () => {
  it("collapses account links to a menu on paper routes", () => {
    vi.mocked(usePathname).mockReturnValue("/app/papers/p1/stage/2");
    act(() => {
      root.render(
        createElement(PaperSessionHeader, {
          nav: createElement(AppHeaderNav, { accessKind: "user" }),
        }),
      );
    });
    expect(document.querySelector("[data-paper-session-menu]")).toBeTruthy();
    expect(document.querySelector('nav[aria-label="Account"] a[href="/app"]')).toBeNull();
    vi.mocked(usePathname).mockReturnValue("/app");
    act(() => {
      root.render(
        createElement(PaperSessionHeader, {
          nav: createElement(AppHeaderNav, { accessKind: "user" }),
        }),
      );
    });
    expect(document.querySelector("[data-paper-session-menu]")).toBeNull();
    expect(document.querySelector('nav[aria-label="Account"]')).toBeTruthy();
  });
});

describe("current question highlight", () => {
  it("marks the active Pau turn", () => {
    act(() => {
      root.render(createElement(PauPauGroup, { bubbles: ["Last move: one sentence."], currentQuestion: true }));
    });
    expect(document.querySelector("[data-current-question]")).toBeTruthy();
  });
});

describe("Flow check chip", () => {
  it("stays hidden until a sentence is saved", () => {
    expect(showSectionFlowCheckButton(0)).toBe(false);
    expect(showSectionFlowCheckButton(1)).toBe(true);
    act(() => {
      root.render(
        createElement(CoachingComposerChips, {
          onShowExample: () => undefined,
          showFlowCheck: false,
          onFlowCheck: () => undefined,
        }),
      );
    });
    expect(document.querySelector("[data-chip-flow-check]")).toBeNull();
  });

  it("fires flow check when shown", () => {
    const onFlowCheck = vi.fn();
    act(() => {
      root.render(
        createElement(CoachingComposerChips, {
          onShowExample: () => undefined,
          showFlowCheck: true,
          onFlowCheck,
        }),
      );
    });
    const btn = document.querySelector<HTMLButtonElement>("[data-chip-flow-check]")!;
    act(() => {
      btn.click();
    });
    expect(onFlowCheck).toHaveBeenCalledTimes(1);
  });
});

describe("DraftingMainChat", () => {
  it("mounts pinned assignment and slips", () => {
    act(() => {
      root.render(
        createElement(DraftingMainChat, {
          paperId: "p1",
          sectionTitle: "Introduction",
          progressIndex: 0,
          progressTotal: 3,
          assignmentTitle: "Unit 3",
          assignmentSubtitle: "Assignment · 5 pages",
          priorPauLines: ["Earlier line."],
          currentPrompt: "Write the next sentence.",
          savedSentences: ["First sentence."],
          draft: "",
          onDraftChange: () => undefined,
          onSend: () => undefined,
          showFlowCheck: true,
          onShowExample: () => undefined,
          onFlowCheck: () => undefined,
        }),
      );
    });
    expect(document.querySelector("[data-pinned-assignment-card]")).toBeTruthy();
    expect(document.querySelector("[data-sentence-manuscript-slip]")).toBeTruthy();
    expect(document.querySelector("[data-current-question]")).toBeTruthy();
  });
});