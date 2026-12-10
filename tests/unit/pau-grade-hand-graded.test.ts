import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { unzipSync } from "fflate";
import { buildHandGradedDocx } from "@/lib/pau-grade/hand-graded-docx";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildHandGradedPdf } from "@/lib/pau-grade/hand-graded-pdf";
import { buildHandGradedModel } from "@/lib/pau-grade/hand-graded-model";
import {
  blueInkIncompleteNote,
  PAU_GRADE_INK_BLUE,
  PAU_GRADE_INK_RED,
  pauGradeInkChoice,
} from "@/lib/pau-grade/hand-graded-ink";
import { PAU_GRADE_DELIVERABLE_KEY } from "@/lib/pau-grade/deliverable-types";
import type { PauGradeSnapshot } from "@/lib/pau-grade/types";
import { studentPaperFromSaved } from "@/lib/papers/student-paper";

const baseSnapshot = (): PauGradeSnapshot => ({
  v: 1,
  at: Date.now(),
  totalPercent: 82,
  reasoning: "Solid argument with clear examples.",
  basis: "rubric",
  letterGrade: "B+",
  openSectionTitles: [],
  sections: [
    {
      sectionKey: "intro",
      title: "Introduction",
      scorePercent: 80,
      note: "Clear thesis.",
      meetsBar: true,
    },
    {
      sectionKey: "body1",
      title: "Body",
      scorePercent: 85,
      note: "Good evidence.",
      meetsBar: true,
    },
  ],
  criteria: [
    {
      name: "Thesis",
      weight: 30,
      scorePercent: 80,
      works: "Claim is clear.",
      missing: "Tighten the hook.",
      where: "Introduction",
      why: "Reader sees the point early.",
      highlight: "strength",
      sectionKeys: ["intro"],
    },
    {
      name: "Evidence",
      weight: 70,
      scorePercent: 85,
      works: "Examples support the claim.",
      missing: "Add one more source tie-in.",
      where: "Body",
      why: "Shows research.",
      highlight: "biggest_opportunity",
      sectionKeys: ["body1"],
    },
  ],
  sectionTexts: {
    intro: "Schools should start later so teens can sleep.",
    body1: "Studies show attendance improves when start times move after eight.",
  },
});

function modelForOpen(open: string[]) {
  const snapshot = { ...baseSnapshot(), openSectionTitles: open };
  if (open.length) delete snapshot.letterGrade;
  const paper = studentPaperFromSaved({
    title: "Sleep and Schools",
    studentName: "Sam",
    course: "ENG 101",
    due: "Dec 10",
    citationStyle: "MLA",
    formattingRules: ["double-spaced", "Times New Roman 12 pt"],
    assignmentText: "Write about school start times.",
    sections: [
      { key: "intro", title: "Introduction", ideas: [], status: "confirmed" },
      { key: "body1", title: "Body", ideas: [], status: "confirmed" },
    ],
    drafts: snapshot.sectionTexts ?? {},
    studentSavedOnly: true,
  });
  return buildHandGradedModel({ snapshot, paper });
}

