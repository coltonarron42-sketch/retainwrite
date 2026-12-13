// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { StanceChat, type StanceHandlers } from "@/components/stages/loop/stance-chat";
import { applyPaste, replyBoxAfterPaste, type PasteOffer } from "@/lib/coaching/chat-log";

const noteReadBack = (text: string) =>
  `Your note: ${text} Are you comfortable moving forward with this?`;

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const note = "The WPA put millions of people to work on public projects.";
const other = "The Dust Bowl migration changed who the federal government reached.";
const handlers = new Proxy({}, { get: () => () => undefined }) as unknown as StanceHandlers;

function sec(key: string, title: string, status: string, ideas: string[]) {
  return {
    key,
    title,
    needs: "One part of the argument",
    mode: "lesson" as const,
    status,
    concept: null,
    teachAspect: null,
    chosenLead: null,
    logic: null,
    ideas,
  };
}

type Section = ReturnType<typeof sec>;
type Line = { k: string; who: "you" | "pau" | "pick"; text: string };

function Harness({
  active,
  sections,
  transcript,
}: {
  active: number;
  sections: Section[];
  transcript: Line[];
}) {
  const [idea, setIdea] = useState("");
  return createElement(StanceChat, {
    paperId: "00000000-0000-4000-8000-000000000000",
    intro: { heading: "How did the New Deal expand federal power?", body: "One section at a time." },
    promptType: "lesson",
    sections,
    active,
    kind: "confirm",
    card: null,
    followUpCard: null,
    mirrorAsk: "",
    triggers: null,
    activeTrigger: null,
    safetyNote: "",
    batch: null,
    transcript,
    aside: null,
    classify: async () => "content" as const,
    onAside: () => undefined,
    onPasteOffer: (offer: PasteOffer) => {
      const next = replyBoxAfterPaste(offer, sections[active]?.key);
      if (next) setIdea(() => applyPaste("", next));
    },
    idea,
    onIdea: setIdea,
    onPaste: () => undefined,
    onDrop: () => undefined,
    thinNote: null,
    noteStatus: "idle",
    skipped: [],
    voiceNote: null,
    handlers,
  } as Parameters<typeof StanceChat>[0]);
}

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
});

function box(): HTMLTextAreaElement {
  const field = host.querySelector<HTMLTextAreaElement>('textarea[aria-labelledby="stance-question"]');
  if (!field) throw new Error("Reply to Pau box missing");
  return field;
}

describe("Paste on the live confirm fills that section's reply box", () => {
  it("puts section 1's note in the box before lock, and not Pau's read-back", () => {
    const intro = sec("intro", "Introduction", "open", [note]);
    const body = sec("body", "Putting People to Work", "open", [other]);
    act(() => {
      root.render(
        createElement(Harness, {
          active: 0,
          sections: [intro, body],
          transcript: [
            { k: "intro", who: "you", text: note },
            { k: "intro", who: "pau", text: noteReadBack(note) },
          ],
        }),
      );
    });
    const button = host.querySelector<HTMLButtonElement>('[data-paste-section="intro"]');
    expect(button?.textContent).toContain("Paste into this section");
    expect(button?.closest("[data-chat-log]")).toBeNull();
    expect(box().value).toBe("");
    expect(box().disabled).toBe(false);
    act(() => button?.click());
    expect(box().value).toBe(note);
    expect(box().value).not.toContain("Your note:");
    expect(box().value).not.toContain(other);
  });

  it("puts section 2's note in the box and leaves section 1's Paste off the log", () => {
    const intro = sec("intro", "Introduction", "confirmed", [note]);
    const body = sec("body", "Putting People to Work", "open", [other]);
    act(() => {
      root.render(
        createElement(Harness, {
          active: 1,
          sections: [intro, body],
          transcript: [
            { k: "intro", who: "you", text: note },
            { k: "intro", who: "pau", text: noteReadBack(note) },
            { k: "intro", who: "pick", text: "Yes, lock it in" },
            { k: "body", who: "you", text: other },
            { k: "body", who: "pau", text: noteReadBack(other) },
          ],
        }),
      );
    });
    expect(host.querySelector('[data-paste-section="intro"]')).toBeNull();
    expect(host.querySelector("[data-chat-log] [data-paste-insert]")).toBeNull();
    const button = host.querySelector<HTMLButtonElement>('[data-paste-section="body"]');
    expect(button?.textContent).toContain("Paste into this section");
    act(() => button?.click());
    expect(box().value).toBe(other);
    expect(box().value).not.toContain(note);
    expect(box().value).not.toContain("Your note:");
  });
});
