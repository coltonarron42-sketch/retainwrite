import { execSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseAssignmentFallback } from "@/lib/assignment/parse-fallback";
import { extractedField, emptyRequirements } from "@/lib/assignment/schema";
import { buildFlowFormattingResult } from "@/lib/flow-checks/formatting";
import { pdfCenteredX } from "@/lib/papers/pdf-times-metrics";
import { studentPdf } from "@/lib/papers/student-paper";
import { assignmentSections, isFormatOnlyStructuralLabel, kindOfSection } from "@/lib/stage1/assignment-sections";
import { readingsFromSourcesMessage } from "@/lib/stage1/source-capture";
import { summaryCardFacts } from "@/lib/stage1/summary-card";

const readingsReplyB =
  'I read "Civil Disobedience" by Henry David Thoreau, 1849, and "Letter from Birmingham Jail" by Martin Luther King Jr., 1963.';
const readingsReplyC =
  'I read "Gettysburg Address" by Abraham Lincoln, 1863, and "Gettysburg Address: Online Exhibition" by the Library of Congress, 1995.';

const assignmentAPath = join(process.cwd(), "tests/fixtures/qa-prod-cit128/paste/assignment-a.txt");
const assignmentASheet = readFileSync(assignmentAPath, "utf8");

function pdfTextMatrix(pdf: Uint8Array): { x: number; y: number; text: string }[] {
  const raw = new TextDecoder("latin1").decode(pdf);
  const out: { x: number; y: number; text: string }[] = [];
  for (const m of raw.matchAll(/1 0 0 1 ([\d.]+) ([\d.]+) Tm \(([^)]*)\) Tj/g)) {
    out.push({ x: Number(m[1]), y: Number(m[2]), text: m[3]! });
  }
  return out;
}

