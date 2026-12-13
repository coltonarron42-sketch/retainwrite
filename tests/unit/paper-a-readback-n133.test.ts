import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { emptyRequirements, type AssignmentRequirements } from "@/lib/assignment/schema";
import { readbackReadingPhraseFromRow, stripApaBibliographicTail } from "@/lib/stage1/readback-reading-label";
import { assignmentSectionsFromRequirements } from "@/lib/stage1/assignment-sections";

const paperCSheet = readFileSync("tests/fixtures/qa-n133/paper-c-assignment.txt", "utf8");

function loadReq(path: string): AssignmentRequirements {
  return { ...emptyRequirements(), ...JSON.parse(readFileSync(path, "utf8")) };
}

const apaCadesky =
  "Cadesky, E. (2001). Are placebo-controlled studies ethical in psychiatric research? McGill Journal of Medicine, 6, 56-60.";

describe("QA n=133 paper A strong-answer readings", () => {
  it("strips journal and pages from full APA lines", () => {
    expect(stripApaBibliographicTail("Are placebo-controlled studies ethical in psychiatric research? McGill Journal of Medicine, 6, 56-60")).toBe(
      "Are placebo-controlled studies ethical in psychiatric research?",
    );
    expect(readbackReadingPhraseFromRow({ title: apaCadesky })).toBe(
      "Are placebo-controlled studies ethical in psychiatric research (Cadesky, 2001)",
    );
  });
});

describe("QA n=133 paper C sections", () => {
  it("sections plan keeps only the three analysis parts", () => {
    const req = loadReq("tests/fixtures/qa-n133/paper-c-requirements.json");
    const sections = assignmentSectionsFromRequirements(req, { sheetText: paperCSheet }).map((s) => s.title);
    expect(sections).toHaveLength(3);
    expect(sections.join(" ")).not.toMatch(/Works Cited|At least one paraphrase/i);
  });
});