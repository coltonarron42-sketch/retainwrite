import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { emptyRequirements, type AssignmentRequirements } from "@/lib/assignment/schema";
import type { ReadbackPlain } from "@/lib/stage1/paper-context";
import { pauPauNextAsk, readBackParas } from "@/lib/stage1/pau-pau";
import { courseFromSheet, lengthFromAssignmentSheet } from "@/lib/stage1/sheet-facts";
import { summaryCardFacts } from "@/lib/stage1/summary-card";

const aSheet = readFileSync("tests/fixtures/qa-n134/paper-a-assignment.txt", "utf8");
const bSheet = readFileSync("tests/fixtures/qa-n134/paper-b-assignment.txt", "utf8");
const cSheet = readFileSync("tests/fixtures/qa-n134/paper-c-assignment.txt", "utf8");

function load(path: string) {
  return { ...emptyRequirements(), ...JSON.parse(readFileSync(path, "utf8")) } as AssignmentRequirements;
}
function plain(path: string): ReadbackPlain {
  return JSON.parse(readFileSync(path, "utf8")) as ReadbackPlain;
}

describe("QA n=134 sheet recovery", () => {
  it("extends A course with parenthetical from sheet", () => {
    expect(courseFromSheet("PSYD33H3S - Current Topics in Clinical Psychology", aSheet)).toBe(
      "PSYD33H3S - Current Topics in Clinical Psychology (University of Toronto Scarborough)",
    );
  });

  it("A strong-answer list has four title-first readings with author/year from sheet", () => {
    const req = load("tests/fixtures/qa-n134/paper-a-requirements.json");
    const text = readBackParas(req, { plain: plain("tests/fixtures/qa-n134/paper-a-readback-plain.json"), sheetText: aSheet, seed: "n134a" }).join(" ");
    expect(text).toContain("(University of Toronto Scarborough)");
    expect(text).toMatch(/placebo-controlled studies ethical in psychiatric research \(Cadesky, 2001\)/i);
    expect(text).toMatch(/Cruel and unusual treatment \(Elliott & Weijer, 1995\)/);
    expect(text).toMatch(/La Vaque & Rossiter, 2001\)/);
    expect(text).not.toMatch(/title page with the paper number/i);
    expect(text).toMatch(/graded so that any deviation from the required formatting costs/i);
  });

  it("C recovers length from sheet and does not ask for length", () => {
    expect(lengthFromAssignmentSheet(cSheet)?.pagesMax).toBe(6);
    const req = load("tests/fixtures/qa-n134/paper-c-requirements.json");
    expect(pauPauNextAsk(req, new Set(), cSheet)).not.toBe("length");
    const text = readBackParas(req, { plain: plain("tests/fixtures/qa-n134/paper-c-readback-plain.json"), sheetText: cSheet, seed: "n134c" }).join(" ");
    expect(text).toMatch(/4.?6.page/i);
    expect(text).toMatch(/historical context/i);
    expect(text).toMatch(/issues at stake/i);
    expect(text).toMatch(/purpose of the argument/i);
    expect(text).toMatch(/Works Cited page/);
    expect(text).not.toMatch(/Readings to cover:.*paraphrase/i);
    expect(text).not.toMatch(/\?\./);
    expect(text).toMatch(/You ready to get rolling/);
    expect(summaryCardFacts(req, cSheet).sections.length).toBe(3);
    expect(summaryCardFacts(req, cSheet).title).toBe("Abraham Lincoln's Gettysburg Address (1863)");
  });

  it("C course and opener use full course name and grammatical citation line", () => {
    const req = load("tests/fixtures/qa-n134/paper-c-requirements.json");
    const paras = readBackParas(req, { plain: plain("tests/fixtures/qa-n134/paper-c-readback-plain.json"), sheetText: cSheet, seed: "08c54889" });
    expect(paras[0]).toMatch(/English 103: Composition and Critical Thinking/);
    expect(paras[0]).not.toMatch(/A paper in MLA 9 format\./);
    expect(paras[0]).toMatch(/4.?6.page.*MLA 9/i);
  });
});

describe("QA n=133 regression replay", () => {
  it("n=133 A and C fixtures still match after n=134 sheet helpers", () => {
    const a133Sheet = readFileSync("tests/fixtures/qa-n133/paper-a-assignment.txt", "utf8");
    const c133Sheet = readFileSync("tests/fixtures/qa-n133/paper-c-assignment.txt", "utf8");
    const aReq = load("tests/fixtures/qa-n133/paper-a-requirements.json");
    const aText = readBackParas(aReq, { plain: plain("tests/fixtures/qa-n133/paper-a-readback-plain.json"), sheetText: a133Sheet, seed: "16961f2b" }).join(" ");
    expect(aText).toMatch(/Cadesky, 2001/);
    expect(aText).toMatch(/References page/);

    const cReq = load("tests/fixtures/qa-n133/paper-c-requirements.json");
    expect(pauPauNextAsk(cReq, new Set(), c133Sheet)).toBeNull();
    const cText = readBackParas(cReq, { plain: plain("tests/fixtures/qa-n133/paper-c-readback-plain.json"), sheetText: c133Sheet, seed: "08c54889" }).join(" ");
    expect(cText).not.toMatch(/couldn't make out every detail/i);
    expect(cText).toMatch(/Gettysburg Address \(Abraham Lincoln, 1863\)/);
  });
});