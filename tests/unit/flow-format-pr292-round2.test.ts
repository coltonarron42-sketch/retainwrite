import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { resolveReadingForSentence } from "@/lib/flow-checks/citation-claims";
import { applyReadingsToSections, bibliographyLine, buildFlowFormattingResult } from "@/lib/flow-checks/formatting";
import { backfillReadingsFromContext } from "@/lib/flow-checks/reading-backfill";
import { unzipSync } from "fflate";
import { studentDocx } from "@/lib/papers/student-paper";

const fixtureRoot = join(process.cwd(), "tests/fixtures/qa-prod-cit128/sources");
const loadSource = (name: string) => readFileSync(join(fixtureRoot, name), "utf8");

const assignmentARefs = `
Cadesky, E. (2001). Are placebo-controlled studies ethical in psychiatric research. McGill Journal of Medicine, 6, 56-60. https://mjm.mcgill.ca/article/view/764
La Vaque, T. J., & Rossiter, T. (2001). The ethical use of placebo controls in clinical research: The Declaration of Helsinki. Applied Psychophysiology Biofeedback, 26, 23-37. https://pubmed.ncbi.nlm.nih.gov/11387859/
`;

const paperA = [
  {
    title: "Are Placebo-Controlled Studies Ethical in Psychiatric Research",
    author: "Eric Cadesky",
    year: "2001",
    url: "https://mjm.mcgill.ca/article/view/764",
  },
  {
    title: "The Ethical Use of Placebo Controls in Clinical Research: The Declaration of Helsinki",
    author: "T. J. La Vaque and T. Rossiter",
    year: "2001",
    url: "https://pubmed.ncbi.nlm.nih.gov/11387859/",
  },
];

const paperC = [
  { title: "Gettysburg Address", author: "Abraham Lincoln", year: "1863" },
  { title: "Gettysburg Address: Online Exhibition", author: "the Library of Congress", year: "1995" },
];

const cMap = () =>
  new Map([
    [paperC[0]!.title, loadSource("gettysburg_avalon.txt")],
    [paperC[1]!.title, loadSource("gettysburg_loc.txt")],
  ]);

describe("PR292 round2 probe", () => {
  it("C hope sentence cites Lincoln", () => {
    const body =
      "The speech says the brave soldiers had already made the field holy with their courage. It ends with the hope that government of the people, by the people, for the people, shall not perish.";
    const first =
      "The speech says the brave soldiers had already made the field holy with their courage.";
    const resolved = resolveReadingForSentence({
      sentence: first,
      readings: paperC,
      sourceTexts: cMap(),
      carry: null,
      sentenceIndex: 0,
      sectionKey: "body1",
    });
    expect(resolved.reading?.author).toMatch(/Lincoln/i);
    const { drafts } = applyReadingsToSections({
      sections: [{ key: "body1", title: "Body", status: "confirmed" }],
      drafts: { body1: body },
      readings: paperC,
      citationStyle: "MLA 9",
      sourceTexts: cMap(),
    });
    expect(drafts.body1).toMatch(/for the people.*\(Lincoln\)/);
  });

  it("C exhibition in-text uses Library of Congress label when author known", () => {
    const body =
      'The Library of Congress exhibition "Gettysburg Address: Online Exhibition" says Lincoln spoke for only a few minutes.';
    const { drafts } = applyReadingsToSections({
      sections: [{ key: "body1", title: "Body", status: "confirmed" }],
      drafts: { body1: body },
      readings: paperC,
      citationStyle: "MLA 9",
      sourceTexts: cMap(),
    });
    expect(drafts.body1).toMatch(/\(Library of Congress\)/);
    expect(drafts.body1).not.toMatch(/\(\\"Gettysburg Address: Online Exhibition\\"\)/);
  });

  it("A APA export lists journals from assignment", () => {
    const result = buildFlowFormattingResult({
      title: "Position Paper #2",
      citationStyle: "APA 7",
      assignmentText: assignmentARefs,
      formattingRules: ["double-spaced", "running head"],
      sections: [{ key: "body1", title: "Body", status: "confirmed" }],
      drafts: { body1: "Cadesky also says that informed consent matters." },
      readings: paperA,
    });
    const cadesky = result.bibliography.find((row) => /Cadesky|Placebo-Controlled/i.test(row.line));
    expect(cadesky?.line).toMatch(/McGill Journal of Medicine, 6, 56-60/);
  });

  it("backfill does not substring-merge Gettysburg titles", () => {
    const msg =
      'I read "Gettysburg Address" by Abraham Lincoln, 1863, and "Gettysburg Address: Online Exhibition" by the Library of Congress, 1995.';
    const out = backfillReadingsFromContext({
      readings: [],
      confirmTurns: [{ role: "student", text: msg }],
    });
    expect(out).toHaveLength(2);
  });

  it("APA docx has header page number and RUNNING HEAD line", () => {
    const result = buildFlowFormattingResult({
      title: "Position Paper #2",
      studentName: "Alex",
      citationStyle: "APA 7",
      assignmentText: "Position Paper #2. Each page must have a Running head.",
      formattingRules: ["double-spaced"],
      sections: [{ key: "body1", title: "Body", status: "confirmed" }],
      drafts: { body1: "Body text here with enough length." },
      readings: paperA.slice(0, 1),
    });
    const xml = new TextDecoder().decode(unzipSync(studentDocx(result.paper))["word/document.xml"]!);
    expect(result.paper.runningHead).toBeTruthy();
    expect(xml).toMatch(/RUNNING HEAD/i);
  });

  it("B conscience sentence is uncertain without Thoreau carry on opinion wording", () => {
    const body =
      'In "Civil Disobedience" Thoreau asks whether citizens should obey every law. A person should listen to conscience first and treat the government\'s rules second.';
    const { drafts, uncertain } = applyReadingsToSections({
      sections: [{ key: "body1", title: "Body", status: "confirmed" }],
      drafts: { body1: body },
      readings: [
        { title: "Civil Disobedience", author: "Henry David Thoreau", year: "1849" },
        { title: "Letter from Birmingham Jail", author: "Martin Luther King Jr.", year: "1963" },
      ],
      citationStyle: "MLA 9",
      sourceTexts: new Map([[ "Civil Disobedience", loadSource("thoreau_pg71.txt") ]]),
    });
    expect(drafts.body1).toMatch(/\(Thoreau\)/);
    expect(drafts.body1).not.toMatch(/conscience first.*\(Thoreau\)/);
  });
});