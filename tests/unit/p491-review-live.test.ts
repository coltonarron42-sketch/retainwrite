// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { FlowChecksStage } from "@/components/stages/flow-checks/flow-checks-stage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollIntoView = function () {};
const PAPER_ID = "0368aa9c-2222-4222-8222-222222222222";
let root: Root | null = null;
let host: HTMLDivElement | null = null;

afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove();
  root = null;
  host = null;
  vi.unstubAllGlobals();
});

async function flush(ms = 40) {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}

describe("#491: Review-flags Ask box replies show live", () => {
  it("shows each reply in the review panel as it arrives, in send order", async () => {
    let n = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("/flow-checks/open"))
          return new Response(JSON.stringify({ ok: true, phase: "review", review: [] }), { status: 200 });
        if (url.includes("/coach/answer")) {
          n += 1;
          return new Response(JSON.stringify({ paras: [`Reply number ${n}.`] }), { status: 200 });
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
    expect(host.querySelector("[data-flow-review]")).not.toBeNull();
    for (const text of ["why?", "ok", "rewrite this"]) {
      const box = host.querySelector("[data-flow-panel-reply]") as HTMLTextAreaElement;
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(box, text);
      await act(async () => box.dispatchEvent(new Event("input", { bubbles: true })));
      await act(async () => (host!.querySelector("[data-flow-panel-send]") as HTMLButtonElement).click());
      await flush();
    }
    const shown = [...host.querySelectorAll("[data-flow-pau-reply]")].map((e) => e.textContent);
    expect(shown).toEqual(["Reply number 1.", "Reply number 2.", "Reply number 3."]);
  });
});
