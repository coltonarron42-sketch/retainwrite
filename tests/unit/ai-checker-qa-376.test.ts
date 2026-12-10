import { describe, expect, it } from "vitest";
import { BIGGEST_OPPORTUNITY_WHY } from "@/lib/pau-grade/criterion-assessment";
import { detectMechanicsIssue, mechanicsNoteFromDraftTexts } from "@/lib/pau-grade/mechanics-draft-note";

describe("QA #376 — comma splice and fragment precision", () => {
  const nonrestrictiveRelative =
    "Fewer cars also means cleaner air, which matters for kids who walk home from school past busy roads.";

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

  it("flags true comma splices and fragments QA called out", () => {
    expect(detectMechanicsIssue("I went to the store, I bought some milk.")).toMatch(/comma splice/i);
    expect(detectMechanicsIssue("Which matters for kids who walk home past busy roads.")).toMatch(
      /dependent clause standing alone/i,
    );
    expect(detectMechanicsIssue("Walking home from school past busy roads every afternoon.")).toMatch(
      /fragment with no finite verb/i,
    );
    expect(detectMechanicsIssue("just do it.")).toMatch(/too informal/i);
  });

  it("P3: biggest-opportunity Why copy avoids closest-to-the-bar wording", () => {
    expect(BIGGEST_OPPORTUNITY_WHY).toBe(
      "This is your lowest row, so it's where the most points are still on the table.",
    );
    expect(BIGGEST_OPPORTUNITY_WHY).not.toMatch(/closest to the bar/i);
  });
});