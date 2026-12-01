/**
 * Stage 1 names sections the same way the roadmap does: "and" stays inside a title.
 */
import { describe, expect, it } from "vitest";
import { plansFromStudentSections } from "@/lib/coaching/namedSections";

describe("section titles keep the word and", () => {
  it("keeps Relief and the WPA as one section", () => {
    const plans = plansFromStudentSections("Introduction, Relief and the WPA, Conclusion");
    expect(plans.map((plan) => plan.title)).toEqual(["Introduction", "Relief and the WPA", "Conclusion"]);
  });

  it("still separates an Oxford-comma list", () => {
    const plans = plansFromStudentSections("Intro, two body sections, and a conclusion");
    expect(plans.map((plan) => plan.kind)).toEqual(["intro", "body", "body", "conclusion"]);
    const named = plansFromStudentSections("Introduction, and a response to the chapter's main argument.");
    expect(named.map((plan) => plan.title)).toEqual(["Introduction", "a response to the chapter's main argument"]);
  });

  it("still ignores a length answer", () => {
    expect(plansFromStudentSections("about two pages, double spaced")).toEqual([]);
  });
});
