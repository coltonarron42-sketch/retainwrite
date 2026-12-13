// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { FlowChecksStage } from "@/components/stages/flow-checks/flow-checks-stage";
import { FLOW_CLEAN_DECLARATION, FLOW_FORMATTING_QUESTION } from "@/lib/flow-checks/progress";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollIntoView = function () {};

const PAPER_ID = "a1111111-1111-4111-8111-111111111111";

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

function stubOpenPhase(phase: "flow_clean" | "formatting_prompt" | "export_step", advanceBodies: Record<string, unknown>[]) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/flow-checks/open")) {
        if (phase === "flow_clean") {
          return new Response(
            JSON.stringify({ ok: true, phase: "flow_clean", message: FLOW_CLEAN_DECLARATION }),
            { status: 200 },
          );
        }
        if (phase === "formatting_prompt") {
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
      if (url.includes("/pau-grade")) {
        return new Response(JSON.stringify({ ok: true, phase: "empty" }), { status: 200 });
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

describe("v3 phase 1 (a): asking for Pau's grade mounts PauGradeInChat from later panels", () => {
  for (const phase of ["flow_clean", "formatting_prompt", "export_step"] as const) {
    it(`mounts PauGradeInChat on "${phase}" when student asks, with no button and no advance`, async () => {
      const advanceBodies: Record<string, unknown>[] = [];
      stubOpenPhase(phase, advanceBodies);

      host = document.createElement("div");
      document.body.appendChild(host);
      root = createRoot(host);

      await act(async () => {
        root!.render(
          createElement(FlowChecksStage, {
            paperId: PAPER_ID,
            laterStep: phase === "export_step" ? "export" : "formatting",
          }),
        );
      });
      await flush();

      // No grade block at first, and no grade button added to the panel
      expect(host.querySelector("[data-pau-grade-in-chat], [data-pau-grade-request]")).toBeNull();
      const buttonsBefore = Array.from(host.querySelectorAll("button")).map((b) =>
        (b.textContent ?? "").trim(),
      );
      expect(buttonsBefore.some((label) => /grade/i.test(label))).toBe(false);

      const box = host.querySelector("textarea") as HTMLTextAreaElement | null;
      expect(box).not.toBeNull();
      const sendBtn = (host.querySelector("[data-flow-prompt-send]") ??
        host.querySelector("[data-flow-panel-send]")) as HTMLButtonElement | null;
      expect(sendBtn).not.toBeNull();

      // Unrelated reply does not open Grade
      await act(async () => {
        setTextareaValue(box!, "Wait a second");
      });
      await act(async () => {
        sendBtn!.click();
      });
      await flush();
      expect(host.querySelector("[data-pau-grade-in-chat], [data-pau-grade-request]")).toBeNull();
      expect(advanceBodies).toEqual([]);

      // Asking for a grade mounts PauGradeInChat without advancing or changing the step
      const askText = phase === "export_step" ? "grade my paper" : "Can you grade my paper?";
      await act(async () => {
        setTextareaValue(box!, askText);
      });
      await act(async () => {
        sendBtn!.click();
      });
      await flush();

      expect(advanceBodies).toEqual([]);
      expect(host.querySelector("[data-pau-grade-in-chat], [data-pau-grade-request]")).not.toBeNull();
      // Active step stays visible above it
      if (phase === "export_step") {
        expect(host.querySelector("[data-flow-export-step]")).not.toBeNull();
      } else {
        expect(host.querySelector("[data-flow-formatting-prompt]")).not.toBeNull();
      }
    });
  }
});
