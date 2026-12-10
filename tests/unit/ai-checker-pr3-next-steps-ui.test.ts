// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { AiCheckerGradeResult } from "@/components/ai-checker/ai-checker-grade-result";
import {
  AI_CHECKER_NEXT_THREE_STEP_2,
  AI_CHECKER_NEXT_THREE_STEP_3,
} from "@/lib/ai-checker/copy";
import type { PauGradeSnapshot } from "@/lib/pau-grade/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const snapshot: PauGradeSnapshot = {
  v: 1,
  at: 0,
  totalPercent: 60,
  reasoning: "",
  basis: "rubric",
  sections: [
    { sectionKey: "intro", title: "Introduction", scorePercent: 80, note: "", meetsBar: true },
    { sectionKey: "methods", title: "Methods", scorePercent: 40, note: "", meetsBar: false },
  ],
  criteria: [],
};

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
  vi.restoreAllMocks();
});

describe("AI checker next three steps UI (#361)", () => {
  it("renders Design copy with the lowest-scoring section name in step 1", async () => {
    await act(async () => {
      root.render(
        createElement(AiCheckerGradeResult, {
          draftText: "draft",
          rubricText: "",
          snapshot,
          pdfBase64: "",
          docxBase64: "",
          emailReportEnabled: false,
          onDownloadPdf: () => {},
          onDownloadDocx: () => {},
        }),
      );
      await Promise.resolve();
    });
    const lines = Array.from(document.querySelectorAll("[data-ai-checker-next-step]")).map(
      (node) => node.textContent?.trim(),
    );
    expect(lines).toEqual([
      "Open Methods and answer its question in your own words.",
      AI_CHECKER_NEXT_THREE_STEP_2,
      AI_CHECKER_NEXT_THREE_STEP_3,
    ]);
  });
});