describe("Pau grade hand-graded PDF chunk 3", () => {
  it("chooses red ink when every section is complete", () => {
    const choice = pauGradeInkChoice([]);
    expect(choice.ink).toBe("red");
    expect(choice.color).toBe(PAU_GRADE_INK_RED);
    expect(choice.blueNote).toBeNull();
  });

  it("chooses blue ink with singular open-section note", () => {
    const choice = pauGradeInkChoice(["Conclusion"]);
    expect(choice.ink).toBe("blue");
    expect(choice.color).toBe(PAU_GRADE_INK_BLUE);
    expect(choice.blueNote).toBe(
      "Blue ink: this draft isn't complete yet. Still open: Conclusion.",
    );
    expect(blueInkIncompleteNote(["Conclusion"])).toBe(choice.blueNote);
  });

  it("chooses blue ink with plural open-section note", () => {
    const note = blueInkIncompleteNote(["Introduction", "Conclusion"]);
    expect(note).toBe(
      "Blue ink: this draft isn't complete yet. Still open: Introduction, Conclusion.",
    );
    const model = modelForOpen(["Introduction", "Conclusion"]);
    expect(model.ink.blueNote).toBe(note);
  });

  it("uses pdf-lib with full Nanum Pen Script (not hand-rolled PDF streams)", () => {
    const pkg = readFileSync("package.json", "utf8");
    expect(pkg).toContain("pdf-lib");
    expect(pkg).toContain("@pdf-lib/fontkit");
    expect(readFileSync("lib/pau-grade/hand-graded-pdf.ts", "utf8")).toContain("PDFDocument");
    expect(readFileSync("lib/pau-grade/hand-graded-pdf.ts", "utf8")).toContain("NanumPenScript-Regular.ttf");
  });

  it("hand-graded Word appendix opens with rubric and ink-colored text", () => {
    const model = modelForOpen([]);
    const paper = studentPaperFromSaved({
      title: "Sleep and Schools",
      studentName: "Sam",
      course: "ENG",
      due: "Dec 10",
      citationStyle: "MLA",
      formattingRules: ["double-spaced"],
      assignmentText: "Write.",
      sections: [
        { key: "intro", title: "Introduction", ideas: [], status: "confirmed" },
        { key: "body1", title: "Body", ideas: [], status: "confirmed" },
      ],
      drafts: baseSnapshot().sectionTexts ?? {},
      studentSavedOnly: true,
    });
    const docx = buildHandGradedDocx(paper, model);
    const xml = new TextDecoder().decode(unzipSync(docx)["word/document.xml"]!);
    expect(xml).toContain("Rubric summary");
    expect(xml).toContain("C62828");
    expect(xml).toContain("Solid argument");
  });

  it("retry deliverable route does not call grading", () => {
    const deliverable = readFileSync("app/api/papers/[paperId]/pau-grade/deliverable/route.ts", "utf8");
    const grade = readFileSync("app/api/papers/[paperId]/pau-grade/route.ts", "utf8");
    expect(deliverable).toContain("generatePauGradeDeliverable");
    expect(deliverable).not.toContain("runPauGrade");
    expect(deliverable).not.toContain("gradePaperHeuristic");
    expect(grade).toContain("generatePauGradeDeliverable");
  });

  it("clean submission export stays separate from hand-graded storage", () => {
    const exportRoute = readFileSync("app/api/papers/[paperId]/export/route.ts", "utf8");
    expect(exportRoute).not.toContain(PAU_GRADE_DELIVERABLE_KEY);
    expect(exportRoute).not.toContain("hand-export");
    expect(readFileSync("components/app/dashboard.tsx", "utf8")).toContain("HandGradedExportActions");
    expect(readFileSync("components/app/dashboard.tsx", "utf8")).not.toMatch(/ExportActions[\s\S]*withGrade/);
  });

  it("writes sample red and blue hand-graded PDFs to fixtures", async () => {
    const red = await buildHandGradedPdf(modelForOpen([]));
    const blue = await buildHandGradedPdf(modelForOpen(["Conclusion"]));
    expect(red[0]).toBe(0x25); // %
    expect(String.fromCharCode(red[1]!, red[2]!, red[3]!)).toBe("PDF");
    const dir = join(process.cwd(), "tests/fixtures/pau-grade-hand-graded");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "sample-red-ink.pdf"), red);
    writeFileSync(join(dir, "sample-blue-ink.pdf"), blue);
    expect(red.byteLength).toBeGreaterThan(500);
    expect(blue.byteLength).toBeGreaterThan(500);
    expect(readFileSync(join(dir, "sample-red-ink.pdf")).subarray(0, 4).toString()).toBe("%PDF");
  });

  it("sample PDFs extract readable ink text via poppler", async () => {
    const { execSync } = await import("node:child_process");
    const dir = join(process.cwd(), "tests/fixtures/pau-grade-hand-graded");
    for (const name of ["sample-red-ink.pdf", "sample-blue-ink.pdf"]) {
      const path = join(dir, name);
      const text = execSync(`pdftotext "${path}" -`, { encoding: "utf8" });
      expect(text).toMatch(/estimated grade, not official/i);
      expect(text).toMatch(/Rubric summary/i);
      expect(text).toMatch(/Feedback summary/i);
      expect(text).not.toMatch(/HI>B6/);
      const popplerErr = execSync(`pdftoppm -f 1 -l 1 "${path}" /tmp/pau-grade-ink 2>&1`, { encoding: "utf8" });
      expect(popplerErr).not.toMatch(/Syntax Error/i);
      expect(popplerErr).not.toMatch(/Bad FCHECK/i);
    }
  });
});