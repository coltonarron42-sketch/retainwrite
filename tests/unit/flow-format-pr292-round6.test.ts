import { execSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { unzipSync } from "fflate";
import { parseAssignmentFallback } from "@/lib/assignment/parse-fallback";
import { buildFlowFormattingResult } from "@/lib/flow-checks/formatting";
import { studentDocx, studentPdf } from "@/lib/papers/student-paper";
import { assignmentSections } from "@/lib/stage1/assignment-sections";
import { summaryCardFacts } from "@/lib/stage1/summary-card";
import { readingsFromSourcesMessage } from "@/lib/stage1/source-capture";

const fixtureRoot = join(process.cwd(), "tests/fixtures/qa-prod-cit128");
const assignmentASheet = readFileSync(join(fixtureRoot, "paste/assignment-a.txt"), "utf8");
const loadSource = (name: string) => readFileSync(join(fixtureRoot, "sources", name), "utf8");

const readingsReplyA =
  'I read "Are Placebo-Controlled Studies Ethical in Psychiatric Research" by Eric Cadesky, 2001, McGill Journal of Medicine, https://mjm.mcgill.ca/article/view/764 and "The Ethical Use of Placebo Controls in Clinical Research: The Declaration of Helsinki" by T. J. La Vaque and T. Rossiter, 2001, https://pubmed.ncbi.nlm.nih.gov/11387859/';

const readingsReplyB =
  'I read "Civil Disobedience" by Henry David Thoreau, 1849, and "Letter from Birmingham Jail" by Martin Luther King Jr., 1963.';

const readingsReplyC =
  'I read "Gettysburg Address" by Abraham Lincoln, 1863, and "Gettysburg Address: Online Exhibition" by the Library of Congress, 1995.';

const paperATitle = "Are Placebo Trials in Depression Treatment Studies Ethical";

function pdfTextMatrix(pdf: Uint8Array): { x: number; y: number; text: string }[] {
  const raw = new TextDecoder("latin1").decode(pdf);
  const out: { x: number; y: number; text: string }[] = [];
  for (const m of raw.matchAll(/1 0 0 1 ([\d.]+) ([\d.]+) Tm \(([^)]*)\) Tj/g)) {
    out.push({ x: Number(m[1]), y: Number(m[2]), text: m[3]! });
  }
  return out;
}

function headerClearance(pdf: Uint8Array, minLineGap: number): number {
  const rows = pdfTextMatrix(pdf);
  const headerY = Math.max(...rows.filter((r) => r.y >= 755).map((r) => r.y));
  const firstContentY = Math.max(...rows.filter((r) => r.y <= 720 && r.text.trim().length > 2).map((r) => r.y));
  const gap = headerY - firstContentY;
  expect(gap).toBeGreaterThanOrEqual(minLineGap);
  return gap;
}

