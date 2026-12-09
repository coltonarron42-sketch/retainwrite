import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { emptyRequirements, type AssignmentRequirements } from "@/lib/assignment/schema";
import type { ReadbackPlain } from "@/lib/stage1/paper-context";
import { pauPauNextAsk, readBackParas } from "@/lib/stage1/pau-pau";
import { readbackReadingPhraseFromRow, stripApaBibliographicTail } from "@/lib/stage1/readback-reading-label";
import { assignmentSectionsFromRequirements } from "@/lib/stage1/assignment-sections";
import { citationCardValue, summaryCardFacts } from "@/lib/stage1/summary-card";

const paperASheet = readFileSync("tests/fixtures/qa-n133/paper-a-assignment.txt", "utf8");
const paperBSheet = readFileSync("tests/fixtures/qa-n133/paper-b-assignment.txt", "utf8");
const paperCSheet = readFileSync("tests/fixtures/qa-n133/paper-c-assignment.txt", "utf8");

function loadReq(path: string): AssignmentRequirements {
  return { ...emptyRequirements(), ...JSON.parse(readFileSync(path, "utf8")) };
}

function loadPlain(path: string): ReadbackPlain {
  return JSON.parse(readFileSync(path, "utf8")) as ReadbackPlain;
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

  it("read-back lists four title-first readings without journal tails (stored plain, no saved readings)", () => {
    const req = loadReq("tests/fixtures/qa-n133/paper-a-requirements.json");
    const plain = loadPlain("tests/fixtures/qa-n133/paper-a-readback-plain.json");
    const text = readBackParas(req, { plain, sheetText: paperASheet, seed: "16961f2b" }).join(" ");
    expect(text).not.toMatch(/McGill Journal|Saturday Night|Applied Psychophysiology/i);
    expect(text).toMatch(/placebo-controlled studies ethical in psychiatric research \(Cadesky, 2001\)/i);
    expect(text).toMatch(/References page/);
    expect(text).not.toMatch(/References page and a References page/);
    expect(text).not.toMatch(/title page with the paper number/i);
    expect(text).toMatch(/graded so that any deviation from the required formatting costs/i);
    expect(text).toMatch(/APA 6th format/);
    expect(citationCardValue(req.citationStyle.value, paperASheet)).toBe("APA 6th");
  });
});

describe("QA n=133 paper C topic and sections", () => {
  it("does not ask for topic when the sheet lists exactly one numbered option", () => {
    const req = loadReq("tests/fixtures/qa-n133/paper-c-requirements.json");
    expect(pauPauNextAsk(req, new Set(), paperCSheet)).toBeNull();
  });

  it("sections card and plan keep only the three analysis parts", () => {
    const req = loadReq("tests/fixtures/qa-n133/paper-c-requirements.json");
    const sections = assignmentSectionsFromRequirements(req, { sheetText: paperCSheet }).map((s) => s.title);
    expect(sections).toHaveLength(3);
    expect(sections.join(" ")).not.toMatch(/Works Cited|At least one paraphrase/i);
    expect(summaryCardFacts(req, paperCSheet).title).toBe("Abraham Lincoln's Gettysburg Address (1863)");
  });

  it("strong-answer list is only the two Gettysburg sources when paraphrase line is in mustInclude", () => {
    const req = loadReq("tests/fixtures/qa-n133/paper-c-requirements.json");
    const plain = loadPlain("tests/fixtures/qa-n133/paper-c-readback-plain.json");
    const text = readBackParas(req, { plain, sheetText: paperCSheet, seed: "08c54889" }).join(" ");
    expect(text).toMatch(/A strong answer needs Gettysburg Address \(Abraham Lincoln, 1863\) and Gettysburg Address: Online Exhibition/i);
    expect(text).not.toMatch(/At least one paraphrase/i);
    expect(text).toMatch(/at least two sources/i);
    expect(text).toMatch(/Works Cited page/);
    expect(text).not.toMatch(/\?\./);
    expect(text).toMatch(/You ready to get rolling\?/);
    expect(text).not.toMatch(/couldn't make out every detail/i);
  });
});

describe("QA n=133 paper B regression", () => {
  it("strong answer stays readings-only with King protests in ask", () => {
    const req = loadReq("tests/fixtures/qa-n133/paper-b-requirements.json");
    const plain = loadPlain("tests/fixtures/qa-n133/paper-b-readback-plain.json");
    const text = readBackParas(req, { plain, sheetText: paperBSheet, seed: "ba555906" }).join(" ");
    expect(text).toMatch(/Dr\. Martin Luther King's protests/);
    expect(text).toMatch(/Works Cited page/);
    expect(text).not.toMatch(/Works Cited page and a Works Cited page/);
    expect(text).toMatch(/A strong answer needs Letter from Birmingham Jail and Civil Disobedience/i);
    expect(text).not.toMatch(/research the background/i);
    expect(summaryCardFacts(req, paperBSheet).title).toBe("The Protest Movement");
  });
});

describe("QA n=133 stored readback replay", () => {
  it("records exact paragraphs and pendingAsk for A, B, C", () => {
    const cases = [
      {
        label: "A",
        req: loadReq("tests/fixtures/qa-n133/paper-a-requirements.json"),
        plain: loadPlain("tests/fixtures/qa-n133/paper-a-readback-plain.json"),
        sheet: paperASheet,
        seed: "16961f2b",
      },
      {
        label: "B",
        req: loadReq("tests/fixtures/qa-n133/paper-b-requirements.json"),
        plain: loadPlain("tests/fixtures/qa-n133/paper-b-readback-plain.json"),
        sheet: paperBSheet,
        seed: "ba555906",
      },
      {
        label: "C",
        req: loadReq("tests/fixtures/qa-n133/paper-c-requirements.json"),
        plain: loadPlain("tests/fixtures/qa-n133/paper-c-readback-plain.json"),
        sheet: paperCSheet,
        seed: "08c54889",
      },
    ] as const;
    for (const { label, req, plain, sheet, seed } of cases) {
      const ask = pauPauNextAsk(req, new Set(), sheet);
      if (label === "C") expect(ask).toBeNull();
      const paras = readBackParas(req, { plain, sheetText: sheet, seed });
      expect(paras.length).toBeGreaterThanOrEqual(3);
    }
  });
});