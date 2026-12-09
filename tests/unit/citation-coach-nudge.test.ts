import { describe, expect, it } from "vitest";
import { splitCitationCoachHelpOffer } from "@/lib/drafting/citation-coach-nudge";

describe("citation coach nudge help offer", () => {
  it("splits a trailing Want help offer for a tappable control", () => {
    const line =
      "That's a good place for a citation from Cadesky — something like (Cadesky, 2001) could work. Want help?";
    const split = splitCitationCoachHelpOffer(line);
    expect(split.helpLabel).toBe("Want help?");
    expect(split.lead).toMatch(/good place for a citation/i);
  });
});