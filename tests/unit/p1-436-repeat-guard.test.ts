import { describe, expect, it, vi } from "vitest";

const mockGrokChatJson = vi.fn();
vi.mock("server-only", () => ({}));
vi.mock("@/lib/ai/grok", () => ({
  MODEL_FAST: "grok-fast-test",
  grokChatJson: (...args: unknown[]) => mockGrokChatJson(...args),
  hasGrokKey: () => true,
}));

import { assignmentSections } from "@/lib/stage1/assignment-sections";
import { fallbackContinuousTurn, guardRepeatQuestion } from "@/lib/coach/continuous-turn";
import type { SharedPaperDocument } from "@/lib/papers/shared-document";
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

function docFrom(titles: string[]): SharedPaperDocument {
  const at = "2026-12-14T00:00:00.000Z";
  return {
    v: 1,
    paperId: "p",
    version: 1,
    title: null,
    titleUpdatedBy: null,
    updatedAt: at,
    updatedBy: "pau",
    sections: titles.map((title, i) => ({
      id: `s${i}`,
      title,
      role: "other",
      order: i,
      status: "open",
      prose: "",
      sentences: [],
      notes: [],
      sectionVersion: 1,
      lastStudentEditAt: null,
      updatedAt: at,
      updatedBy: "pau",
    })),
  } as unknown as SharedPaperDocument;
}

const lastQ = (paras: string[]) =>
  (paras.join(" ").match(/[^.!?]*\?/g) ?? []).map((x) => x.trim()).at(-1) ?? "";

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

describe("P1 #436: repeat guard", () => {
  const doc = docFrom(["creative and representative title", "introductory paragraph", "conclusion"]);

  it("never asks the same fallback question twice in a row over five substantive answers", () => {
    const pau: string[] = [];
    const answers = [
      "The one that stands out first is his emotional appeal, like the stories about kids in poor schools.",
      "Kozol uses emotional stories about unequal schools to argue that segregation is still real.",
      "Maybe something like Separate on Paper, Unequal in Practice for the title.",
      "My working title idea shows the gap Kozol describes between law and practice.",
      "I think my title works as a short phrase, not a full sentence.",
    ];
    for (const message of answers) {
      const out = fallbackContinuousTurn({ message, mode: "story", doc, recentPauTexts: pau });
      const q = lastQ(out.paras);
      expect(q).not.toBe("");
      if (pau.length) expect(q).not.toBe(lastQ([pau.at(-1)!]));
      pau.push(out.paras.join(" "));
    }
  });

  it("goes to the section the student names", () => {
    const out = fallbackContinuousTurn({
      message: "Can we move on to the intro?",
      mode: "story",
      doc,
      recentPauTexts: ["That gives us a solid thread to build from. How would you put your main point for creative and representative title in one plain sentence?"],
    });
    expect(lastQ(out.paras)).toMatch(/introductory paragraph/);
  });

  it("replaces a model question identical to the last Pau question", () => {
    const prev = "How would you put your main point for conclusion in one plain sentence?";
    const out = guardRepeatQuestion({
      paras: ["Nice.", prev],
      recentPauTexts: [`That gives us a solid thread. ${prev}`],
      message: "It ties the claims together.",
      mode: "story",
      doc,
    });
    expect(lastQ(out)).not.toBe(prev);
    expect(lastQ(out)).toMatch(/\?$/);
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
