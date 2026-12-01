/**
 * A length or format answer is not a roadmap. "two pages, double spaced"
 * used to split on the comma into two section titles.
 */
import { describe, expect, it } from "vitest";
import { plansFromStudentSections } from "@/lib/coaching/namedSections";
import { utteranceNamesSections } from "@/lib/coaching/named-session";

describe("length answers are not sections", () => {
  for (const said of [
    "two pages, double spaced",
    "It needs to be about two pages, double spaced",
    "about two pages",
    "double spaced",
    "It needs to be about two pages",
  ]) {
    it(`does not name sections for “${said}”`, () => {
      const plans = plansFromStudentSections(said);
      expect(plans).toEqual([]);
      expect(utteranceNamesSections(said, plans.map((plan) => plan.title))).toBe(false);
    });
  }

  it("still parses a real section list", () => {
    const plans = plansFromStudentSections("Intro, two body sections, and a conclusion");
    expect(plans.map((plan) => plan.kind)).toEqual(["intro", "body", "body", "conclusion"]);
  });
});
