// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { FlowChecksStage } from "@/components/stages/flow-checks/flow-checks-stage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PAPER_ID = "e5555555-1111-4111-8111-111111111111";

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

function assertNoGateButtons(container: Element) {
  for (const btn of Array.from(container.querySelectorAll("button"))) {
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

describe("v3 phase 1 (e): later panels let student talk to Pau without saving as a sentence", () => {
  it("on a flag step, answers conversational replies locally without saving, while a real revised sentence calls advance('fix')", async () => {
    const advanceBodies: Record<string, unknown>[] = [];
    const autosaveCalls: string[] = [];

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
                id: "f1",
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
          const parsed = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
          advanceBodies.push(parsed);
          return new Response(
            JSON.stringify({
              ok: true,
              phase: "flow_clean",
              message: "Your flow looks clean.",
            }),
            { status: 200 },
          );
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
      root!.render(createElement(FlowChecksStage, { paperId: PAPER_ID, laterStep: "flow_checks" }));
    });
    await flush();

    const panel = host.querySelector("[data-flow-flag]");
    expect(panel).not.toBeNull();
    assertNoGateButtons(panel!);

    const box = panel!.querySelector("textarea") as HTMLTextAreaElement | null;
    expect(box).not.toBeNull();
    expect(box!.value).toBe("");

    const sendBtn = panel!.querySelector("[data-flow-fix]") as HTMLButtonElement | null;
    expect(sendBtn).not.toBeNull();

    // "Yes, I'm ready." is conversational -> answered locally, no advance, no save, flag stays
    await act(async () => {
      setTextareaValue(box!, "Yes, I'm ready.");
    });
    await act(async () => {
      sendBtn!.click();
    });
    await flush();

    expect(advanceBodies).toEqual([]);
    expect(autosaveCalls).toEqual([]);
    expect(host.querySelector("[data-flow-flag]")).not.toBeNull();
    expect(host.querySelector("[data-flow-pau-reply]")?.textContent?.trim().length).toBeGreaterThan(0);

    // "ok thanks" is conversational -> answered locally, never saved
    await act(async () => {
      setTextareaValue(box!, "ok thanks");
    });
    await act(async () => {
      sendBtn!.click();
    });
    await flush();

    expect(advanceBodies).toEqual([]);
    expect(autosaveCalls).toEqual([]);
    expect(host.querySelector("[data-flow-flag]")).not.toBeNull();

    // A real revised sentence still goes through advance("fix") and is accepted
    const revised = "Remote work raised output because teams spent less time commuting.";
    await act(async () => {
      setTextareaValue(box!, revised);
    });
    await act(async () => {
      sendBtn!.click();
    });
    await flush();

    expect(advanceBodies).toEqual([{ action: "fix", flagId: "f1", text: revised }]);
  });

  it("export_step renders an empty reply box and answers locally without saving or advancing", async () => {
    const advanceBodies: Record<string, unknown>[] = [];
    const autosaveCalls: string[] = [];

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
              phase: "export_step",
              message: "Your paper is ready to export.",
              exportChoices: [
                { id: "docx", label: "Download Word (.docx)", preferred: true, href: `/api/papers/${PAPER_ID}/export?format=docx&flowFormatted=1` },
                { id: "pdf", label: "Download PDF", preferred: false, href: `/api/papers/${PAPER_ID}/export?format=pdf&flowFormatted=1` },
                { id: "copy", label: "Copy text", preferred: false, href: null },
              ],
              exportCopyHref: `/api/papers/${PAPER_ID}/export?format=plain&flowFormatted=1`,
            }),
            { status: 200 },
          );
        }
        if (url.includes("/flow-checks/advance")) {
          advanceBodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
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
      root!.render(createElement(FlowChecksStage, { paperId: PAPER_ID, laterStep: "export" }));
    });
    await flush();

    const panel = host.querySelector("[data-flow-export-step]");
    expect(panel).not.toBeNull();
    assertNoGateButtons(panel!);

    const box = panel!.querySelector("textarea") as HTMLTextAreaElement | null;
    expect(box).not.toBeNull();
    expect(box!.value).toBe("");

    await act(async () => {
      setTextareaValue(box!, "How do I download this?");
    });
    const sendBtn = panel!.querySelector("[data-flow-panel-send]") as HTMLButtonElement | null;
    expect(sendBtn).not.toBeNull();
    await act(async () => {
      sendBtn!.click();
    });
    await flush();

    expect(advanceBodies).toEqual([]);
    expect(autosaveCalls).toEqual([]);
    expect(panel!.querySelector("[data-flow-pau-reply]")?.textContent?.trim().length).toBeGreaterThan(0);
  });
});
