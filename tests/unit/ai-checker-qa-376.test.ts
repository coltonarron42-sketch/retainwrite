import { describe, expect, it } from "vitest";
import { BIGGEST_OPPORTUNITY_WHY } from "@/lib/pau-grade/criterion-assessment";
import { detectMechanicsIssue, mechanicsNoteFromDraftTexts } from "@/lib/pau-grade/mechanics-draft-note";

describe("QA #376 — comma splice precision (no fragment detector)", () => {
  const nonrestrictiveRelative =
    "Fewer cars also means cleaner air, which matters for kids who walk home from school past busy roads.";

  const bikeLaneSplice =
    "Many drivers in my city complain that bike lanes take away parking, the city should listen to cyclists too.";

  const cleanMustNotFlag = [
    nonrestrictiveRelative,
    "Which of these options is best for students?",
    "Who can argue with that?",
    "Whose idea was this?",
    "When in doubt, ask a teacher.",
    "Thanks for reading my essay.",
    "Good luck on your test tomorrow!",
    "Tired and hungry, the players walked slowly off the field.",
    "Tired and hungry, we went home to eat dinner.",
    "Excited and proud, she showed her medal to the class.",
    'She said, "Bike lanes are safe," and the council agreed.',
  ];

  it("does not flag nonrestrictive relative clauses after a comma (issue acceptance)", () => {
    expect(detectMechanicsIssue(nonrestrictiveRelative)).toBeNull();
    expect(detectMechanicsIssue(", which matters for kids who walk home from school past busy roads.")).toBeNull();
    expect(
      mechanicsNoteFromDraftTexts({ body1: nonrestrictiveRelative }, { scorePercent: 60 }),
    ).toMatch(/proofread/i);
    expect(
      mechanicsNoteFromDraftTexts({ body1: nonrestrictiveRelative }, { scorePercent: 60 }),
    ).not.toMatch(/comma splice/i);
  });

  it("does not flag clean questions, greetings, or subordinate-led sentences", () => {
    for (const sentence of cleanMustNotFlag) {
      expect(detectMechanicsIssue(sentence), sentence).toBeNull();
    }
    expect(mechanicsNoteFromDraftTexts({ body1: "Thanks for reading my essay." }, { scorePercent: 60 })).not.toContain(
      "Thanks for reading",
    );
  });

  it("flags the bike-lane splice regression and other true splices", () => {
    expect(detectMechanicsIssue(bikeLaneSplice)).toMatch(/comma splice/i);
    expect(detectMechanicsIssue("I went to the store, I bought some milk.")).toMatch(/comma splice/i);
    expect(detectMechanicsIssue("She loves pizza, he prefers pasta.")).toMatch(/comma splice/i);
  });

  it("P3: biggest-opportunity Why copy avoids closest-to-the-bar wording", () => {
    expect(BIGGEST_OPPORTUNITY_WHY).toBe(
      "This is your lowest row, so it's where the most points are still on the table.",
    );
    expect(BIGGEST_OPPORTUNITY_WHY).not.toMatch(/closest to the bar/i);
  });
});