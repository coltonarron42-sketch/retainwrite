// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { FlowChecksStage } from "@/components/stages/flow-checks/flow-checks-stage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PAPER_ID = "b2222222-1111-4111-8111-111111111111";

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

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  unmount();
  vi.unstubAllGlobals();
});

describe("v3 phase 1 (b): Export panel renders immediately while flow-checks/open is pending", () => {
  it("shows Word, PDF, and Copy choices right away when laterStep is export and open never resolves, then reconciles when open arrives", async () => {
    let resolveOpen!: (res: Response) => void;
    const openPending = new Promise<Response>((resolve) => {
      resolveOpen = resolve;
    });

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("/flow-checks/open")) {
          return openPending;
        }
        if (url.includes("/coaching-examples")) {
          return Promise.resolve(new Response(JSON.stringify({ examples: [] }), { status: 200 }));
        }
        return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }));
      }),
    );

    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);

    await act(async () => {
      root!.render(createElement(FlowChecksStage, { paperId: PAPER_ID, laterStep: "export" }));
    });
    await flush();

    // Immediately renders Export choices and never shows "Loading export options…"
    expect(host.textContent).not.toContain("Loading export options");
    expect(host.querySelector("[data-flow-export-step]")).not.toBeNull();
    expect(host.querySelector('[data-flow-export="docx"]')?.textContent).toContain("Word");
    expect(host.querySelector('[data-flow-export="pdf"]')?.textContent).toContain("PDF");
    expect(host.querySelector("[data-flow-export-copy]")?.textContent).toContain("Copy text");

    // When open eventually resolves, view reconciles with server data (preferred marker + summary)
    await act(async () => {
      resolveOpen(
        new Response(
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
              {
                id: "pdf",
                label: "Download PDF",
                preferred: false,
                href: `/api/papers/${PAPER_ID}/export?format=pdf&flowFormatted=1`,
              },
              { id: "copy", label: "Copy text", preferred: false, href: null },
            ],
            exportCopyHref: `/api/papers/${PAPER_ID}/export?format=plain&flowFormatted=1`,
            formatting: {
              formatSummary: ["Applied APA 7 double spacing and title page."],
              missingDetails: [],
            },
          }),
          { status: 200 },
        ),
      );
    });
    await flush();

    expect(host.querySelector('[data-flow-export="docx"]')?.textContent).toContain(
      "(assignment asks for this)",
    );
    expect(host.textContent).toContain("Applied APA 7 double spacing and title page.");
  });

  it("keeps existing loading behavior unchanged when laterStep is flow_checks", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("/flow-checks/open")) {
          return new Promise<Response>(() => {});
        }
        return Promise.resolve(new Response(JSON.stringify({ examples: [] }), { status: 200 }));
      }),
    );

    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);

    await act(async () => {
      root!.render(createElement(FlowChecksStage, { paperId: PAPER_ID, laterStep: "flow_checks" }));
    });
    await flush();

    expect(host.querySelector("[data-flow-reading]")?.textContent).toContain("Pau is reading your paper");
    expect(host.querySelector("[data-flow-export-step]")).toBeNull();
  });
});
