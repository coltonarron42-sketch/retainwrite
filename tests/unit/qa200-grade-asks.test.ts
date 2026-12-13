// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { FlowChecksStage } from "@/components/stages/flow-checks/flow-checks-stage";
import { isGradeRequest } from "@/lib/drafting/grade-request";
import { FLOW_CLEAN_DECLARATION, FLOW_FORMATTING_QUESTION } from "@/lib/flow-checks/progress";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollIntoView = function () {};

const PAPER_ID = "70160000-1111-4111-8111-111111111111";

const POSITIVE_PHRASINGS = [
  "grade",
  "Grade me",
  "can I see my grade",
  "Can I see my grade?",
  "could I get my grade",
  "what's my grade",
  "what grade would I get",
  "what would I get",
  "how did I do",
  "how would this score",
  "I want my grade",
  "let's see my grade",
  "show me the grade",
  "show me my grade",
  "can you grade this",
  "grade it",
  "give me a grade",
  "give me a score",
  "grade my paper",
  "score my paper",
  "what's my score",
  "can I see my score",
  "Pau's grade",
  "see Pau's grade please",
];

const NEGATIVE_PHRASINGS = [
  "I don't want a grade",
  "not now, no grade",
  "the grade level of students rose after the policy",
  "Students improve their grade by studying nightly.",
  "Students who study nightly improve their grade point average.",
  "The team's score rose after the change.",
  "ok thanks",
  "Yes, I'm ready.",
];

type TestPhase =
  | "flag"
  | "flow_clean"
  | "formatting_prompt"
  | "formatting_style_pick"
  | "formatting_opt_in"
  | "export_step"
  | "review";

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

function openPayloadFor(phase: TestPhase): Record<string, unknown> {
  if (phase === "flag") {
    return {
      ok: true,
      phase: "flag",
      flag: {
        id: "f-7016",
        type: "transition",
        reason: "Explain how this evidence links to your claim.",
        suggestion: null,
        structureNote: null,
        leadIn: null,
        exampleSentence: null,
        exampleProtected: false,
        sectionKey: "body",
        sectionTitle: "Body",
        context: { current: "Remote work raised output." },
      },
    };
  }
  if (phase === "flow_clean") {
    return { ok: true, phase: "flow_clean", message: FLOW_CLEAN_DECLARATION };
  }
  if (phase === "formatting_prompt") {
    return {
      ok: true,
      phase: "formatting_prompt",
      message: FLOW_FORMATTING_QUESTION,
      flowCleanNote: FLOW_CLEAN_DECLARATION,
      formattingStyle: "APA 7",
    };
  }
  if (phase === "formatting_style_pick") {
    return { ok: true, phase: "formatting_style_pick", message: "Choose a citation style." };
  }
  if (phase === "formatting_opt_in") {
    return {
      ok: true,
      phase: "formatting_opt_in",
      message: "Optional formatting check.",
      pendingFormattingItems: ["titlePage"],
    };
  }
  if (phase === "review") {
    return {
      ok: true,
      phase: "review",
      readOnly: true,
      review: [{ id: "f-1", type: "transition", reason: "Clarity", status: "skipped", sentence: "A sentence." }],
    };
  }
  return {
    ok: true,
    phase: "export_step",
    message: "Your paper is ready to export.",
    exportChoices: [
      { id: "docx", label: "Download Word (.docx)", preferred: true, href: `/api/papers/${PAPER_ID}/export?format=docx&flowFormatted=1` },
      { id: "pdf", label: "Download PDF", preferred: false, href: `/api/papers/${PAPER_ID}/export?format=pdf&flowFormatted=1` },
      { id: "copy", label: "Copy text", preferred: false, href: null },
    ],
    exportCopyHref: `/api/papers/${PAPER_ID}/export?format=plain&flowFormatted=1`,
  };
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  unmount();
  vi.unstubAllGlobals();
});

describe("qa200 item 1: widened isGradeRequest and grade entry across every panel phase", () => {
  it("classifies 24 positive grade phrasings as true and all negations / paper prose as false", () => {
    for (const text of POSITIVE_PHRASINGS) {
      expect(isGradeRequest(text), `expected true for "${text}"`).toBe(true);
    }
    for (const text of NEGATIVE_PHRASINGS) {
      expect(isGradeRequest(text), `expected false for "${text}"`).toBe(false);
    }
  });

  const ALL_PHASES: TestPhase[] = [
    "flag",
    "flow_clean",
    "formatting_prompt",
    "formatting_style_pick",
    "formatting_opt_in",
    "export_step",
    "review",
  ];

  for (const phase of ALL_PHASES) {
    it(`mounts PauGradeInChat with zero advance fetches on "${phase}" when typing "Can I see my grade?"`, async () => {
      const advanceBodies: Record<string, unknown>[] = [];
      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
          const url = typeof input === "string" ? input : input.toString();
          if (url.includes("/flow-checks/open")) {
            return new Response(JSON.stringify(openPayloadFor(phase)), { status: 200 });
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

      host = document.createElement("div");
      document.body.appendChild(host);
      root = createRoot(host);

      await act(async () => {
        root!.render(
          createElement(FlowChecksStage, {
            paperId: PAPER_ID,
            laterStep: phase === "export_step" ? "export" : "flow_checks",
          }),
        );
      });
      await flush();

      expect(host.querySelector("[data-pau-grade-in-chat], [data-pau-grade-request]")).toBeNull();

      const askBox = (
        phase === "flow_clean" || phase === "formatting_prompt"
          ? host.querySelector("[data-flow-prompt-reply]")
          : host.querySelector("[data-flow-panel-reply]")
      ) as HTMLTextAreaElement | null;
      const sendBtn = (
        phase === "flow_clean" || phase === "formatting_prompt"
          ? host.querySelector("[data-flow-prompt-send]")
          : host.querySelector("[data-flow-panel-send]")
      ) as HTMLButtonElement | null;

      expect(askBox, `Ask box exists on ${phase}`).not.toBeNull();
      expect(sendBtn, `Send button exists on ${phase}`).not.toBeNull();

      await act(async () => {
        setTextareaValue(askBox!, "Can I see my grade?");
      });
      await act(async () => {
        sendBtn!.click();
      });
      await flush();

      expect(advanceBodies).toEqual([]);
      expect(host.querySelector("[data-pau-grade-in-chat], [data-pau-grade-request]")).not.toBeNull();
    });
  }
});
