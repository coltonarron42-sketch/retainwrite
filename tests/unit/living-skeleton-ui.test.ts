// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { SkeletonDock, SkeletonOverlay } from "@/components/skeleton/skeleton-dock";
import {
  SkeletonUndoToast,
  type SkeletonUndoSnapshot,
} from "@/components/skeleton/skeleton-hand-edit";
import {
  sentenceRecordsFromAutosavePayload,
  updatedSentenceRecordsForProse,
} from "@/lib/skeleton/living-model";
import type { DraftSentenceRecord } from "@/lib/papers/sentence-records";
import { resetSharedDocumentStoreForTests } from "@/lib/papers/use-shared-document";
import type { PaperSection } from "@/lib/skeleton/sections";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SECTIONS: PaperSection[] = [
  {
    id: "intro",
    kicker: null,
    title: "introduction",
    group: "intro",
    sectionKey: "intro",
    completed: true,
    preview: [],
    notes: [],
  },
  {
    id: "ethics",
    kicker: null,
    title: "ethical principles that guide decisions as a leader",
    group: "body",
    sectionKey: "ethics",
    completed: true,
    preview: [],
    notes: [
      "Fairness: the same rules apply to everyone",
      "Honesty: I told my manager about the miscount the same day",
      "Respect for people's time off",
    ],
  },
  {
    id: "conclusion",
    kicker: null,
    title: "conclusion",
    group: "conclusion",
    sectionKey: "conclusion",
    completed: true,
    preview: [],
    notes: ["Back to that first closing shift", "Keep asking, keep improving"],
  },
  {
    id: "appendix",
    kicker: null,
    title: "appendix",
    group: "body",
    sectionKey: "appendix",
    completed: false,
    preview: [],
    notes: [],
  },
];

const INITIAL_DRAFTS: Record<string, string> = {
  intro: "This paper looks at one project I led and how I plan to keep growing.",
  ethics:
    "The principle I return to most is fairness. When I miscounted a deposit, I told my manager the same day.",
};

const INITIAL_RECORDS: Record<string, DraftSentenceRecord[]> = {
  ethics: [
    {
      id: "e0",
      text: "The principle I return to most is fairness.",
      order: 0,
      sourceIdeaIds: ["ethics:0"],
    },
    {
      id: "e1",
      text: "When I miscounted a deposit, I told my manager the same day.",
      order: 1,
      sourceIdeaIds: ["ethics:0", "ethics:1"],
    },
  ],
};

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  localStorage.clear();
  resetSharedDocumentStoreForTests();
  globalThis.scrollTo = vi.fn() as unknown as typeof globalThis.scrollTo;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

