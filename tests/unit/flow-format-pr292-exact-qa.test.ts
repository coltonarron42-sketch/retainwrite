import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { unzipSync } from "fflate";
import { apaPublicationFromAssignment, bibliographyExportParts } from "@/lib/flow-checks/assignment-bibliography";
import {
  applyReadingsToSections,
  bibliographyLine,
  buildFlowFormattingResult,
  formattedExportPaper,
  mergeFormattingChoices,
  parseFlowFormattingResult,
} from "@/lib/flow-checks/formatting";
import { plansFromStudentSections } from "@/lib/coaching/namedSections";
import { assignmentSections } from "@/lib/stage1/assignment-sections";
import { backfillReadingsFromContext, isAssignmentPromptReading } from "@/lib/flow-checks/reading-backfill";
import { pdfCenteredX } from "@/lib/papers/pdf-times-metrics";
import { studentDocx, studentPdf } from "@/lib/papers/student-paper";
import { stripSummaryListMarker, summaryCardFacts } from "@/lib/stage1/summary-card";
import { readingsFromSourcesMessage } from "@/lib/stage1/source-capture";
import type { AssignmentRequirements } from "@/lib/assignment/schema";
import { emptyRequirements } from "@/lib/assignment/schema";

const fixtureRoot = join(process.cwd(), "tests/fixtures/qa-prod-cit128/sources");
const load = (name: string) => readFileSync(join(fixtureRoot, name), "utf8");

const readingsReplyA =
  'I read "Are Placebo-Controlled Studies Ethical in Psychiatric Research" by Eric Cadesky, 2001, McGill Journal of Medicine, https://mjm.mcgill.ca/article/view/764 and "The Ethical Use of Placebo Controls in Clinical Research: The Declaration of Helsinki" by T. J. La Vaque and T. Rossiter, 2001, https://pubmed.ncbi.nlm.nih.gov/11387859/';

const readingsReplyB =
  'I read "Civil Disobedience" by Henry David Thoreau, 1849, and "Letter from Birmingham Jail" by Martin Luther King Jr., 1963.';

const readingsReplyC =
  'I read "Gettysburg Address" by Abraham Lincoln, 1863, and "Gettysburg Address: Online Exhibition" by the Library of Congress, 1995.';

const cBraveSentence =
  "The speech says the brave soldiers had already made the field holy, far beyond what any words could add.";

const assignmentARefs = `
Cadesky, E. (2001). Are placebo-controlled studies ethical in psychiatric research? McGill Journal of Medicine, 6, 56-60. https://mjm.mcgill.ca/article/view/764
La Vaque, T. J., & Rossiter, T. (2001). The ethical use of placebo controls in clinical research: The Declaration of Helsinki. Applied Psychophysiology Biofeedback, 26, 23-37. https://pubmed.ncbi.nlm.nih.gov/11387859/
`;

const paperA = readingsFromSourcesMessage(readingsReplyA).map((r) => ({
  title: r.title!,
  author: r.author,
  year: r.year,
  url: r.url,
}));

const paperB = readingsFromSourcesMessage(readingsReplyB).map((r) => ({
  title: r.title!,
  author: r.author,
  year: r.year,
}));

const paperC = readingsFromSourcesMessage(readingsReplyC).map((r) => ({
  title: r.title!,
  author: r.author,
  year: r.year,
}));

const shamSentence =
  "If a proven treatment already exists, researchers should compare a new therapy against that treatment instead of against a sham.";

const decideSentence =
  "People should be able to decide for themselves whether to join a study that might give them a placebo, as long as they are fully informed.";

function pdfTextMatrix(pdf: Uint8Array): { x: number; y: number; text: string }[] {
  const raw = new TextDecoder("latin1").decode(pdf);
  const out: { x: number; y: number; text: string }[] = [];
  for (const m of raw.matchAll(/1 0 0 1 ([\d.]+) ([\d.]+) Tm \(([^)]*)\) Tj/g)) {
    out.push({ x: Number(m[1]), y: Number(m[2]), text: m[3]! });
  }
  return out;
}

function headerXml(docx: Uint8Array): string {
  const files = unzipSync(docx);
  return new TextDecoder().decode(files["word/header1.xml"] ?? new Uint8Array());
}

