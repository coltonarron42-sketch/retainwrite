import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { withYear } from "@/lib/copy/due-date";
import { __resetSpeech, armSpeech, takeNew } from "@/lib/voice/speech";

const read = (p: string) => readFileSync(p, "utf8");

describe("2: due date year helper", () => {
  it("due dates get the year of the next upcoming occurrence", () => {
    const now = new Date(2026, 10, 22);
    expect(withYear("Dec 3", now)).toBe("Dec 3, 2026");
    expect(withYear("Nov 22", now)).toBe("Nov 22, 2026");
    expect(withYear("Jan 5", now)).toBe("Jan 5, 2027");
    expect(withYear("December 3rd", now)).toBe("December 3, 2026");
    expect(withYear("12/3", now)).toBe("Dec 3, 2026");
    expect(withYear("Dec 3, 2027", now)).toBe("Dec 3, 2027");
  });
});

describe("3: the hesitation offer folds into the current reply", () => {
  it("renders inline inside the question's bubble, never as its own bubble", () => {
    const src = read("components/stages/stage1/assignment-intake.tsx");
    const turn = src.slice(src.indexOf("{/* Pau's current turn. */}"));
    const group = turn.slice(0, turn.indexOf("</PauPauGroup>"));
    expect(group).not.toContain("{askKids(q)}");
    const kids = src.slice(src.indexOf("const askKids = "), src.indexOf("const introAbove = Boolean("));
    expect(kids).not.toContain("SparkExchange");
    expect(src).not.toContain("<SparkExchange");
    expect(src).not.toMatch(/\{isCurrent \? null : sparkFor\(item\.id\)\}\n\s*<EchoBubble/);
    const hes = read("components/stages/stage1/hesitation.tsx");
    expect(hes).toContain("if (inline) {");
    expect(hes).toContain('className="space-y-2 border-t border-ds-border pt-3 text-ds-text"');
  });
});

describe("5: a reload never re-reads old bubbles", () => {
  const g = globalThis as Record<string, unknown>;
  afterEach(() => {
    delete g.window;
    vi.unstubAllGlobals();
    __resetSpeech();
  });
  it("before any tap on this page load, everything on screen is history", () => {
    __resetSpeech();
    g.window = {};
    vi.stubGlobal("navigator", { userActivation: { hasBeenActive: false } });
    // Reload: upload screen, then the restored confirm screen swaps in (same scope).
    expect(takeNew("p1", [{ key: "ask", text: "What's the assignment?" }])).toEqual([]);
    expect(takeNew("p1", [{ key: "ask", text: "x" }, { key: "confirm:0", text: "This is for ENG 101." }])).toEqual([]);
    // Sticky browser activation alone (an in-app return) never arms her voice.
    vi.stubGlobal("navigator", { userActivation: { hasBeenActive: true } });
    expect(takeNew("p1", [{ key: "ask", text: "x" }, { key: "confirm:0", text: "This is for ENG 101." }, { key: "confirm:1", text: "Restored late." }])).toEqual([]);
    // The student acts (a reply or a choice): only a NEW turn is read.
    armSpeech();
    const fresh = takeNew("p1", [
      { key: "ask", text: "x" },
      { key: "confirm:0", text: "This is for ENG 101." },
      { key: "confirm:2", text: "Got it." },
    ]);
    expect(fresh.map((f) => f.key)).toEqual(["confirm:2"]);
  });
});
