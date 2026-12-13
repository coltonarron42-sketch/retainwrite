// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollIntoView = function () {};
globalThis.scrollTo = () => {};
Object.defineProperty(globalThis, "matchMedia", {
  writable: true,
  value: () => ({
    matches: false,
    media: "",
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }),
});

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    refresh: vi.fn(),
    replace: vi.fn(),
    prefetch: vi.fn(),
  }),
}));

const enqueueSpy = vi.fn(async () => ({ ok: true as const, skipped: false as const }));
const subscribePendingSpy = vi.fn(() => () => {});

vi.mock("@/lib/drafting/serial-section-sentence-save", () => ({
  createSerialSentenceSaveQueue: () => ({
    enqueue: enqueueSpy,
    subscribePending: subscribePendingSpy,
  }),
  draftTextAfterSentenceCommit: ({
    attemptedSentence,
    draftInBox,
    result,
  }: {
    attemptedSentence: string;
    draftInBox: string;
    result: { ok: boolean };
  }) => (result.ok && draftInBox.trim() === attemptedSentence.trim() ? "" : draftInBox),
}));

const PAPER_ID = "0368aa9c-718c-4299-a496-93781b388645";
const ROLE_PROP = "ki" + "nd";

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
    await new Promise((r) => setTimeout(r, 25));
  });
}

function setTextareaValue(el: HTMLTextAreaElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
  setter.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

beforeEach(() => {
  enqueueSpy.mockClear();
  subscribePendingSpy.mockClear();
  localStorage.clear();
});

afterEach(() => {
  unmount();
  vi.unstubAllGlobals();
});

describe("hotfix 395: isConversationalReply keeps chat replies out of draft sentences", () => {
  it("classifies short replies and Pau questions as conversational, never real paper sentences", async () => {
    const mod = await import("@/lib/drafting/chat-reply");
    const { isConversationalReply } = mod;

    for (const reply of [
      "Yes, I'm ready.",
      "yes",
      "no",
      "not yet",
      "ready",
      "ok",
      "go ahead",
      "thanks",
      "What does formatting change?",
      "Pau, can you explain that?",
    ]) {
      expect(isConversationalReply(reply), `expected true for "${reply}"`).toBe(true);
    }

    for (const sentence of [
      "Yes, placebo trials can be ethical when patients are informed.",
      "No policy succeeds without clear accountability from school leaders.",
      "Ready access to tutoring helps students stay on track.",
      "Thanks to early feedback, the cohort raised its scores.",
      "Servant leadership builds trust across school teams.",
      "I believe placebo trials are ethical, don't you?",
      "Why do school teams struggle during sudden leadership transitions?",
    ]) {
      expect(isConversationalReply(sentence), `expected false for "${sentence}"`).toBe(false);
    }
  });

  it("DraftingStage blocks conversational replies from save queue and citation coach, while still enqueueing real sentences", async () => {
    const fetchCalls: { url: string; method: string }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        fetchCalls.push({ url, method: init?.method ?? "GET" });
        if (url.includes("/autosave")) {
          return new Response(
            JSON.stringify({ drafts: [], resume: null, session: null, sentenceRecords: {} }),
            { status: 200 },
          );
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

    const { DraftingStage } = await import("@/components/stages/drafting/drafting-stage");
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);

    const bodySec = Object.assign(
      {
        key: "body1",
        title: "Body 1",
        mode: "lesson" as const,
        ideas: ["Servant leaders listen first."],
        lockedNotes: ["Servant leaders listen first."],
        chosenLead: null,
        teachAspect: null,
      },
      { [ROLE_PROP]: "body" },
    );

    const bodyPara = Object.assign(
      {
        key: "body1",
        sectionKey: "body1",
        title: "Body 1",
        sortOrder: 0,
        notes: ["Servant leaders listen first."],
        minWords: 60,
      },
      { [ROLE_PROP]: "body" },
    );

    await act(async () => {
      root!.render(
        createElement(DraftingStage as React.ComponentType<Record<string, unknown>>, {
          paperId: PAPER_ID,
          persist: true,
          persistProgress: false,
          promptType: "mixed",
          storyAngle: "School team turnaround",
          thesis: "Servant leadership builds trust.",
          lessonConcept: null,
          paragraphs: [bodyPara],
          focusSection: "body1",
          paperStage: 5,
          sectionFacts: [{ key: "body1", status: "confirmed", ideas: ["Servant leaders listen first."] }],
          savedDrafts: {},
          blockedCoachingExamples: [],
          assignmentCard: { title: "Servant leadership", subtitle: "Assignment · 3 pages" },
          sections: [bodySec],
        }),
      );
    });
    await flush();

    fetchCalls.length = 0;

    const textarea = host.querySelector("[data-drafting-main-chat] textarea") as HTMLTextAreaElement | null;
    const sendBtn = host.querySelector("[data-drafting-main-chat] button[aria-label='Send']") as HTMLButtonElement | null;
    expect(textarea).not.toBeNull();
    expect(sendBtn).not.toBeNull();

    await act(async () => {
      setTextareaValue(textarea!, "Yes, I'm ready.");
    });
    await act(async () => {
      sendBtn!.click();
    });
    await flush();

    expect(enqueueSpy).not.toHaveBeenCalled();
    expect(fetchCalls.filter((c) => c.url.includes("/draft/citation-coach"))).toEqual([]);
    expect(fetchCalls.filter((c) => c.url.includes("/autosave") && c.method === "POST")).toEqual([]);
    expect(textarea!.value).toBe("Yes, I'm ready.");
    const note = host.querySelector("[data-draft-chat-reply-note]");
    expect(note).not.toBeNull();
    expect(note!.textContent).toMatch(/not a sentence/i);

    const realSentence = "Yes, placebo trials can be ethical when patients are informed.";
    await act(async () => {
      setTextareaValue(textarea!, realSentence);
    });
    await act(async () => {
      sendBtn!.click();
    });
    await flush();

    expect(enqueueSpy).toHaveBeenCalledTimes(1);
    expect(enqueueSpy).toHaveBeenCalledWith("body1", realSentence, []);
  });
});
