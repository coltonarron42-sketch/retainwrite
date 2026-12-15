import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { WELCOME_BACK_SYSTEM, welcomeBackContext } from "@/lib/server/coach/welcome-back-greeting";

describe("welcome back greeting (Colton, Dec 14, 2026)", () => {
  it("gives Pau the Skeleton state and the end of the conversation, so she can say where they left off", () => {
    const ctx = welcomeBackContext({
      document: {
        title: "Cars downtown",
        sections: [
          { id: "intro", title: "Introduction", role: "intro", order: 0, prose: "Cities should ban cars downtown.", sentences: [{}], notes: [] },
          { id: "b1", title: "Body paragraph 1", role: "body", order: 1, prose: "", sentences: [], notes: [{ id: "n1", text: "air quality" }] },
        ],
      } as never,
      turns: [
        { who: "pau", text: "What is your main argument?" },
        { who: "student", text: "Cities should ban cars downtown." },
      ],
      assignmentPrompt: "Argue for or against banning cars downtown.",
    });
    expect(ctx).toMatch(/Introduction: 1 saved sentence/);
    expect(ctx).toMatch(/Body paragraph 1: nothing written yet, 1 open idea note/);
    expect(ctx).toMatch(/Student: Cities should ban cars downtown\./);
  });

  it("asks for her own words and has no template or canned line", () => {
    expect(WELCOME_BACK_SYSTEM).toMatch(/in your own words/);
    expect(WELCOME_BACK_SYSTEM).not.toMatch(/\{done\}|\{next\}|Welcome back\. /);
  });
});

describe("#492: the greeting sees the sentences on the Skeleton", () => {
  it("includes the text of saved sentences, not only prose and notes", () => {
    const ctx = welcomeBackContext({
      document: {
        title: "Cars downtown",
        sections: [
          {
            id: "intro",
            title: "Introduction",
            role: "intro",
            order: 0,
            prose: "",
            sentences: [{ id: "s1", text: "Cities should ban cars downtown because the air is cleaner without them." }],
            notes: [],
          },
        ],
      } as never,
      turns: [{ who: "student", text: "Cities should ban cars downtown because the air is cleaner without them." }],
    });
    expect(ctx).toMatch(/sentence 1: "Cities should ban cars downtown because the air is cleaner without them\."/);
  });
});