describe("PR292 round 5", () => {
  it("writes proof PDF page renders when WRITE_PROOF_ARTIFACTS=1", () => {
    if (process.env.WRITE_PROOF_ARTIFACTS !== "1") return;
    const b = buildFlowFormattingResult({
      title: "Civil Disobedience Essay",
      citationStyle: "MLA 9",
      course: "ENG 101",
      sections: [{ key: "intro", title: "Introduction", status: "confirmed" }],
      drafts: { intro: 'In "Civil Disobedience" Thoreau asks whether citizens should obey every law.' },
      readings: [{ title: "Civil Disobedience", author: "Henry David Thoreau", year: "1849" }],
    });
    const a = buildFlowFormattingResult({
      title: "Position Paper #2",
      citationStyle: "APA 7",
      formattingRules: ["double-spaced", "running head"],
      assignmentText: "Position Paper #2. Running head required. References required.",
      sections: [{ key: "body", title: "Body", status: "confirmed" }],
      drafts: { body: "Placebo trials raise a hard question." },
      readings: [{ title: "Are Placebo-Controlled Studies Ethical in Psychiatric Research", author: "Eric Cadesky", year: "2001" }],
    });
    const dir = "/opt/cursor/artifacts";
    const paths = [
      ["pr292-proof-b.pdf", studentPdf(b.paper)],
      ["pr292-proof-a.pdf", studentPdf(a.paper)],
    ];
    for (const [name, bytes] of paths) {
      const full = `${dir}/${name}`;
      writeFileSync(full, bytes);
      const stem = full.replace(/\.pdf$/, "");
      execSync(`pdftoppm -png -r 120 -singlefile "${full}" "${stem}"`, { stdio: "ignore" });
    }
    const aPdf = `${dir}/pr292-proof-a.pdf`;
  const pages = execSync(`pdfinfo "${aPdf}"`, { encoding: "utf8" }).match(/Pages:\s+(\d+)/);
    const last = pages ? Number(pages[1]) : 2;
    execSync(`pdftoppm -png -r 120 -f ${last} -l ${last} "${aPdf}" "${dir}/pr292-proof-a-refs"`, {
      stdio: "ignore",
    });
  });
  it("treats format-only structural variants as non-sections", () => {
    for (const label of [
      "reference list",
      "APA reference list",
      "reference list (APA)",
      "reference list in APA 6th ed",
      "reference page",
      "title page and reference list",
      "excluding title page and reference list",
    ]) {
      expect(isFormatOnlyStructuralLabel(label), label).toBe(true);
      expect(kindOfSection(label), label).toBe("format");
    }
    expect(
      assignmentSections({
        structuralRequirements: ["Introduction", "Body", "Conclusion", "APA reference list"],
      }).map((s) => s.title),
    ).toEqual(["Introduction", "Body", "Conclusion"]);
    const req = emptyRequirements();
    req.structuralRequirements = extractedField(["reference list"], 0.9);
    expect(summaryCardFacts(req).sections).toEqual([]);
    req.structuralRequirements = extractedField(["APA reference list"], 0.9);
    expect(summaryCardFacts(req).sections).toEqual([]);
  });

  it("Stage 1 A card sections from the QA assignment paste fixture", () => {
    expect(assignmentASheet.startsWith("PSYD33H3S - Current Topics in Clinical Psychology")).toBe(true);
    expect(assignmentASheet).toMatch(/excluding title page and reference list/i);
    const parsed = parseAssignmentFallback(assignmentASheet);
    const facts = summaryCardFacts(parsed, assignmentASheet);
    expect(facts.sections.map((s) => s.title)).not.toContain("reference list");
    expect(
      assignmentSections({
        structuralRequirements: ["reference list"],
        sheetText: assignmentASheet,
      }).map((s) => s.title),
    ).toEqual([]);
  });

  it("PDF centers MLA title and reference headings using font metrics", () => {
    const result = buildFlowFormattingResult({
      title: "Civil Disobedience Essay",
      citationStyle: "MLA 9",
      course: "ENG 101",
      sections: [{ key: "intro", title: "Introduction", status: "confirmed" }],
      drafts: { intro: 'In "Civil Disobedience" Thoreau asks whether citizens should obey every law.' },
      readings: [{ title: "Civil Disobedience", author: "Henry David Thoreau", year: "1849" }],
    });
    expect(result.paper.mlaHeading).toBe(true);
    const pdf = studentPdf(result.paper);
    const title = result.paper.displayTitle ?? result.paper.title;
    const titleRow = pdfTextMatrix(pdf).find((row) => row.text === title);
    expect(titleRow).toBeDefined();
    expect(titleRow!.x).toBeCloseTo(pdfCenteredX(title), 0);
    expect(titleRow!.x).toBeGreaterThan(200);
    expect(titleRow!.x).not.toBe(156);
  });

  it("Stage 1 B and C card sections and sources from exact QA replies", () => {
    const parsedB = emptyRequirements();
    parsedB.providedReadings = extractedField(
      readingsFromSourcesMessage(readingsReplyB).map((r) => ({
        title: r.title,
        author: r.author,
        year: r.year,
      })),
      0.9,
    );
    const bSources = summaryCardFacts(parsedB).sources;
    expect(bSources).toHaveLength(2);
    expect(bSources[0]?.author).toMatch(/Thoreau/i);
    expect(bSources[1]?.year).toBe("1963");

    const reqC = emptyRequirements();
    reqC.topic = { value: "Gettysburg Address", confidence: 1, confirmed: true, source: "student_entered" };
    reqC.providedReadings = extractedField(
      readingsFromSourcesMessage(readingsReplyC).map((r) => ({
        title: r.title,
        author: r.author,
        year: r.year,
      })),
      0.9,
    );
    expect(summaryCardFacts(reqC).title).toBe("Gettysburg Address");
    expect(summaryCardFacts(reqC).sections).toEqual([]);
  });

  it("lists Word page numbers once in the format summary for MLA papers", () => {
    const mla = buildFlowFormattingResult({
      title: "Gettysburg Address Analysis",
      citationStyle: "MLA 9",
      course: "HIST 101",
      sections: [{ key: "body", title: "Body", status: "confirmed" }],
      drafts: { body: "The speech was short." },
      readings: [{ title: "Gettysburg Address", author: "Abraham Lincoln", year: "1863" }],
    });
    const pageLines = (mla.formatSummary ?? []).filter((row) => /Page numbers in the Word header/i.test(row));
    expect(pageLines).toHaveLength(1);
  });
});