import { describe, expect, it, vi } from "vitest";

const mockGrokChatJson = vi.fn();
vi.mock("server-only", () => ({}));
vi.mock("@/lib/ai/grok", () => ({
  MODEL_FAST: "grok-fast-test",
  grokChatJson: (...args: unknown[]) => mockGrokChatJson(...args),
  hasGrokKey: () => true,
}));

import { assignmentSections } from "@/lib/stage1/assignment-sections";
import { emptyRequirements } from "@/lib/assignment/schema";
import { generateIntakeOpening } from "@/lib/server/paper-context/intake-opening";

const KOZOL = [
  "creative and representative title",
  "introductory paragraph leading into topic and context",
  "summary paragraph of professional text",
  "thesis statement presenting arguable claim about effectiveness of the professional essay’s methods",
  "analysis section supporting the thesis (at least two to three full pages)",
  "conclusion restating thesis in different words and tying together claims",
  "at least two quotations from Kozol’s essay",
  "at least one paraphrase of one of Kozol’s ideas",
  "no first-person or second-person point of view",
];

describe("P1 #436: rubric lines are not sections", () => {
  it("drops the title rule and the point-of-view rule from the Kozol sheet", () => {
    const titles = assignmentSections({ structuralRequirements: KOZOL }).map((s) => s.title);
    expect(titles).not.toContain("creative and representative title");
    expect(titles).not.toContain("no first-person or second-person point of view");
    expect(titles.some((t) => /introductory paragraph/.test(t))).toBe(true);
    expect(titles.some((t) => /summary paragraph/.test(t))).toBe(true);
    expect(titles.some((t) => /analysis section/.test(t))).toBe(true);
    expect(titles.some((t) => /^conclusion/.test(t))).toBe(true);
  });
});


describe("P1 #436 ride-along: the opening asks exactly one question", () => {
  it("turns the correction invite into a statement", async () => {
    mockGrokChatJson.mockResolvedValueOnce({
      ok: true,
      model: "grok-fast-test",
      text: JSON.stringify({
        openingMessage:
          "Got it: a 4-6 page MLA 9 textual analysis of Kozol. I’ve built an initial Skeleton outline you can view or edit anytime. Did I misread anything? Which rhetorical method in Kozol’s essay strikes you first?",
        provisionalTitle: "Kozol",
        ask: "Analyze Kozol.",
        mustInclude: [],
        graded: [],
      }),
    });
    const out = await generateIntakeOpening({
      requirements: emptyRequirements(),
      rawText: "Textual analysis of Kozol.",
      outlineSections: [],
    });
    expect((out.openingMessage.match(/\?/g) ?? []).length).toBe(1);
    expect(out.openingMessage).toMatch(/misread/i);
    expect(out.openingMessage.trim()).toMatch(/strikes you first\?$/);
  });
});
