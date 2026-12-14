import { describe, expect, it } from "vitest";
import { buildContinuousCaptureSystem, buildContinuousCoachSystem } from "@/lib/coach/continuous-turn";

// P467: Pau told a student to "open your Skeleton and add" a sentence, and the bookkeeping saved it seconds later.
// What she says and what the page does have to agree: she is told what the app saves, and the bookkeeping call
// follows her words (a line she hands back to the student is not placed for them).

describe("what Pau is told about the page", () => {
  const pau = buildContinuousCoachSystem();

  it("says the app saves what the student shares, so she does not send them to add it", () => {
    expect(pau).toMatch(/saves what the student shares/i);
    expect(pau).toMatch(/complete sentence[^.]*placed[^.]*as their sentence/i);
    expect(pau).toMatch(/rough idea[^.]*note/i);
  });

  it("North Star: how she handles a line that needs rewording is her judgment, with no added rule", () => {
    expect(pau).toMatch(/Everything else is your judgment/);
    expect(pau).not.toMatch(/hand (?:a|the) line back|ask them to send the reworded/i);
  });

  it("adds no fixed wording for her to say", () => {
    expect(pau).not.toMatch(/say exactly|use these words|reply with:/i);
  });
});

describe("what the bookkeeping does with her words", () => {
  const cap = buildContinuousCaptureSystem();

  it("places the sentence when her reply treats it as theirs (as before)", () => {
    expect(cap).toMatch(/treats the line as one of their sentences, it is one/i);
  });

  it("does not place a line her reply hands back for the student to reword or add themselves", () => {
    expect(cap).toMatch(/hands the line back/i);
    expect(cap).toMatch(/reword|add it themselves/i);
    expect(cap).toMatch(/not placed/i);
  });
});