function setTextareaValue(el: HTMLTextAreaElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(
    globalThis.HTMLTextAreaElement.prototype,
    "value",
  )!.set!;
  setter.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

function LivingHarness({
  onClose = vi.fn(),
  onEditWithPau = vi.fn(),
  desktopOverride = false,
}: {
  onClose?: () => void;
  onEditWithPau?: (payload: {
    sectionKey: string;
    sectionTitle: string;
    sectionProse: string;
    sentencePos: number;
    sentenceText: string;
    composerSeed: string;
  }) => void;
  desktopOverride?: boolean;
}) {
  const [drafts, setDrafts] = useState<Record<string, string>>(INITIAL_DRAFTS);
  const [records, setRecords] =
    useState<Record<string, DraftSentenceRecord[]>>(INITIAL_RECORDS);
  const [undo, setUndo] = useState<SkeletonUndoSnapshot | null>(null);

  return createElement(SkeletonOverlay, {
    paperId: "paper-live",
    sections: SECTIONS,
    drafts,
    sentenceRecords: records,
    waiting: null,
    direction: null,
    interactive: () => true,
    canEdit: true,
    desktopOverride,
    undoToast: undo
      ? createElement(SkeletonUndoToast, {
          snapshot: undo,
          tone: "dark",
          onUndo: () => setUndo(null),
          onDismiss: () => setUndo(null),
        })
      : null,
    onSaved: (snap, nextProse) => {
      setDrafts((prev) => ({ ...prev, [snap.sectionKey]: nextProse }));
      setRecords((prev) => ({
        ...prev,
        [snap.sectionKey]: updatedSentenceRecordsForProse(prev[snap.sectionKey], nextProse),
      }));
      setUndo(snap);
    },
    onEditWithPau,
    onOpen: () => {},
    onClose,
    returnFocus: () => null,
  });
}

describe("Living Skeleton UI", () => {
  it("renders overview with checks only on drafted rows, ideas block on ideas-only, and needs attention only on empty", () => {
    act(() => {
      root.render(createElement(LivingHarness));
    });
    const dialog = document.querySelector("[data-skeleton-overlay]")!;
    expect(dialog.getAttribute("data-skeleton-screen")).toBe("overview");

    const introRow = dialog.querySelector('[data-skeleton-row="intro"]')!;
    const ethicsRow = dialog.querySelector('[data-skeleton-row="ethics"]')!;
    const conclusionRow = dialog.querySelector('[data-skeleton-row="conclusion"]')!;
    const appendixRow = dialog.querySelector('[data-skeleton-row="appendix"]')!;

    expect(introRow.querySelector("[data-skeleton-check]")).toBeTruthy();
    expect(ethicsRow.querySelector("[data-skeleton-check]")).toBeNull();
    expect(conclusionRow.querySelector("[data-skeleton-check]")).toBeNull();
    expect(conclusionRow.querySelector("[data-skeleton-idea-block]")).toBeTruthy();

    expect(appendixRow.querySelector('[data-skeleton-block="appendix"]')).toBeNull();
    expect(appendixRow.querySelector("[data-skeleton-attention]")?.textContent).toMatch(
      /needs attention/i,
    );

    const text = dialog.textContent ?? "";
    expect(text).not.toContain("I know what is expected of me.");
    expect(text).not.toContain("I'm getting close. I can see what remains.");
    expect(text).not.toContain("Early drafting");
    expect(text).not.toContain("Advanced drafting");
  });

  it("shows exact No ideas for a legacy sentence with no source link and keeps label View ideas", () => {
    act(() => {
      root.render(createElement(LivingHarness));
    });

    act(() => {
      document.querySelector<HTMLButtonElement>('[data-skeleton-block="intro"]')!.click();
    });
    act(() => {
      document.querySelector<HTMLButtonElement>('[data-skeleton-sentence="0"]')!.click();
    });

    const viewBtn = document.querySelector<HTMLButtonElement>("[data-skeleton-view-ideas]")!;
    const editBtn = document.querySelector<HTMLButtonElement>("[data-skeleton-edit-sentence]")!;
    expect(viewBtn.textContent).toBe("View ideas");
    expect(editBtn.textContent).toBe("Edit");
    expect(viewBtn.className).toContain("skel-plain-action");
    expect(editBtn.className).toContain("skel-plain-action");

    act(() => {
      viewBtn.click();
    });

    const noIdeas = document.querySelector("[data-skeleton-no-ideas]")!;
    expect(noIdeas.textContent).toBe("No ideas");
    expect(document.querySelector("[data-skeleton-compare-bar]")).toBeNull();
    expect(document.querySelector("[data-skeleton-compare-sentence]")?.textContent).toContain(
      "This paper looks at one project I led",
    );
    expect(document.querySelector("[data-skeleton-view-ideas]")).toBeNull();
    expect(document.querySelector("[data-skeleton-edit-sentence]")?.textContent).toBe("Edit");
  });

  it("shows linked ideas (single and many) in View ideas while label stays View ideas and leftover ideas stay visible", () => {
    act(() => {
      root.render(createElement(LivingHarness));
    });

    act(() => {
      document.querySelector<HTMLButtonElement>('[data-skeleton-block="ethics"]')!.click();
    });

    expect(document.querySelector('[data-skeleton-expanded="ethics"]')).toBeTruthy();
    expect(
      document.querySelector('[data-skeleton-expanded="ethics"] [data-skeleton-idea-block]')
        ?.textContent,
    ).toContain("Respect for people's time off");

    act(() => {
      document.querySelector<HTMLButtonElement>('[data-skeleton-sentence="0"]')!.click();
    });
    expect(document.querySelector("[data-skeleton-view-ideas]")?.textContent).toBe("View ideas");
    act(() => {
      document.querySelector<HTMLButtonElement>("[data-skeleton-view-ideas]")!.click();
    });
    expect(document.querySelectorAll("[data-skeleton-compare-idea]").length).toBe(1);
    expect(document.querySelector("[data-skeleton-compare-idea]")?.textContent).toBe(
      "Fairness: the same rules apply to everyone",
    );

    act(() => {
      document.querySelector<HTMLButtonElement>("[data-skeleton-back]")!.click();
    });
    act(() => {
      document.querySelector<HTMLButtonElement>('[data-skeleton-sentence="1"]')!.click();
    });
    expect(document.querySelector("[data-skeleton-view-ideas]")?.textContent).toBe("View ideas");
    act(() => {
      document.querySelector<HTMLButtonElement>("[data-skeleton-view-ideas]")!.click();
    });

    const linked = [...document.querySelectorAll("[data-skeleton-compare-idea]")].map(
      (el) => el.textContent,
    );
    expect(linked).toEqual([
      "Fairness: the same rules apply to everyone",
      "Honesty: I told my manager about the miscount the same day",
    ]);
  });

  it("saves a hand edit and returns directly to the Skeleton overview without AI or mic controls", async () => {
    const onEditWithPau = vi.fn();
    act(() => {
      root.render(createElement(LivingHarness, { onEditWithPau }));
    });

    act(() => {
      document.querySelector<HTMLButtonElement>('[data-skeleton-block="ethics"]')!.click();
    });
    act(() => {
      document.querySelector<HTMLButtonElement>('[data-skeleton-sentence="1"]')!.click();
    });
    act(() => {
      document.querySelector<HTMLButtonElement>("[data-skeleton-edit-sentence]")!.click();
    });

    const editPane = document.querySelector("[data-skeleton-hand-edit]")!;
    expect(document.querySelector("[data-skeleton-saved-cue]")?.textContent).toBe(
      "Saved as your words. Tighten only if you want to.",
    );
    expect(editPane.querySelector('[data-mic], [aria-label*="microphone" i]')).toBeNull();
    expect(editPane.textContent).not.toMatch(/rewrite|improve|suggest/i);
    expect(editPane.querySelector("[data-edit-with-pau]")?.textContent).toBe("Edit with Pau");

    const box = document.querySelector<HTMLTextAreaElement>("[data-skeleton-hand-input]")!;
    expect(document.querySelector("[data-skeleton-hand-save]")).toBeNull();
    const patchCalls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("/document") && init?.method === "PATCH") patchCalls.push(url);
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }),
    );
    await act(async () => {
      box.focus();
      setTextareaValue(box, "When I miscounted a deposit, I owned up right away.");
    });
    await act(async () => {
      box.blur();
      await Promise.resolve();
    });

    expect(patchCalls.length).toBeGreaterThanOrEqual(1);
    expect(document.querySelector("[data-skeleton-undo-toast]")).toBeTruthy();

    // Step back from edit -> sentence -> section, verifying the updated sentence is visible
    act(() => {
      document.querySelector<HTMLButtonElement>("[data-skeleton-back]")!.click();
    });
    act(() => {
      document.querySelector<HTMLButtonElement>("[data-skeleton-back]")!.click();
    });
    expect(
      document.querySelector('[data-skeleton-sentence="1"]')?.textContent,
    ).toBe("When I miscounted a deposit, I owned up right away.");
    vi.unstubAllGlobals();
  });

  it("supports Escape step-back stack and accordion single-open plus desktop split pane", () => {
    const onClose = vi.fn();
    act(() => {
      root.render(createElement(LivingHarness, { onClose, desktopOverride: true }));
    });

    expect(document.querySelector("[data-skeleton-desktop-layout]")).toBeTruthy();
    expect(document.querySelector("[data-skeleton-back]")?.textContent).toContain(
      "Back to your work",
    );

    act(() => {
      document.querySelector<HTMLButtonElement>('[data-skeleton-block="intro"]')!.click();
    });
    expect(document.querySelector('[data-skeleton-desktop-pane="intro"]')).toBeTruthy();
    expect(document.querySelector("[data-skeleton-eyebrow]")?.textContent).toBe("Section 1 of 4");

    act(() => {
      document.querySelector<HTMLButtonElement>('[data-skeleton-block="ethics"]')!.click();
    });
    expect(document.querySelector('[data-skeleton-desktop-pane="intro"]')).toBeNull();
    expect(document.querySelector('[data-skeleton-desktop-pane="ethics"]')).toBeTruthy();
    expect(document.querySelector("[data-skeleton-eyebrow]")?.textContent).toBe("Section 2 of 4");

    act(() => {
      document.querySelector<HTMLButtonElement>('[data-skeleton-sentence="0"]')!.click();
    });
    act(() => {
      document.querySelector<HTMLButtonElement>("[data-skeleton-view-ideas]")!.click();
    });
    expect(document.querySelector("[data-skeleton-overlay]")?.getAttribute("data-skeleton-screen")).toBe(
      "compare",
    );

    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    });
    expect(document.querySelector("[data-skeleton-overlay]")?.getAttribute("data-skeleton-screen")).toBe(
      "selected",
    );

    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    });
    expect(document.querySelector("[data-skeleton-overlay]")?.getAttribute("data-skeleton-screen")).toBe(
      "section",
    );

    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    });
    expect(document.querySelector("[data-skeleton-overlay]")?.getAttribute("data-skeleton-screen")).toBe(
      "overview",
    );
    expect(onClose).not.toHaveBeenCalled();

    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("loads persisted sentenceRecords from GET autosave in SkeletonDock for View ideas and No ideas", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/skeleton")) {
        return new Response(JSON.stringify({ view: null, building: false }), { status: 200 });
      }
      if (url.endsWith("/autosave")) {
        return new Response(
          JSON.stringify({
            session: {
              sections: [
                {
                  key: "intro",
                  kind: "intro",
                  status: "confirmed",
                  title: "introduction",
                  ideas: ["Intro hook idea"],
                  lockedNotes: ["Intro hook idea"],
                },
                {
                  key: "ethics",
                  kind: "body",
                  status: "confirmed",
                  title: "ethical principles",
                  ideas: ["Honesty builds trust"],
                  lockedNotes: ["Honesty builds trust"],
                },
              ],
            },
            drafts: [
              { fieldKey: "draft:intro", text: "Legacy intro sentence." },
              { fieldKey: "draft:ethics", text: "I told my manager the same day." },
            ],
            sentenceRecords: {
              ethics: [
                {
                  id: "s-ethics-0",
                  text: "I told my manager the same day.",
                  order: 0,
                  sourceIdeaIds: ["ethics:0"],
                },
              ],
            },
          }),
          { status: 200 },
        );
      }
      return new Response("{}", { status: 404 });
    });

    try {
      act(() => {
        root.render(
          createElement(SkeletonDock, {
            paperId: "paper-dock-1",
            stage: 5,
            paperStage: 5,
          }),
        );
      });

      await act(async () => {
        document.querySelector<HTMLButtonElement>("[data-skeleton-open]")!.click();
        await Promise.resolve();
        await Promise.resolve();
      });

      act(() => {
        document.querySelector<HTMLButtonElement>('[data-skeleton-block="ethics"]')!.click();
      });
      act(() => {
        document.querySelector<HTMLButtonElement>('[data-skeleton-sentence="0"]')!.click();
      });
      act(() => {
        document.querySelector<HTMLButtonElement>("[data-skeleton-view-ideas]")!.click();
      });
      expect(document.querySelector("[data-skeleton-compare-idea]")?.textContent).toBe(
        "Honesty builds trust",
      );

      act(() => {
        document.querySelector<HTMLButtonElement>('[data-skeleton-block="intro"]')!.click();
      });
      act(() => {
        document.querySelector<HTMLButtonElement>('[data-skeleton-sentence="0"]')!.click();
      });
      act(() => {
        document.querySelector<HTMLButtonElement>("[data-skeleton-view-ideas]")!.click();
      });
      expect(document.querySelector("[data-skeleton-no-ideas]")?.textContent).toBe("No ideas");
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("shows legacy sentences and drafted checks for a Flow checks paper even when skeleton fetch fails", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/skeleton")) {
        return new Response("error", { status: 500 });
      }
      if (url.endsWith("/autosave")) {
        return new Response(
          JSON.stringify({
            resume: { stage: 2, screen: "flow_checks" },
            session: {
              sections: [
                {
                  key: "intro",
                  kind: "intro",
                  status: "confirmed",
                  title: "introduction",
                  ideas: ["Intro hook idea", "Intro thesis idea"],
                  lockedNotes: ["Intro hook idea", "Intro thesis idea"],
                },
                {
                  key: "ethics",
                  kind: "body",
                  status: "confirmed",
                  title: "ethical principles",
                  ideas: ["Fairness counts", "Honesty builds trust"],
                  lockedNotes: ["Fairness counts", "Honesty builds trust"],
                },
              ],
            },
            drafts: [
              { fieldKey: "draft:intro", text: "Legacy drafted intro sentence." },
              { fieldKey: "draft:ethics", text: "Legacy drafted ethics sentence." },
              { fieldKey: "flow_checks", text: JSON.stringify({ v: 1, resolved: {} }) },
            ],
            sentenceRecords: {},
          }),
          { status: 200 },
        );
      }
      return new Response("{}", { status: 404 });
    });

    try {
      act(() => {
        root.render(
          createElement(SkeletonDock, {
            paperId: "paper-flow-legacy",
            stage: 2,
            paperStage: 2,
          }),
        );
      });

      await act(async () => {
        document.querySelector<HTMLButtonElement>("[data-skeleton-open]")!.click();
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
      });

      const introRow = document.querySelector('[data-skeleton-row="intro"]')!;
      const ethicsRow = document.querySelector('[data-skeleton-row="ethics"]')!;
      expect(introRow.getAttribute("data-skeleton-progress")).toBe("drafted");
      expect(ethicsRow.getAttribute("data-skeleton-progress")).toBe("drafted");
      expect(introRow.querySelector("[data-skeleton-check]")).toBeTruthy();
      expect(ethicsRow.querySelector("[data-skeleton-check]")).toBeTruthy();

      act(() => {
        document.querySelector<HTMLButtonElement>('[data-skeleton-block="ethics"]')!.click();
      });
      const sentBtn = document.querySelector<HTMLButtonElement>('[data-skeleton-sentence="0"]')!;
      expect(sentBtn.textContent).toBe("Legacy drafted ethics sentence.");
      act(() => {
        sentBtn.click();
      });
      act(() => {
        document.querySelector<HTMLButtonElement>("[data-skeleton-view-ideas]")!.click();
      });
      expect(document.querySelector("[data-skeleton-no-ideas]")?.textContent).toBe("No ideas");
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("shows distinct ideas and exact No ideas for two sentences in one section without section fallback", () => {
    const records: Record<string, DraftSentenceRecord[]> = {
      ethics: [
        {
          id: "s-linked",
          text: "I told my manager about the miscount the same day.",
          order: 0,
          sourceIdeaIds: ["ethics:1"],
        },
        {
          id: "s-unlinked",
          text: "That moment shaped how I lead shifts now.",
          order: 1,
          sourceIdeaIds: [],
        },
      ],
    };

    act(() => {
      root.render(
        createElement(SkeletonOverlay, {
          paperId: "paper-compare",
          sections: SECTIONS,
          drafts: {
            ethics:
              "I told my manager about the miscount the same day. That moment shaped how I lead shifts now.",
          },
          sentenceRecords: records,
          waiting: null,
          direction: null,
          interactive: () => true,
          canEdit: false,
          onOpen: () => {},
          onClose: () => {},
          returnFocus: () => null,
        }),
      );
    });

    act(() => {
      document.querySelector<HTMLButtonElement>('[data-skeleton-block="ethics"]')!.click();
    });
    act(() => {
      document.querySelector<HTMLButtonElement>('[data-skeleton-sentence="0"]')!.click();
    });
    act(() => {
      document.querySelector<HTMLButtonElement>("[data-skeleton-view-ideas]")!.click();
    });
    const firstCompare = [...document.querySelectorAll("[data-skeleton-compare-idea]")].map(
      (el) => el.textContent,
    );
    expect(firstCompare).toEqual(["Honesty: I told my manager about the miscount the same day"]);

    act(() => {
      document.querySelector<HTMLButtonElement>("[data-skeleton-back]")!.click();
    });
    act(() => {
      document.querySelector<HTMLButtonElement>('[data-skeleton-sentence="1"]')!.click();
    });
    act(() => {
      document.querySelector<HTMLButtonElement>("[data-skeleton-view-ideas]")!.click();
    });
    expect(document.querySelectorAll("[data-skeleton-compare-idea]").length).toBe(0);
    expect(document.querySelector("[data-skeleton-no-ideas]")?.textContent).toBe("No ideas");
  });

  it("shows exact No ideas for a sibling-only sentence while a table-backed sentence keeps its idea", () => {
    const records = sentenceRecordsFromAutosavePayload({
      sentenceRecords: {
        ethics: [
          {
            id: "fresh-s1",
            text: "I told my manager about the miscount the same day.",
            order: 1,
            sourceIdeaIds: ["ethics:1"],
          },
        ],
      },
      drafts: [
        {
          fieldKey: "draft:ethics:sentences",
          updatedAt: "2026-12-11T07:40:31.591Z",
          text: JSON.stringify({
            v: 1,
            sentences: [
              {
                id: "legacy-s0",
                text: "Legacy sentence saved in the older store.",
                order: 0,
                sourceIdeaIds: ["ethics:0"],
              },
              {
                id: "fresh-s1",
                text: "I told my manager about the miscount the same day.",
                order: 1,
                sourceIdeaIds: ["ethics:0"],
              },
            ],
          }),
        },
      ],
    });

    act(() => {
      root.render(
        createElement(SkeletonOverlay, {
          paperId: "paper-legacy-vs-fresh",
          sections: SECTIONS,
          drafts: {
            ethics:
              "Legacy sentence saved in the older store. I told my manager about the miscount the same day.",
          },
          sentenceRecords: records,
          waiting: null,
          direction: null,
          interactive: () => true,
          canEdit: false,
          onOpen: () => {},
          onClose: () => {},
          returnFocus: () => null,
        }),
      );
    });

    act(() => {
      document.querySelector<HTMLButtonElement>('[data-skeleton-block="ethics"]')!.click();
    });
    act(() => {
      document.querySelector<HTMLButtonElement>('[data-skeleton-sentence="0"]')!.click();
    });
    act(() => {
      document.querySelector<HTMLButtonElement>("[data-skeleton-view-ideas]")!.click();
    });
    expect(document.querySelectorAll("[data-skeleton-compare-idea]").length).toBe(0);
    expect(document.querySelector("[data-skeleton-no-ideas]")?.textContent).toBe("No ideas");

    act(() => {
      document.querySelector<HTMLButtonElement>("[data-skeleton-back]")!.click();
    });
    act(() => {
      document.querySelector<HTMLButtonElement>('[data-skeleton-sentence="1"]')!.click();
    });
    act(() => {
      document.querySelector<HTMLButtonElement>("[data-skeleton-view-ideas]")!.click();
    });
    expect(
      [...document.querySelectorAll("[data-skeleton-compare-idea]")].map((el) => el.textContent),
    ).toEqual(["Honesty: I told my manager about the miscount the same day"]);
  });
});