describe("PR292 round 6", () => {
  it("QA assignment A paste matches production sheet markers", () => {
    expect(assignmentASheet.startsWith("PSYD33H3S - Current Topics in Clinical Psychology")).toBe(true);
    expect(assignmentASheet).toMatch(/excluding title page and reference list/i);
    const parsed = parseAssignmentFallback(assignmentASheet);
    const facts = summaryCardFacts(parsed, assignmentASheet);
    expect(facts.sections.map((s) => s.title)).not.toContain("reference list");
    expect(
      assignmentSections({ structuralRequirements: ["reference list"], sheetText: assignmentASheet }).map((s) => s.title),
    ).toEqual([]);
    expect(
      assignmentSections({
        structuralRequirements: ["excluding title page and reference list"],
        sheetText: assignmentASheet,
      }).map((s) => s.title),
    ).toEqual([]);
  });

  it("APA and MLA PDFs keep header baselines above the first content line", () => {
    const paperA = readingsFromSourcesMessage(readingsReplyA).map((r) => ({
      title: r.title!,
      author: r.author,
      year: r.year,
      url: r.url,
    }));
    const apa = buildFlowFormattingResult({
      title: paperATitle,
      citationStyle: "APA 7",
      assignmentText: assignmentASheet,
      formattingRules: ["double-spaced", "running head"],
      sections: [{ key: "intro", title: "Introduction", status: "confirmed" }],
      drafts: {
        intro: "Placebo trials in depression research raise a hard question about fairness to patients.",
      },
      readings: paperA,
      sourceTexts: new Map([
        [paperA[0]!.title, loadSource("cadesky_2001_mjm.txt")],
        [paperA[1]!.title, loadSource("la_vaque_2001.txt")],
      ]),
    });
    const apaPdf = studentPdf(apa.paper);
    expect(headerClearance(apaPdf, 24)).toBeGreaterThanOrEqual(24);
    const matrix = pdfTextMatrix(apaPdf);
    const running = matrix.find((row) => row.text === "ARE PLACEBO TRIALS IN DEPRESSION TREATMENT");
    expect(running?.y).toBeGreaterThanOrEqual(755);
    const titleRow = matrix.find((row) => row.text.startsWith("Paper #2:"));
    expect(running!.y - titleRow!.y).toBeGreaterThanOrEqual(24);

    const mla = buildFlowFormattingResult({
      title: "Civil Disobedience and Protest",
      citationStyle: "MLA 9",
      course: "ENG 1010",
      sections: [{ key: "body", title: "Body", status: "confirmed" }],
      drafts: { body: 'In "Civil Disobedience" Thoreau asks whether citizens should obey every law.' },
      readings: readingsFromSourcesMessage(readingsReplyB).map((r) => ({
        title: r.title!,
        author: r.author,
        year: r.year,
      })),
    });
    expect(headerClearance(studentPdf(mla.paper), 24)).toBeGreaterThanOrEqual(24);
  });

  it("writes proof PDF and docx plus per-page PNGs when WRITE_PROOF_ARTIFACTS=1", () => {
    if (process.env.WRITE_PROOF_ARTIFACTS !== "1") return;

    const paperA = readingsFromSourcesMessage(readingsReplyA).map((r) => ({
      title: r.title!,
      author: r.author,
      year: r.year,
      url: r.url,
    }));
    const paperC = readingsFromSourcesMessage(readingsReplyC).map((r) => ({
      title: r.title!,
      author: r.author,
      year: r.year,
    }));

    const a = buildFlowFormattingResult({
      title: paperATitle,
      citationStyle: "APA 7",
      assignmentText: assignmentASheet,
      formattingRules: ["double-spaced", "running head"],
      sections: [
        { key: "intro", title: "Introduction", status: "confirmed" },
        { key: "body", title: "Body", status: "confirmed" },
        { key: "conclusion", title: "Conclusion", status: "confirmed" },
      ],
      drafts: {
        intro: "Placebo trials in depression research raise a hard question about fairness to patients.",
        body: "Cadesky also says that informed consent is how a patient's autonomy gets respected.",
        conclusion: "Placebo trials in depression can be fair when people are informed and kept safe.",
      },
      readings: paperA,
      sourceTexts: new Map([
        [paperA[0]!.title, loadSource("cadesky_2001_mjm.txt")],
        [paperA[1]!.title, loadSource("la_vaque_2001.txt")],
      ]),
    });

    const b = buildFlowFormattingResult({
      title: "The Protest Movement",
      citationStyle: "MLA 9",
      course: "ENG 1010",
      sections: [
        { key: "intro", title: "Introduction", status: "confirmed" },
        { key: "body", title: "Body", status: "confirmed" },
        { key: "conclusion", title: "Conclusion", status: "confirmed" },
      ],
      drafts: {
        intro: "Henry David Thoreau and Martin Luther King Jr. both wrote about when a person should refuse to follow the law.",
        body: 'In "Civil Disobedience" Thoreau asks whether citizens should obey every law.',
        conclusion: "Thoreau and King both believed that conscience should come before obedience.",
      },
      readings: readingsFromSourcesMessage(readingsReplyB).map((r) => ({
        title: r.title!,
        author: r.author,
        year: r.year,
      })),
      sourceTexts: new Map([
        ["Civil Disobedience", loadSource("thoreau_pg71.txt")],
        ["Letter from Birmingham Jail", loadSource("king_letter_upenn.txt")],
      ]),
    });

    const c = buildFlowFormattingResult({
      title: "Gettysburg Address",
      citationStyle: "MLA 9",
      course: "English 103",
      sections: [
        { key: "intro", title: "Introduction", status: "confirmed" },
        { key: "body", title: "Body", status: "confirmed" },
        { key: "conclusion", title: "Conclusion", status: "confirmed" },
      ],
      drafts: {
        intro: "The Gettysburg Address is one of the most famous speeches in American history.",
        body: "The speech says the brave soldiers had already made the field holy, far beyond what any words could add.",
        conclusion: "That is why people still remember it today.",
      },
      readings: paperC,
      sourceTexts: new Map([
        [paperC[0]!.title, loadSource("gettysburg_avalon.txt")],
        [paperC[1]!.title, loadSource("gettysburg_loc.txt")],
      ]),
    });

    const dir = "/opt/cursor/artifacts";
    const exports: [string, Uint8Array][] = [
      ["pr292-r6-A-formatted.pdf", studentPdf(a.paper)],
      ["pr292-r6-A-formatted.docx", studentDocx(a.paper)],
      ["pr292-r6-B-formatted.pdf", studentPdf(b.paper)],
      ["pr292-r6-B-formatted.docx", studentDocx(b.paper)],
      ["pr292-r6-C-formatted.pdf", studentPdf(c.paper)],
      ["pr292-r6-C-formatted.docx", studentDocx(c.paper)],
    ];
    for (const [name, bytes] of exports) {
      writeFileSync(`${dir}/${name}`, bytes);
    }

    for (const letter of ["A", "B", "C"]) {
      const pdfPath = `${dir}/pr292-r6-${letter}-formatted.pdf`;
      const info = execSync(`pdfinfo "${pdfPath}"`, { encoding: "utf8" });
      const pages = Number(info.match(/Pages:\s+(\d+)/)?.[1] ?? 1);
      execSync(`pdftoppm -png -r 120 "${pdfPath}" "${dir}/pr292-r6-${letter}-p"`, { stdio: "ignore" });
      expect(pages).toBeGreaterThan(0);
    }

    for (const letter of ["A", "B", "C"]) {
      const docx = exports.find(([n]) => n === `pr292-r6-${letter}-formatted.docx`)?.[1];
      expect(docx).toBeDefined();
      const xml = new TextDecoder().decode(unzipSync(docx!)["word/document.xml"]!);
      expect(xml.length).toBeGreaterThan(200);
    }
  });
});