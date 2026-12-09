import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { analysisPartsFromSheet } from "@/lib/stage1/assignment-sections";
import {
  apaReferencesFromSheet,
  courseFromSheet,
  isSourceRequirementBlurb,
  requiredSourcesFromSheet,
} from "@/lib/stage1/sheet-facts";

const cSheet = readFileSync("tests/fixtures/qa-n134/paper-c-assignment.txt", "utf8");

describe("sheet-facts", () => {
  it("parses three analysis parts from C sheet", () => {
    expect(analysisPartsFromSheet(cSheet)).toEqual([
      "historical context",
      "issues at stake",
      "purpose of the argument",
    ]);
  });

  it("indexes four APA references on A sheet", () => {
    const aSheet = readFileSync("tests/fixtures/qa-n134/paper-a-assignment.txt", "utf8");
    expect(apaReferencesFromSheet(aSheet)).toHaveLength(4);
    expect(courseFromSheet("English 103", cSheet)).toBe("English 103: Composition and Critical Thinking");
    expect(requiredSourcesFromSheet(cSheet)).toEqual({ countMin: 2 });
    expect(
      isSourceRequirementBlurb(
        "At least two sources and you must include at least one paraphrase or summary or direct quotation from the speech or writing you are analyzing",
      ),
    ).toBe(true);
  });
});