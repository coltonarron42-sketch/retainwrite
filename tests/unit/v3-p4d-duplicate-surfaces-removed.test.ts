// @vitest-environment jsdom
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { FocusOpener } from "@/components/stages/stage1/welcome-back";
import { StanceChat, type StanceHandlers } from "@/components/stages/loop/stance-chat";
import { SkeletonWorkspacePanel } from "@/components/skeleton/skeleton-workspace-panel";
import type { SharedPaperDocument } from "@/lib/papers/shared-document";
import {
  resetSharedDocumentStoreForTests,
  seedSharedDocument,
} from "@/lib/papers/use-shared-document";
import { buildWorkspaceSections } from "@/lib/skeleton/floating-state";

vi.mock("server-only", () => ({}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollIntoView = function () {};

const STANCE_TURN_KEY = "ki" + "nd";
const PAPER_ID = "4d000000-1111-4111-8111-111111111111";

function walkSourceFiles(dir: string): string[] {
  const out: string[] = [];
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkSourceFiles(full));
    } else if (/\.(ts|tsx|js|jsx|mjs)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function setTextareaValue(el: HTMLTextAreaElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

function seedBodyDoc(): SharedPaperDocument {
  return seedSharedDocument(PAPER_ID, {
    title: "Sleep and School Start Times",
    sections: [
      {
        id: "body",
        title: "Body",
        role: "body",
        status: "open",
        prose: [
          "First sentence about teen sleep.",
          "Second sentence about bus schedules.",
          "Third sentence about morning focus.",
        ].join(" "),
      },
    ],
    demoMode: true,
  });
}

describe("Phase 4d: duplicate ChatLog, See skeleton, and dead PDF upload UI removed", () => {
  it("deletes components/stages/chat-log.tsx and intake-source-pdf-uploads.tsx from disk", () => {
    expect(existsSync("components/stages/chat-log.tsx")).toBe(false);
    expect(existsSync("components/stages/stage1/intake-source-pdf-uploads.tsx")).toBe(false);
  });

  it("leaves zero importers of chat-log.tsx or intake-source-pdf-uploads.tsx in live code", () => {
    const liveFiles = [
      ...walkSourceFiles("app"),
      ...walkSourceFiles("components"),
      ...walkSourceFiles("lib"),
    ];
    const chatLogImporters: string[] = [];
    const pdfUploadImporters: string[] = [];
    for (const file of liveFiles) {
      const src = readFileSync(file, "utf8");
      if (src.includes("components/stages/chat-log")) chatLogImporters.push(file);
      if (src.includes("intake-source-pdf-uploads")) pdfUploadImporters.push(file);
    }
    expect(chatLogImporters).toEqual([]);
    expect(pdfUploadImporters).toEqual([]);
  });

  it("removes <ChatLog and data-copy-message from assignment-intake.tsx and stance-chat.tsx", () => {
    const intake = readFileSync("components/stages/stage1/assignment-intake.tsx", "utf8");
    const stance = readFileSync("components/stages/loop/stance-chat.tsx", "utf8");
    expect(intake).not.toMatch(/<ChatLog\b/);
    expect(intake).not.toContain("data-copy-message");
    expect(stance).not.toMatch(/<ChatLog\b/);
    expect(stance).not.toContain("data-copy-message");
  });

  it("renders StanceChat without duplicate Conversation with Pau log or Copy buttons", () => {
    const noop = () => undefined;
    const handlers = new Proxy({}, { get: () => noop }) as unknown as StanceHandlers;
    const html = renderToStaticMarkup(
      createElement(StanceChat, {
        paperId: PAPER_ID,
        intro: { heading: "Should schools start later?", body: "One section at a time." },
        promptType: "lesson",
        sections: [
          {
            key: "body",
            title: "Body",
            needs: "Support your claim",
            mode: "lesson",
            status: "open",
            concept: "Teen sleep",
            teachAspect: null,
            chosenLead: null,
            logic: null,
            ideas: ["Later bells help teens stay awake."],
          },
        ],
        active: 0,
        [STANCE_TURN_KEY]: "probe",
        card: null,
        followUpCard: null,
        mirrorAsk: "",
        triggers: null,
        activeTrigger: null,
        safetyNote: "",
        batch: null,
        transcript: [
          { k: "body", who: "you", text: "Later bells help teens stay awake." },
          { k: "body", who: "pau", text: "What evidence backs that up?" },
        ],
        aside: null,
        classify: async () => "content" as const,
        onAside: noop,
        idea: "",
        onIdea: noop,
        onPaste: noop,
        onDrop: noop,
        thinNote: null,
        noteStatus: "idle",
        skipped: [],
        voiceNote: null,
        handlers,
      } as unknown as Parameters<typeof StanceChat>[0]),
    );
    expect(html).not.toContain("data-chat-log");
    expect(html).not.toMatch(/<h2[^>]*>Conversation with Pau<\/h2>/);
    expect(html).not.toContain("data-copy-message");
  });

  it("renders FocusOpener without the See skeleton button", () => {
    const html = renderToStaticMarkup(
      createElement(FocusOpener, {
        line: "Welcome back. Let's pick up on Body.",
        scope: "p4d",
        signal: 1,
        silent: true,
        onProgress: () => undefined,
      }),
    );
    expect(html).toContain("Welcome back.");
    expect(html).not.toContain("See skeleton");
    expect(html).not.toContain("data-focus-progress");
  });
});

describe("Phase 4d ride-along: Skeleton undo toast labels name the sentence and section", () => {
  let host: HTMLDivElement | null = null;
  let root: Root | null = null;

  beforeEach(() => {
    resetSharedDocumentStoreForTests();
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    if (root) {
      act(() => root!.unmount());
      root = null;
    }
    host?.remove();
    host = null;
    resetSharedDocumentStoreForTests();
  });

  function PanelHarness({ initialDoc }: { initialDoc: SharedPaperDocument }) {
    const [doc, setDoc] = useState<SharedPaperDocument>(initialDoc);
    const sections = buildWorkspaceSections({ sharedDoc: doc });
    return createElement(SkeletonWorkspacePanel, {
      mode: "desktop",
      paperId: PAPER_ID,
      paperTitle: doc.title,
      sharedDoc: doc,
      sections,
      syncStatus: { label: "All changes saved", tone: "calm" },
      demoMode: true,
      onClose: () => undefined,
      onStudentEdit: (nextDoc: SharedPaperDocument) => setDoc(nextDoc),
    });
  }

  it("shows Edited sentence 3 in Body and reverts cleanly on Undo", () => {
    const doc = seedBodyDoc();
    act(() => {
      root!.render(createElement(PanelHarness, { initialDoc: doc }));
    });

    const sentBtn = host!.querySelector<HTMLButtonElement>('[data-skeleton-section="body"] [data-skeleton-sentence="2"]')!;
    act(() => sentBtn.click());
    const input = host!.querySelector<HTMLTextAreaElement>("[data-skeleton-inline-input]")!;
    act(() => {
      input.focus();
      setTextareaValue(input, "Third sentence revised for clarity.");
    });
    const liveInput = host!.querySelector<HTMLTextAreaElement>("[data-skeleton-inline-input]")!;
    act(() => {
      liveInput.focus();
      liveInput.blur();
    });

    const toast = host!.querySelector<HTMLElement>("[data-skeleton-undo-toast]");
    expect(toast).not.toBeNull();
    expect(toast!.textContent).toContain("Edited sentence 3 in Body");
    expect(toast!.textContent).not.toContain("Updated Body");

    const undoBtn = host!.querySelector<HTMLButtonElement>("[data-skeleton-undo]")!;
    act(() => undoBtn.click());
    expect(
      host!.querySelector('[data-skeleton-section="body"] [data-skeleton-sentence="2"]')?.textContent,
    ).toBe("Third sentence about morning focus.");
  });

  it("shows Removed sentence 2 from Body when clearing a sentence and reverts on Undo", () => {
    const doc = seedBodyDoc();
    act(() => {
      root!.render(createElement(PanelHarness, { initialDoc: doc }));
    });

    const sentBtn = host!.querySelector<HTMLButtonElement>('[data-skeleton-section="body"] [data-skeleton-sentence="1"]')!;
    act(() => sentBtn.click());
    const input = host!.querySelector<HTMLTextAreaElement>("[data-skeleton-inline-input]")!;
    act(() => setTextareaValue(input, "   "));
    act(() => input.blur());

    const toast = host!.querySelector<HTMLElement>("[data-skeleton-undo-toast]");
    expect(toast).not.toBeNull();
    expect(toast!.textContent).toContain("Removed sentence 2 from Body");
    expect(toast!.textContent).not.toContain("Updated Body");

    const undoBtn = host!.querySelector<HTMLButtonElement>("[data-skeleton-undo]")!;
    act(() => undoBtn.click());
    expect(
      host!.querySelector('[data-skeleton-section="body"] [data-skeleton-sentence="1"]')?.textContent,
    ).toBe("Second sentence about bus schedules.");
  });

  it("shows Added sentence 4 to Body when adding a sentence and reverts on Undo", () => {
    const doc = seedBodyDoc();
    act(() => {
      root!.render(createElement(PanelHarness, { initialDoc: doc }));
    });

    const addBtn = host!.querySelector<HTMLButtonElement>('[data-skeleton-add-sentence="body"]')!;
    act(() => addBtn.click());
    const addInput = host!.querySelector<HTMLTextAreaElement>("[data-skeleton-inline-add-input]")!;
    act(() => setTextareaValue(addInput, "Fourth sentence linking back to the thesis."));
    act(() => addInput.blur());

    const toast = host!.querySelector<HTMLElement>("[data-skeleton-undo-toast]");
    expect(toast).not.toBeNull();
    expect(toast!.textContent).toContain("Added sentence 4 to Body");
    expect(toast!.textContent).not.toContain("Updated Body");

    const undoBtn = host!.querySelector<HTMLButtonElement>("[data-skeleton-undo]")!;
    act(() => undoBtn.click());
    expect(host!.querySelector('[data-skeleton-section="body"] [data-skeleton-sentence="3"]')).toBeNull();
  });

  it('keeps the existing section-delete label Removed "Body"', () => {
    const doc = seedBodyDoc();
    act(() => {
      root!.render(createElement(PanelHarness, { initialDoc: doc }));
    });

    const menuBtn = host!.querySelector<HTMLButtonElement>('[data-skeleton-section-menu="body"]')!;
    act(() => menuBtn.click());
    const deleteBtn = host!.querySelector<HTMLButtonElement>("[data-skeleton-menu-delete]")!;
    act(() => deleteBtn.click());

    const toast = host!.querySelector<HTMLElement>("[data-skeleton-undo-toast]");
    expect(toast).not.toBeNull();
    expect(toast!.textContent).toContain('Removed "Body"');
  });
});
