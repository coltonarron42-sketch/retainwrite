import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { courseFromSheet, lengthFromAssignmentSheet } from "@/lib/stage1/sheet-facts";

const aSheet = readFileSync("tests/fixtures/qa-n134/paper-a-assignment.txt", "utf8");
const cSheet = readFileSync("tests/fixtures/qa-n134/paper-c-assignment.txt", "utf8");

describe("QA n=134 sheet recovery", () => {
  it("extends A course with parenthetical from sheet", () => {
    expect(courseFromSheet("PSYD33H3S - Current Topics in Clinical Psychology", aSheet)).toBe(
      "PSYD33H3S - Current Topics in Clinical Psychology (University of Toronto Scarborough)",
    );
  });

  it("C recovers length from sheet", () => {
    expect(lengthFromAssignmentSheet(cSheet)?.pagesMax).toBe(6);
  });
});