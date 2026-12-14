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
    expect(pau).toMatch(/never tell them to (?:open|add|copy)/i);
  });

  it("lets her hand a line back for rewording, in her own words, without calling it saved", () => {
    expect(pau).toMatch(/reworded|reword it/i);
    expect(pau).toMatch(/not (?:say|call) it (?:is )?saved|don't say it is saved/i);
  });

  it("adds no fixed wording for her to say", () => {
    expect(pau).not.toMatch(/say exactly|use these words|reply with:/i);
  });
});

describe("what the bookkeeping does with her words", () => {
  const cap = buildContinuousCaptureSystem();

  // #467: the save runs beside her reply, so it reads the same turn she reads instead of her words.
  it("places a sentence the coach asked for, judging the turn the way she does", () => {
    expect(cap).toMatch(/the way the coach would/i);
    expect(cap).toMatch(/asked for a sentence and the student sends one, it is one of their sentences/i);
    expect(cap).not.toMatch(/pau_reply/);
  });
});
