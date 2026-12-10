import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { buildHandGradedDocx } from "@/lib/pau-grade/hand-graded-docx";
import { buildHandGradedPdf } from "@/lib/pau-grade/hand-graded-pdf";
import {
  buildHandGradedModel,
  exportRubricUsesHundredPointScale,
  rubricRowPoints,
  rubricTotalsFromRows,
} from "@/lib/pau-grade/hand-graded-model";
import { parseLetterGradeScale } from "@/lib/pau-grade/letter-scale";
import {
  blueInkIncompleteNote,
  PAU_GRADE_INK_BLUE,
  PAU_GRADE_INK_RED,
  pauGradeInkChoice,
} from "@/lib/pau-grade/hand-graded-ink";
import { PAU_GRADE_DELIVERABLE_KEY } from "@/lib/pau-grade/deliverable-types";
import type { PauGradeSnapshot } from "@/lib/pau-grade/types";
import { extractHandGradedPdfPages, extractHandGradedPdfText } from "@/lib/pau-grade/hand-graded-pdf-text";
import { studentPaperFromSaved } from "@/lib/papers/student-paper";
import {
  SAMPLE_BODY,
  SAMPLE_CONCLUSION,
  SAMPLE_INTRO,
} from "../fixtures/pau-grade-hand-graded/sample-paper-copy";

const baseSnapshot = (): PauGradeSnapshot => ({
  v: 1,
  at: Date.now(),
  totalPercent: 82,
  reasoning:
    "The paper argues clearly for later start times and supports the claim with study details and counterarguments.",
  basis: "rubric",
  letterGrade: "B+",
  openSectionTitles: [],
  sections: [
    {
      sectionKey: "intro",
      title: "Introduction",
      scorePercent: 80,
      note: "Clear thesis and context.",
      meetsBar: true,
    },
    {
      sectionKey: "body1",
      title: "Body",
      scorePercent: 85,
      note: "Strong evidence and rebuttal.",
      meetsBar: true,
    },
    {
      sectionKey: "end",
      title: "Conclusion",
      scorePercent: 78,
      note: "Call to action is specific.",
      meetsBar: true,
    },
  ],
  criteria: [
    {
      name: "Thesis and argument",
      weight: 30,
      scorePercent: 80,
      works: "Claim is clear from the opening.",
      missing: "Sharpen the hook sentence.",
      where: "Introduction",
      why: "Reader sees the position early.",
      highlight: "strength",
      sectionKeys: ["intro"],
    },
    {
      name: "Evidence",
      weight: 50,
      scorePercent: 85,
      works: "Minnesota study is explained well.",
      missing: "Add one more district example.",
      where: "Body",
      why: "Shows research depth.",
      highlight: "biggest_opportunity",
      sectionKeys: ["body1"],
    },
    {
      name: "Organization",
      weight: 20,
      scorePercent: 78,
      works: "Conclusion ties back to thesis.",
      missing: "Name one limitation of the study.",
      where: "Conclusion",
      why: "Closure is logical.",
      sectionKeys: ["end"],
    },
  ],
  sectionTexts: {
    intro: SAMPLE_INTRO,
    body1: SAMPLE_BODY,
    end: SAMPLE_CONCLUSION,
  },
});

const SAMPLE_SCALE = parseLetterGradeScale([
  "Grading scale: A: 90-100, B+: 80-89, B: 70-79, C: 60-69, F: 0-59",
]);

function modelForOpen(open: string[], letterScale: ReturnType<typeof parseLetterGradeScale> = SAMPLE_SCALE) {
  const snapshot = { ...baseSnapshot(), openSectionTitles: open };
  const sections = [
    { key: "intro", title: "Introduction", ideas: [], status: "confirmed" as const },
    { key: "body1", title: "Body", ideas: [], status: "confirmed" as const },
    { key: "end", title: "Conclusion", ideas: [], status: "confirmed" as const },
  ];
  if (open.includes("Conclusion")) {
    sections[2] = { ...sections[2]!, status: "confirmed" };
  }
  const paper = studentPaperFromSaved({
    title: "Sleep and Schools",
    studentName: "Maya Rivera",
    instructorName: "Prof. Chen",
    course: "ENG 101",
    due: "December 10, 2026",
    citationStyle: "MLA",
    formattingRules: ["double-spaced", "Times New Roman 12 pt"],
    assignmentText: "Write about school start times.",
    sections,
    drafts: snapshot.sectionTexts ?? {},
    studentSavedOnly: true,
  });
  return buildHandGradedModel({ snapshot, paper, letterScale });
}

