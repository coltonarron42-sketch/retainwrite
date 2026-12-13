// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { FocusOpener } from "@/components/stages/stage1/welcome-back";
import { isWelcomeLine, reviewWelcomeLine } from "@/lib/coach/welcome-back";
import { pickPhrase } from "@/lib/stage1/paper-context";
import { outlineGap } from "@/lib/stages/outline-map";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let app: HTMLDivElement;
let root: Root;
beforeEach(() => {
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  app = document.createElement("div");
  app.id = "app-root";
  document.body.appendChild(app);
  host = document.createElement("div");
  app.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

describe("PC-30 QA #1/#4: welcome-back on a finished (read-only) stage", () => {
  const render = () =>
    act(() => {
      root.render(
        createElement(FocusOpener, { line: "Welcome back.", scope: "t", signal: 1, silent: true, onProgress: () => {} }),
      );
    });
  it("the chip stays on a live stage", () => {
    render();
    expect(document.querySelector("[data-focus-progress]")).not.toBeNull();
  });
  it("says the stage is done and read-only, never 'rolling into' or 'up next'", () => {
    const line = reviewWelcomeLine(2, "Stance", 3);
    expect(line).toBe("Welcome back. Stage 2, Stance, is done, so this is a read-only look back at what you saved. Your work picks up in Stage 3.");
    expect(line).not.toMatch(/rolling|up next|is up|locked in/i);
    expect(isWelcomeLine(line)).toBe(true);
    expect(isWelcomeLine(reviewWelcomeLine(1, "Intake", 2))).toBe(true);
    expect(reviewWelcomeLine(3, null, 3)).toBe("Welcome back. Stage 3 is done, so this is a read-only look back at what you saved.");
  });
});

describe("PC-30 QA #5: every style they picked, joined naturally", () => {
  it("two styles", () => {
    expect(pickPhrase({ pick: "Transformational", answer: "I'd pick servant and transformational because Walton put associates first" })).toBe("servant and transformational leadership");
  });
  it("three styles", () => {
    expect(pickPhrase({ pick: "Servant", answer: "servant, transformational and situational, since he adapted" })).toBe("servant, transformational and situational leadership");
  });
  it("one pick stays as it was", () => {
    expect(pickPhrase({ pick: "Transformational", answer: "transformational because of the vision" })).toBe("Transformational");
    expect(pickPhrase(null)).toBeNull();
  });
  it("the Stage 3 intro coaching names both", () => {
    const pick = pickPhrase({ pick: "Transformational", answer: "servant and transformational" });
    const gap = outlineGap("Introduction", ["Sam Walton started Walmart in 1962"], null, null, pick);
    expect(gap).toContain("You picked servant and transformational leadership:");
    expect(gap).not.toMatch(/You picked transformational leadership/);
  });
  it("tying a body example to the pick: either picked style counts", () => {
    const pick = pickPhrase({ pick: "Servant", answer: "servant and transformational" });
    expect(outlineGap("Body", ["Sam Walton listened to associates in 1985", "that was transformational for Walmart"], null, null, pick)).toBeNull();
  });
});

describe("PC-30 QA: the Stage 2 quick lesson names every picked style", () => {
  it("two styles in the ask and the definition", async () => {
    const { contextTeachCard } = await import("@/lib/coaching/teach");
    const card = contextTeachCard({ summary: null, options: null, decision: { pick: "Transformational", answer: "servant and transformational, because Walton put associates first" } }, "r")!;
    expect(card.ask).toBe("You picked servant and transformational leadership. Which moment shows it best?");
    expect(card.definition).toMatch(/^servant and transformational leadership are the ideas this section/);
  });
  it("one pick reads as before", async () => {
    const { contextTeachCard } = await import("@/lib/coaching/teach");
    const card = contextTeachCard({ summary: null, options: null, decision: { pick: "Transformational", answer: "transformational because of the vision" } }, "r")!;
    expect(card.ask).toBe("You picked Transformational. Which moment shows it best?");
    expect(card.definition).toMatch(/^Transformational is the idea/);
  });
  // The Body chip actually renders conceptTeachCard first (STYLE_LESSONS.find used to keep only transformational).
  it("conceptTeachCard names every picked style, in the student's order", async () => {
    const { conceptTeachCard, guardTeachCard } = await import("@/lib/coaching/teach");
    const card = conceptTeachCard({ decision: { pick: "Transformational", answer: "servant and transformational, because Walton put associates first" }, leader: { pick: "Sam Walton" } }, "r")!;
    expect(guardTeachCard(card).ok).toBe(true);
    expect(card.concept).toBe("servant and transformational leadership");
    expect(card.definition.toLowerCase()).toMatch(/servant/);
    expect(card.definition.toLowerCase()).toMatch(/transformational/);
    expect(card.definition).not.toMatch(/^Leading by inspiring/);
    expect(card.ask).toContain("Sam Walton");
  });
  it("conceptTeachCard with one pick is unchanged", async () => {
    const { conceptTeachCard } = await import("@/lib/coaching/teach");
    const card = conceptTeachCard({ decision: { pick: "Transformational", answer: "I'd pick transformational because…" }, leader: { pick: "Satya Nadella" } }, "r")!;
    expect(card.concept).toBe("transformational leadership");
    expect(card.definition).toMatch(/shared vision/);
    expect(card.ask).toContain("Satya Nadella");
  });
});
