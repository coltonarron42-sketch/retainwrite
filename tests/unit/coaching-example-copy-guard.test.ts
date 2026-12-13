import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { textMatchesCoachingExample } from "@/lib/flow-checks/example-paste-guard";

const pauExample =
  "Because the river flooded the lower trail, hikers could see why the ranger closed that loop for the season.";

describe("#265 coaching example copy guard on save", () => {
  const drafting = readFileSync("components/stages/drafting/drafting-stage.tsx", "utf8");

  it("(a) drafting does not block paste with preventDefault", () => {
    expect(drafting).not.toMatch(/onPaste[\s\S]*preventDefault/);
    expect(drafting).not.toContain("onPaste");
  });

  it("(b) copied Pau example matches guard and drafting checks before save", () => {
    const blocklist = [pauExample];
    expect(textMatchesCoachingExample(pauExample, blocklist)).toBe(true);
    expect(drafting).toContain("coachingPasteBlocked(sentence)");
    expect(drafting).toContain("persistFieldResult");
    expect(drafting).toContain("allowPersist");
  });

  it("(c) ordinary student text does not match the example guard", () => {
    const blocklist = [pauExample];
    const student = "My school should start later because teenagers need more sleep every morning.";
    expect(textMatchesCoachingExample(student, blocklist)).toBe(false);
  });
});