async function pdfText(bytes: Uint8Array): Promise<string> {
  const text = await extractHandGradedPdfText(bytes);
  expect(text.length).toBeGreaterThan(80);
  return text;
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
    expect(readFileSync("lib/pau-grade/hand-graded-pdf.ts", "utf8")).not.toContain("drawCoverPage");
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
    expect(xml).toContain("The paper argues clearly");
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

  it("shows unit-weight rubrics on a 100-point scale instead of 0/1", () => {
    expect(rubricRowPoints(47, 1, true)).toEqual({ earned: 47, max: 100 });
    expect(rubricRowPoints(22, 1, true)).toEqual({ earned: 22, max: 100 });
    const snapshot: PauGradeSnapshot = {
      ...baseSnapshot(),
      totalPercent: 47,
      criteria: [
        {
          name: "Assignment fit",
          weight: 1,
          scorePercent: 47,
          works: "Claim is clear.",
          missing: "Add evidence.",
          where: "Introduction",
          why: "Reader sees the thesis.",
          sectionKeys: ["intro"],
        },
      ],
      sections: [
        {
          sectionKey: "intro",
          title: "Introduction",
          scorePercent: 47,
          note: "Needs evidence.",
          meetsBar: false,
        },
      ],
    };
    const paper = studentPaperFromSaved({
      title: "Late starts",
      studentName: "Sam",
      course: "ENG",
      due: "Dec",
      citationStyle: "MLA",
      formattingRules: [],
      assignmentText: "Write.",
      sections: [{ key: "intro", title: "Introduction", ideas: [], status: "confirmed" }],
      drafts: { intro: SAMPLE_INTRO },
      studentSavedOnly: true,
    });
    const model = buildHandGradedModel({ snapshot, paper, letterScale: null });
    expect(exportRubricUsesHundredPointScale(snapshot.criteria!)).toBe(true);
    expect(model.totalPercent).toBe(47);
    expect(model.rubricPointTotal).toEqual({ earned: 47, max: 100 });
    const docx = buildHandGradedDocx(paper, model);
    const xml = new TextDecoder().decode(unzipSync(docx)["word/document.xml"]!);
    expect(xml).toContain("Estimated score: 47%");
    expect(xml).not.toContain("Estimated score: 0%");
  });

  it("keeps export total on snapshot.percent even when rounded rows sum differently", () => {
    const model = modelForOpen([]);
    expect(exportRubricUsesHundredPointScale(model.rubricRows)).toBe(false);
    const totals = rubricTotalsFromRows(model.rubricRows);
    expect(totals.earned).not.toBe(model.rubricPointTotal.earned);
    expect(model.rubricPointTotal).toEqual({ earned: 82, max: totals.max });
    expect(model.totalPercent).toBe(82);
    expect(rubricRowPoints(80, 30, false)).toEqual({ earned: 24, max: 30 });
    expect(rubricRowPoints(1, 30, false)).toEqual({ earned: 1, max: 30 });
  });

  it("dedupes duplicate gutter notes per anchor on the PDF body pages", async () => {
    const repeated = "claim is clear from the opening. Sharpen the hook sentence.";
    const snapshot: PauGradeSnapshot = {
      ...baseSnapshot(),
      criteria: [
        {
          name: "Thesis",
          weight: 30,
          scorePercent: 80,
          works: "Claim is clear from the opening.",
          missing: "Sharpen the hook sentence.",
          where: "Introduction",
          why: "Reader sees the position early.",
          highlight: "strength",
          sectionKeys: ["intro"],
        },
        {
          name: "Thesis copy",
          weight: 20,
          scorePercent: 80,
          works: "Claim is clear from the opening.",
          missing: "Sharpen the hook sentence.",
          where: "Introduction",
          why: "Reader sees the position early.",
          sectionKeys: ["intro"],
        },
      ],
    };
    const paper = studentPaperFromSaved({
      title: "Sleep and Schools",
      studentName: "Maya Rivera",
      instructorName: "Prof. Chen",
      course: "ENG 101",
      due: "December 10, 2026",
      citationStyle: "MLA",
      formattingRules: [],
      assignmentText: "Write.",
      sections: [{ key: "intro", title: "Introduction", ideas: [], status: "confirmed" }],
      drafts: { intro: SAMPLE_INTRO },
      studentSavedOnly: true,
    });
    const model = buildHandGradedModel({ snapshot, paper, letterScale: null });
    const introNotes = model.sections
      .find((section) => section.title === "Introduction")
      ?.lines.map((line) => line.gutterNote)
      .filter(Boolean);
    expect(introNotes).toHaveLength(1);
    expect(introNotes![0]).toContain("Claim is clear");

    const pdf = await buildHandGradedPdf(model);
    const pages = await extractHandGradedPdfPages(pdf);
    const page1 = pages[0] ?? "";
    const matches = page1.match(/Sharpen the hook sentence/gi) ?? [];
    expect(matches.length).toBeLessThanOrEqual(1);
    const repeatedMatches = page1.match(new RegExp(repeated.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi")) ?? [];
    expect(repeatedMatches.length).toBeLessThanOrEqual(1);
  });

  it("derives the circled percent from snapshot.totalPercent", () => {
    const model = modelForOpen([]);
    const totals = rubricTotalsFromRows(model.rubricRows);
    expect(model.rubricPointTotal).toEqual({ earned: 82, max: totals.max });
    expect(model.totalPercent).toBe(82);
    expect(model.totalPercent).toBe(Math.round((model.rubricPointTotal.earned / model.rubricPointTotal.max) * 100));
    expect(model.letterGrade).toBe("B+");
    expect(model.rubricRows.reduce((sum, row) => sum + row.pointsEarned, 0)).toBe(totals.earned);
  });

  it("shows the letter for blue ink when the assignment has a scale", async () => {
    const model = modelForOpen(["Conclusion"]);
    expect(model.ink.ink).toBe("blue");
    expect(model.letterGrade).toBe("B+");
    const text = await pdfText(await buildHandGradedPdf(model));
    expect(text).toMatch(/B\+/);
    expect(text).toMatch(/Blue ink: this draft isn't complete yet/i);
  });

  it("omits the letter for red ink when the assignment has no scale", async () => {
    const model = modelForOpen([], null);
    expect(model.ink.ink).toBe("red");
    expect(model.letterGrade).toBeNull();
    const text = await pdfText(await buildHandGradedPdf(model));
    expect(text).not.toMatch(/B\+/);
    expect(text).toMatch(/82\/100/);
    expect(text).toMatch(/estimated grade, not official/i);
  });

  it("draws stars and smileys as vectors, not missing Nanum glyphs", () => {
    const source = readFileSync("lib/pau-grade/hand-graded-pdf.ts", "utf8");
    expect(source).toContain("drawStarMark");
    expect(source).toContain("drawSmileyMark");
    expect(source).toContain("drawWobblyEllipse");
    expect(source).toContain("drawCurvedArrow");
    expect(source).not.toContain("★");
    expect(source).not.toContain("☺");
  });

  it("writes sample PDFs and extracts readable text with pdfjs (no system pdftotext)", async () => {
    const red = await buildHandGradedPdf(modelForOpen([]));
    const blue = await buildHandGradedPdf(modelForOpen(["Conclusion"]));
    expect(String.fromCharCode(red[0]!, red[1]!, red[2]!, red[3]!)).toBe("%PDF");
    const dir = join(process.cwd(), "tests/fixtures/pau-grade-hand-graded");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "sample-red-ink.pdf"), red);
    writeFileSync(join(dir, "sample-blue-ink.pdf"), blue);
    expect(red.byteLength).toBeGreaterThan(8_000);
    expect(blue.byteLength).toBeGreaterThan(8_000);

    for (const [name, bytes] of [
      ["sample-red-ink.pdf", red],
      ["sample-blue-ink.pdf", blue],
    ] as const) {
      void name;
      const text = await pdfText(bytes);
      expect(text).toMatch(/estimated grade, not official/i);
      expect(text).toMatch(/adolescent/i);
      expect(text).toMatch(/sleep research/i);
      expect(text).toMatch(/Rubric summary|Professor Pau's Grade/i);
      expect(text).toMatch(/Feedback summary/i);
      expect(text).not.toMatch(/HI>B6/);
    }
    const redText = await pdfText(red);
    expect(redText).toMatch(/B\+/);
    expect(redText).toMatch(/\/100/);
    const blueText = await pdfText(blue);
    expect(blueText).toMatch(/Blue ink: this draft isn't complete yet/i);
    expect(readFileSync(join(dir, "sample-red-ink.pdf")).subarray(0, 4).toString()).toBe("%PDF");
  });
});