// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { OutlineChat, composerText, rememberComposer } from "@/components/stages/loop/outline-chat";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollIntoView = function () {};
globalThis.scrollTo = () => {};

const PAPER_ID = "p-empty-box";
const SAVED_NOTE = "Locked body note that must never prefill the reply box.";

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function unmount() {
  if (root) {
    act(() => root!.unmount());
    root = null;
  }
  host?.remove();
  host = null;
}

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 404 })));
});

afterEach(() => {
  unmount();
  vi.unstubAllGlobals();
});

describe("hotfix 392: outline reply box opens empty", () => {
  it("returns an empty string on first open even when the section has saved notes", () => {
    expect(composerText(PAPER_ID, "body", SAVED_NOTE)).toBe("");
  });

  it("keeps text the student typed across a remount and never lets changed notes overwrite typing", () => {
    expect(composerText(PAPER_ID, "body", SAVED_NOTE)).toBe("");
    rememberComposer(PAPER_ID, "body", "My own typed reply.", SAVED_NOTE);
    expect(composerText(PAPER_ID, "body", SAVED_NOTE)).toBe("My own typed reply.");
    expect(composerText(PAPER_ID, "body", "Updated saved note from another device.")).toBe("My own typed reply.");
  });

  it("renders an empty textarea in OutlineChat on first open when a section has saved notes", () => {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => {
      root!.render(
        createElement(OutlineChat, {
          paperId: PAPER_ID,
          persist: false,
          sections: [
            { key: "body", title: "Body", needs: "Develop your main point", ideas: [SAVED_NOTE] },
          ],
          done: [],
          transcript: [],
          aside: null,
          classify: async () => "content" as const,
          onAside: () => {},
          flags: {},
          saving: false,
          error: null,
          skipped: [],
          voiceNote: null,
          onSend: () => {},
          onReopen: () => {},
          onFinish: () => {},
          onGoBack: () => {},
        }),
      );
    });
    const box = host.querySelector("textarea") as HTMLTextAreaElement | null;
    expect(box).not.toBeNull();
    expect(box!.value).toBe("");
  });
});
