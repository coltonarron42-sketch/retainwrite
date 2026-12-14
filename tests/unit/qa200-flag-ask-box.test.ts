// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { FlowChecksStage } from "@/components/stages/flow-checks/flow-checks-stage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollIntoView = function () {};

const PAPER_ID = "0368aa9c-1111-4111-8111-111111111111";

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

async function flush(ms = 30) {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}

function setTextareaValue(el: HTMLTextAreaElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
  setter.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

function stubFlagFetch(advanceBodies: Record<string, unknown>[], autosaveCalls: string[]) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/autosave")) {
        autosaveCalls.push(url);
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (url.includes("/flow-checks/open")) {
        return new Response(
          JSON.stringify({
            ok: true,
            phase: "flag",
            flag: {
              id: "f-flag-1",
              type: "transition",
              reason: "Connect this claim to why output rose.",
              suggestion: null,
              structureNote: null,
              leadIn: null,
              exampleSentence: null,
              exampleProtected: false,
              sectionKey: "body1",
              sectionTitle: "Body 1",
              context: { current: "Remote work raised output." },
            },
          }),
          { status: 200 },
        );
      }
      if (url.includes("/flow-checks/advance")) {
        advanceBodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
        return new Response(
          JSON.stringify({ ok: true, phase: "flow_clean", message: "Your flow looks clean." }),
          { status: 200 },
        );
      }
      if (url.includes("/coaching-examples")) {
        return new Response(JSON.stringify({ examples: [] }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }),
  );
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  unmount();
  vi.unstubAllGlobals();
});

describe("qa200 item 2 & 4(a): flag step Ask Pau box and Stay in chat href", () => {
  it("renders both sentence box and Ask Pau box with separate state, answers Ask locally, and accepts real revised sentences", async () => {
    const advanceBodies: Record<string, unknown>[] = [];
    const autosaveCalls: string[] = [];
    stubFlagFetch(advanceBodies, autosaveCalls);

    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(createElement(FlowChecksStage, { paperId: PAPER_ID, laterStep: "flow_checks" }));
    });
    await flush();

    const flagPanel = host.querySelector("[data-flow-flag]");
    expect(flagPanel).not.toBeNull();
    expect(flagPanel!.textContent).toContain("Your updated sentence");
    expect(flagPanel!.textContent).toContain("Ask Pau or reply here");

    const sentenceBox = flagPanel!.querySelector("[data-flow-edit]") as HTMLTextAreaElement | null;
    const sentenceSend = flagPanel!.querySelector("[data-flow-fix]") as HTMLButtonElement | null;
    const askBox = flagPanel!.querySelector("[data-flow-panel-reply]") as HTMLTextAreaElement | null;
    const askSend = flagPanel!.querySelector("[data-flow-panel-send]") as HTMLButtonElement | null;

    expect(sentenceBox).not.toBeNull();
    expect(sentenceSend).not.toBeNull();
    expect(askBox).not.toBeNull();
    expect(askSend).not.toBeNull();

    // Two textareas keep separate draft state
    await act(async () => {
      setTextareaValue(sentenceBox!, "Draft in progress");
      setTextareaValue(askBox!, "ok thanks");
    });
    expect(sentenceBox!.value).toBe("Draft in progress");
    expect(askBox!.value).toBe("ok thanks");

    // "ok thanks" in Ask box -> Pau answers it, no advance, no autosave
    await act(async () => {
      askSend!.click();
    });
    await flush();

    expect(advanceBodies).toEqual([]);
    expect(autosaveCalls).toEqual([]);
    expect(sentenceBox!.value).toBe("Draft in progress");
    expect(host.querySelector("[data-flow-pau-reply]")?.textContent?.trim().length).toBeGreaterThan(0);

    // Prose typed in Ask box -> sent to /coach/answer; with no model reply the honest error shows, never advances or saves
    const prose = "Remote work raised output because teams spent less time commuting.";
    await act(async () => {
      setTextareaValue(askBox!, prose);
    });
    await act(async () => {
      askSend!.click();
    });
    await flush();

    expect(advanceBodies).toEqual([]);
    expect(autosaveCalls).toEqual([]);
    expect(host.querySelector("[data-flow-pau-reply]")?.textContent).toContain("Sorry, I couldn't answer that just now. Please send it again in a moment.");

    // Real revised sentence in "Your updated sentence" still calls advance("fix")
    await act(async () => {
      setTextareaValue(sentenceBox!, prose);
    });
    await act(async () => {
      sentenceSend!.click();
    });
    await flush();

    expect(advanceBodies).toEqual([{ action: "fix", flagId: "f-flag-1", text: prose }]);
  });

  it("pins Stay in chat href on export_step to /app/papers/<id>/chat (no bare /chat)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("/flow-checks/open")) {
          return new Response(
            JSON.stringify({
              ok: true,
              phase: "export_step",
              message: "Your paper is ready to export.",
              exportChoices: [{ id: "copy", label: "Copy text", preferred: false, href: null }],
              exportCopyHref: `/api/papers/${PAPER_ID}/export?format=plain&flowFormatted=1`,
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ examples: [] }), { status: 200 });
      }),
    );

    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(createElement(FlowChecksStage, { paperId: PAPER_ID, laterStep: "export" }));
    });
    await flush();

    const links = Array.from(host.querySelectorAll("a"));
    const stayLink = links.filter((a) => (a.textContent ?? "").trim() === "Stay in chat")[0];
    expect(stayLink).toBeDefined();
    expect(stayLink!.getAttribute("href")).toBe(`/app/papers/${PAPER_ID}/chat`);
    expect(stayLink!.getAttribute("href")).not.toBe("/chat");
  });
});