describe("PR292 exact QA inputs", () => {
  it("Stage 1 A/B/C card inputs from exact QA replies", () => {
    const sheetA =
      "Introduction. Body paragraphs. Conclusion. Reference list in APA. Running head on each page.";
    expect(
      assignmentSections({
        sheetText: sheetA,
        structuralRequirements: ["Introduction", "Body", "Conclusion", "Reference list in APA"],
      }).map((s) => s.title),
    ).toEqual(["Introduction", "Body", "Conclusion"]);
    expect(plansFromStudentSections(readingsReplyB)).toEqual([]);
    const req: AssignmentRequirements = {
      ...emptyRequirements(),
      topic: { value: "Gettysburg Address", confidence: 1, confirmed: true, source: "student_entered" },
      promptQuestion: {
        value: "- The historical context: What was the historical occasion for the speech?",
        confidence: 1,
        confirmed: true,
        source: "extracted",
      },
    };
    expect(summaryCardFacts(req).title).toBe("Gettysburg Address");
  });

  it("La Vaque APA reference uses only the journal after the full title", () => {
    const reading = paperA[1]!;
    const line = bibliographyLine(reading, "APA 7", { forExport: true, assignmentText: assignmentARefs }).line;
    expect(line).toContain("Applied Psychophysiology Biofeedback, 26, 23-37.");
    expect(line).not.toMatch(/Helsinki\. the Declaration/i);
    expect(line).not.toMatch(/Declaration of Helsinki\. the Declaration/i);
  });

  it("A APA reference export has no duplicated author lead", () => {
    const reading = paperA[0]!;
    const line = bibliographyLine(reading, "APA 7", { forExport: true, assignmentText: assignmentARefs }).line;
    expect(line).toContain("McGill Journal of Medicine, 6, 56-60.");
    expect(line).toContain("https://mjm.mcgill.ca/article/view/764");
    expect(line).not.toMatch(/\. E\. \(2001\)/);
    const pub = apaPublicationFromAssignment(assignmentARefs, reading);
    expect(pub).toBe("McGill Journal of Medicine, 6, 56-60.");
    const parts = bibliographyExportParts(reading, assignmentARefs);
    expect(parts.publication).toBe(pub);
    expect(line).not.toMatch(/\. E\. \(2001\)/);
  });

  it("backfill keeps exactly two C sources and ignores assignment option lines", () => {
    expect(isAssignmentPromptReading({ title: "Abraham Lincoln's Gettysburg Address", author: "Abraham Lincoln's Gettysburg Address" })).toBe(
      true,
    );
    const assignmentBlob = `
Choose one:
A) "Abraham Lincoln's Gettysburg Address" by Abraham Lincoln's Gettysburg Address, 1863
`;
    const out = backfillReadingsFromContext({
      readings: paperC,
      assignmentText: assignmentBlob,
      confirmTurns: [{ role: "student", text: readingsReplyC }],
    });
    expect(out).toHaveLength(2);
    const { drafts, inserted } = applyReadingsToSections({
      sections: [{ key: "body", title: "Body", status: "confirmed" }],
      drafts: { body: cBraveSentence },
      readings: out,
      citationStyle: "MLA 9",
      sourceTexts: new Map([
        [paperC[0]!.title, load("gettysburg_avalon.txt")],
        [paperC[1]!.title, load("gettysburg_loc.txt")],
      ]),
    });
    expect(drafts.body).toMatch(/\(Lincoln\)/);
    expect(drafts.body).not.toMatch(/\(Address\)/);
    expect(inserted[0]?.readingTitle).toBe("Gettysburg Address");
  });

  it("Stage 1 summary title strips list marker and prefers topic", () => {
    expect(stripSummaryListMarker("- The historical context: occasion")).toMatch(/^The historical context/);
    const req: AssignmentRequirements = {
      ...emptyRequirements(),
      topic: { value: "Lincoln's Gettysburg Address", confidence: 1, confirmed: true, source: "student_entered" },
      promptQuestion: {
        value: "- The historical context: What was the historical occasion for the speech?",
        confidence: 1,
        confirmed: true,
        source: "extracted",
      },
    };
    expect(summaryCardFacts(req).title).toBe("Lincoln's Gettysburg Address");
  });

  it("full A/B/C formatting with exact section keys intro, body, conclusion", () => {
    const a = buildFlowFormattingResult({
      title: "Position Paper #2",
      citationStyle: "APA 7",
      assignmentText: `${assignmentARefs}\nPosition Paper #2. Running head required.`,
      formattingRules: ["double-spaced", "running head"],
      sections: [
        { key: "intro", title: "Introduction", status: "confirmed" },
        { key: "body", title: "Body", status: "confirmed" },
        { key: "conclusion", title: "Conclusion", status: "confirmed" },
      ],
      drafts: {
        intro: "Placebo trials in depression research raise a hard question about fairness to patients.",
        body: `Cadesky also says that informed consent is how a patient's autonomy gets respected. ${decideSentence} ${shamSentence} The paper "The Ethical Use of Placebo Controls in Clinical Research: The Declaration of Helsinki" says placebo controls may remain acceptable when no effective treatment is available.`,
        conclusion:
          "Placebo trials in depression can be fair when people are informed and kept safe. Researchers just need to match the study design to the situation.",
      },
      readings: paperA,
      sourceTexts: new Map([
        [paperA[0]!.title, load("cadesky_2001_mjm.txt")],
        [paperA[1]!.title, load("la_vaque_2001.txt")],
      ]),
    });
    const b = buildFlowFormattingResult({
      title: "Civil Disobedience Essay",
      citationStyle: "MLA 9",
      course: "ENG 101",
      sections: [
        { key: "intro", title: "Introduction", status: "confirmed" },
        { key: "body", title: "Body", status: "confirmed" },
        { key: "conclusion", title: "Conclusion", status: "confirmed" },
      ],
      drafts: {
        intro: 'In "Civil Disobedience" Thoreau asks whether citizens should obey every law.',
        body: 'An unjust law is not really a law at all, and people have a moral duty to disobey it. A person should listen to conscience first and treat the government\'s rules second. King writes in "Letter from Birmingham Jail" that injustice anywhere is a threat to justice everywhere.',
        conclusion: "Both writers believed conscience can outweigh unjust laws.",
      },
      readings: paperB,
      sourceTexts: new Map([
        [paperB[0]!.title, load("thoreau_pg71.txt")],
        [paperB[1]!.title, load("king_letter_upenn.txt")],
      ]),
    });
    const c = buildFlowFormattingResult({
      title: "Gettysburg Address Analysis",
      citationStyle: "MLA 9",
      course: "HIST 101",
      sections: [
        { key: "intro", title: "Introduction", status: "confirmed" },
        { key: "body", title: "Body", status: "confirmed" },
        { key: "conclusion", title: "Conclusion", status: "confirmed" },
      ],
      drafts: {
        intro:
          "The Gettysburg Address is one of the most famous speeches in American history. It was short, but it explained what the Civil War was really about.",
        body: `${cBraveSentence} The Library of Congress exhibition "Gettysburg Address: Online Exhibition" says Lincoln spoke for only a few minutes.`,
        conclusion: "Lincoln's short speech still shapes how Americans remember the war.",
      },
      readings: paperC,
      sourceTexts: new Map([
        [paperC[0]!.title, load("gettysburg_avalon.txt")],
        [paperC[1]!.title, load("gettysburg_loc.txt")],
      ]),
    });

    expect(a.bibliography.length).toBeGreaterThanOrEqual(1);
    expect(a.bibliography.every((row) => !/\. E\. \(2001\)/.test(row.line))).toBe(true);
    const aText = a.paper.sections.map((s) => s.text).join(" ");
    expect(aText).not.toMatch(/sham\s*\(Cadesky/i);
    expect(a.uncertainCitations?.some((u) => u.sentence.includes("proven treatment"))).toBe(true);
    expect(b.paper.referenceTitle).toBe("Works Cited");
    const cBodyText = c.paper.sections.map((s) => s.text).join(" ");
    expect(cBodyText).toMatch(/far beyond what any words could add\s*\(Lincoln\)/);

    const docxA = unzipSync(studentDocx(a.paper));
    const documentXml = new TextDecoder().decode(docxA["word/document.xml"]!);
    expect(documentXml).not.toMatch(/RUNNING HEAD:/i);
    const hdr = headerXml(studentDocx(a.paper));
    expect(hdr).toMatch(/POSITION PAPER/i);
    expect(hdr).toMatch(/PAGE/i);

    const pdfA = studentPdf(a.paper);
    const pdfRaw = new TextDecoder("latin1").decode(pdfA);
    expect(pdfRaw).toMatch(/POSITION PAPER/i);
    const refsRowA = pdfTextMatrix(pdfA).find((row) => row.text === "References");
    expect(refsRowA?.x).toBeCloseTo(pdfCenteredX("References"), 0);
    expect(refsRowA!.x).not.toBe(156);
    expect(a.formatSummary?.some((row) => /running head top left/i.test(row))).toBe(true);

    const docxC = studentDocx(c.paper);
    const mlaHdr = headerXml(docxC);
    expect(mlaHdr).not.toMatch(/Gettysburg Address Analysis/);
    expect(mlaHdr).toMatch(/PAGE/i);

    const pdfC = studentPdf(c.paper);
    const matrixC = pdfTextMatrix(pdfC);
    expect(matrixC.some((row) => row.x === 108)).toBe(true);
    const titleC = c.paper.displayTitle ?? c.paper.title;
    const titleRowC = matrixC.find((row) => row.text === titleC);
    expect(titleRowC?.x).toBeCloseTo(pdfCenteredX(titleC), 0);
    const worksCitedRow = matrixC.find((row) => row.text === "Works Cited");
    expect(worksCitedRow?.x).toBeCloseTo(pdfCenteredX("Works Cited"), 0);

    const pageLineCount = (b.formatSummary ?? []).filter((row) =>
      /Page numbers in the Word header/i.test(row),
    ).length;
    expect(pageLineCount).toBe(1);

  // eslint-disable-next-line no-console
    console.log(
      JSON.stringify({
        proof: {
          refsA: a.bibliography.map((r) => r.line),
          refsB: b.bibliography.map((r) => r.line),
          refsC: c.bibliography.map((r) => r.line),
          citedA: a.insertedCitations,
          citedC: c.insertedCitations,
          bodyC: c.paper.sections.map((s) => s.text),
          formatSummaryA: a.formatSummary,
          formatSummaryB: b.formatSummary,
          formatSummaryC: c.formatSummary,
          pdfCenterTitleB: pdfTextMatrix(studentPdf(b.paper)).find(
            (row) => row.text === (b.paper.displayTitle ?? b.paper.title),
          )?.x,
          pdfCenterRefsA: refsRowA?.x,
          pdfCenterWorksCitedC: worksCitedRow?.x,
          headerA: hdr.replace(/\s+/g, " ").slice(0, 200),
        },
      }),
    );
  });

  it("student uncertain pick and MLA heading details survive confirm and export rebuild", () => {
    const base = buildFlowFormattingResult({
      title: "Civil Disobedience Essay",
      citationStyle: "MLA 9",
      course: "ENG 101",
      sections: [{ key: "body", title: "Body", status: "confirmed" }],
      drafts: {
        body: shamSentence,
      },
      readings: paperA,
      sourceTexts: new Map([
        [paperA[0]!.title, load("cadesky_2001_mjm.txt")],
        [paperA[1]!.title, load("la_vaque_2001.txt")],
      ]),
    });
    const merged = mergeFormattingChoices(base, {
      uncertainPicks: [{ sectionKey: "body", sentenceIndex: 0, readingTitle: paperA[1]!.title }],
      headingDetails: { studentName: "Jordan Lee", instructorName: "Prof. Quinn", due: "April 3, 2026" },
    });
    const withChoices = buildFlowFormattingResult({
      title: "Civil Disobedience Essay",
      citationStyle: "MLA 9",
      course: "ENG 101",
      sections: [{ key: "body", title: "Body", status: "confirmed" }],
      drafts: { body: shamSentence },
      readings: paperA,
      sourceTexts: new Map([
        [paperA[0]!.title, load("cadesky_2001_mjm.txt")],
        [paperA[1]!.title, load("la_vaque_2001.txt")],
      ]),
      citationOverrides: merged.citationOverrides,
      headingDetailPatches: merged.headingDetailPatches,
    });
    const stored = parseFlowFormattingResult(JSON.stringify(withChoices))!;
    const confirmReplay = mergeFormattingChoices(stored, {});
    const confirmed = buildFlowFormattingResult({
      title: "Civil Disobedience Essay",
      citationStyle: "MLA 9",
      course: "ENG 101",
      sections: [{ key: "body", title: "Body", status: "confirmed" }],
      drafts: { body: shamSentence },
      readings: paperA,
      sourceTexts: new Map([
        [paperA[0]!.title, load("cadesky_2001_mjm.txt")],
        [paperA[1]!.title, load("la_vaque_2001.txt")],
      ]),
      citationOverrides: confirmReplay.citationOverrides,
      headingDetailPatches: confirmReplay.headingDetailPatches,
    });
    const exportPaper = formattedExportPaper(stored, confirmed);
    expect(exportPaper.studentName).toBe("Jordan Lee");
    expect(exportPaper.instructorName).toBe("Prof. Quinn");
    expect(exportPaper.due).toBe("April 3, 2026");
    const bodyText = exportPaper.sections.map((s) => s.text).join(" ");
    expect(bodyText).toMatch(/La Vaque/);
    expect(confirmed.studentFormattingChoices?.headingDetails?.studentName).toBe("Jordan Lee");
  });
});