import { describe, expect, it } from "vitest";
import { createStreamGate } from "@/lib/coach/stream-gate";

// P466: a paper with a hidden ghost script used to get every reply whole, after the full model time. The gate
// lets her words stream sentence by sentence, but only text that has passed the copy check is ever sent.

function make(allows: (t: string) => boolean = () => true) {
  const sent: string[] = [];
  let resets = 0;
  const gate = createStreamGate({ send: (t) => void sent.push(t), sendReset: () => void (resets += 1), allows });
  return { gate, sent, resets: () => resets };
}

describe("stream gate", () => {
  it("sends nothing until a sentence is complete, then sends it", () => {
    const { gate, sent } = make();
    gate.push("That's a real");
    expect(sent).toEqual([]);
    gate.push(" point. ");
    expect(sent.join("")).toBe("That's a real point. ");
  });

  it("sends each new sentence as it completes and the rest when flushed", () => {
    const { gate, sent } = make();
    gate.push("One. Two. Thr");
    expect(sent.join("")).toBe("One. Two. ");
    gate.push("ee");
    gate.flush();
    expect(sent.join("")).toBe("One. Two. Three");
  });

  it("treats a paragraph break as a boundary", () => {
    const { gate, sent } = make();
    gate.push("A heading line\nNext");
    expect(sent.join("")).toBe("A heading line\n");
  });

  it("checks the whole text so far and never sends a sentence that fails", () => {
    const { gate, sent } = make((t) => !/secret/.test(t));
    gate.push("Fine start. The secret is here. ");
    expect(sent.join("")).toBe("Fine start. ");
    gate.push("More words. ");
    expect(sent.join("")).toBe("Fine start. ");
  });

  it("flush sends what was held once the final reply has been checked", () => {
    const { gate, sent } = make((t) => !/secret/.test(t));
    gate.push("Fine start. The secret is here. ");
    gate.flush();
    expect(sent.join("")).toBe("Fine start. The secret is here. ");
  });

  it("reset tells the chat to clear only when something was sent, and starts over", () => {
    const a = make();
    a.gate.push("No sentence yet");
    a.gate.reset();
    expect(a.resets()).toBe(0);
    const b = make();
    b.gate.push("Done. ");
    b.gate.reset();
    expect(b.resets()).toBe(1);
    b.gate.push("Again. ");
    expect(b.sent.join("")).toBe("Done. Again. ");
  });
});
