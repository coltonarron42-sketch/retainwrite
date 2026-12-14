// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { FlowChecksStage } from "@/components/stages/flow-checks/flow-checks-stage";
import { FLOW_CLEAN_DECLARATION, FLOW_FORMATTING_QUESTION } from "@/lib/flow-checks/progress";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PAPER_ID = "0368aa9c-718c-4299-a496-93781b388645";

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

async function flush() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });
}

function setTextareaValue(el: HTMLTextAreaElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
  setter.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

function assertNoGateButtons(panel: Element) {
  const buttons = Array.from(panel.querySelectorAll("button"));
  for (const btn of buttons) {
    const label = (btn.textContent ?? "").trim();
    expect(label).not.toMatch(/\b(save|confirm|lock)\b/i);
  }
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  unmount();
  vi.unstubAllGlobals();
});

describe("hotfix 395: FlowChecksStage never auto-advances or formats on mount", () => {
  it("waits at flow_clean on mount, sends questions to Pau, and calls final_pass_done only on typed yes", async () => {
    const advanceBodies: Record<string, unknown>[] = [];
    const formattingCalls: string[] = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("/flow-checks/open")) {
          return new Response(
            JSON.stringify({
              ok: true,
              phase: "flow_clean",
              message: FLOW_CLEAN_DECLARATION,
            }),
            { status: 200 },
          );
        }
        if (url.includes("/flow-checks/advance")) {
          const parsed = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
          advanceBodies.push(parsed);
          return new Response(
            JSON.stringify({
              ok: true,
              phase: "formatting_prompt",
              message: FLOW_FORMATTING_QUESTION,
              flowCleanNote: FLOW_CLEAN_DECLARATION,
              formattingStyle: "APA 7",
            }),
            { status: 200 },
          );
        }
        if (url.includes("/flow-checks/formatting")) {
          formattingCalls.push(url);
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        if (url.includes("/coaching-examples")) {
          return new Response(JSON.stringify({ examples: [] }), { status: 200 });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }),
    );

    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);

    await act(async () => {
      root!.render(createElement(FlowChecksStage, { paperId: PAPER_ID }));
    });
    await flush();

    expect(advanceBodies).toEqual([]);
    expect(formattingCalls).toEqual([]);

    const panel = host.querySelector("[data-flow-checks-panel]");
    expect(panel).not.toBeNull();
    assertNoGateButtons(panel!);

    const box = panel!.querySelector("textarea") as HTMLTextAreaElement | null;
    expect(box).not.toBeNull();
    expect(box!.value).toBe("");

    await act(async () => {
      setTextareaValue(box!, "what does this change?");
    });
    const sendBtn = panel!.querySelector("[data-flow-prompt-send]") as HTMLButtonElement | null;
    expect(sendBtn).not.toBeNull();
    await act(async () => {
      sendBtn!.click();
    });
    await flush();

    expect(advanceBodies).toEqual([]);
    const pauReply = panel!.querySelector("[data-flow-pau-reply]");
    expect(pauReply).not.toBeNull();
    // North Star: the question goes to Pau; with no model reply the honest error shows, not a canned explanation.
    expect(pauReply!.textContent).toContain("Sorry, I couldn't answer that just now. Please send it again in a moment.");
    expect(pauReply!.textContent).not.toMatch(/title page/i);

    await act(async () => {
      setTextareaValue(box!, "Yes, I'm ready.");
    });
    await act(async () => {
      sendBtn!.click();
    });
    await flush();

    expect(advanceBodies).toEqual([{ action: "final_pass_done" }]);
    expect(formattingCalls).toEqual([]);
    expect(host.querySelector("[data-flow-formatting-question]")?.textContent).toContain(
      FLOW_FORMATTING_QUESTION,
    );
  });

  it("waits at formatting_prompt on mount, sends questions to Pau, and calls formatting_confirm only on typed yes", async () => {
    const advanceBodies: Record<string, unknown>[] = [];
    const formattingCalls: string[] = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("/flow-checks/open")) {
          return new Response(
            JSON.stringify({
              ok: true,
              phase: "formatting_prompt",
              message: FLOW_FORMATTING_QUESTION,
              flowCleanNote: FLOW_CLEAN_DECLARATION,
              formattingStyle: "APA 7",
            }),
            { status: 200 },
          );
        }
        if (url.includes("/flow-checks/advance")) {
          const parsed = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
          advanceBodies.push(parsed);
          return new Response(
            JSON.stringify({
              ok: true,
              phase: "export_step",
              message: "Your paper is ready to export.",
              exportChoices: [
                {
                  id: "docx",
                  label: "Download Word (.docx)",
                  preferred: true,
                  href: `/api/papers/${PAPER_ID}/export?format=docx&flowFormatted=1`,
                },
              ],
              exportCopyHref: `/api/papers/${PAPER_ID}/export?format=plain&flowFormatted=1`,
            }),
            { status: 200 },
          );
        }
        if (url.includes("/flow-checks/formatting")) {
          formattingCalls.push(url);
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        if (url.includes("/coaching-examples")) {
          return new Response(JSON.stringify({ examples: [] }), { status: 200 });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }),
    );

    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);

    await act(async () => {
      root!.render(createElement(FlowChecksStage, { paperId: PAPER_ID }));
    });
    await flush();

    expect(advanceBodies).toEqual([]);
    expect(formattingCalls).toEqual([]);

    const panel = host.querySelector("[data-flow-checks-panel]");
    expect(panel).not.toBeNull();
    assertNoGateButtons(panel!);
    expect(host.querySelector("[data-flow-formatting-question]")?.textContent).toContain(
      FLOW_FORMATTING_QUESTION,
    );

    const box = panel!.querySelector("textarea") as HTMLTextAreaElement | null;
    expect(box).not.toBeNull();
    expect(box!.value).toBe("");

    await act(async () => {
      setTextareaValue(box!, "what does this change?");
    });
    const sendBtn = panel!.querySelector("[data-flow-prompt-send]") as HTMLButtonElement | null;
    expect(sendBtn).not.toBeNull();
    await act(async () => {
      sendBtn!.click();
    });
    await flush();

    expect(advanceBodies).toEqual([]);
    const pauReply = panel!.querySelector("[data-flow-pau-reply]");
    expect(pauReply).not.toBeNull();
    // North Star: the question goes to Pau; with no model reply the honest error shows, not a canned explanation.
    expect(pauReply!.textContent).toContain("Sorry, I couldn't answer that just now. Please send it again in a moment.");
    expect(pauReply!.textContent).not.toMatch(/title page/i);

    await act(async () => {
      setTextareaValue(box!, "not yet");
    });
    await act(async () => {
      sendBtn!.click();
    });
    await flush();
    expect(advanceBodies).toEqual([]);
    expect(panel!.querySelector("[data-flow-pau-reply]")?.textContent).toContain("Sorry, I couldn't answer that just now. Please send it again in a moment.");
    expect(panel!.querySelector("[data-flow-pau-reply]")?.textContent).not.toMatch(/no rush/i);

    await act(async () => {
      setTextareaValue(box!, "Yes, I'm ready.");
    });
    await act(async () => {
      sendBtn!.click();
    });
    await flush();

    expect(advanceBodies).toEqual([{ action: "formatting_confirm" }]);
    expect(host.querySelector("[data-flow-export-step]")).not.toBeNull();
  });
});
