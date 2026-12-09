import { readFileSync } from "node:fs";
import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { bibliographyAuthorDisplay } from "@/lib/flow-checks/assignment-bibliography";
import { applyReadingsToSections, bibliographyLine, buildFlowFormattingResult } from "@/lib/flow-checks/formatting";
import { mergeProvidedReadings, titlesOverlap } from "@/lib/stage1/reading-merge";
import { assignmentSections, displaySectionLabel, kindOfSection } from "@/lib/stage1/assignment-sections";
import { plansFromStudentSections } from "@/lib/coaching/namedSections";
import { readingsFromSourcesMessage } from "@/lib/stage1/source-capture";
import { studentDocx, studentPdf } from "@/lib/papers/student-paper";

const paperAReadings = [
  {
    title: "Are Placebo-Controlled Studies Ethical in Psychiatric Research",
    author: "Eric Cadesky",
    year: "2001",
    notes: "McGill Journal of Medicine",
    url: "https://mjm.mcgill.ca/article/view/764",
  },
  {
    title:
      "La Vaque, T.J., & Rossiter, T. (2001). The ethical use of placebo controls in clinical research: The Declaration of Helsinki",
    author: "T. J. La Vaque and T. Rossiter",
    year: "2001",
    url: "https://pubmed.ncbi.nlm.nih.gov/11387859/",
  },
];

const assignmentARefs = `
Cadesky, E. (2001). Are placebo-controlled studies ethical in psychiatric research. McGill Journal of Medicine, 6, 56-60.
La Vaque, T. J., & Rossiter, T. (2001). The ethical use of placebo controls in clinical research: The Declaration of Helsinki. Applied Psychophysiology Biofeedback, 26, 23-37.
`;

const paperCReadings = [
  { title: "Gettysburg Address", author: "Abraham Lincoln", year: "1863" },
  {
    title: "Gettysburg Address: Online Exhibition",
    author: "the Library of Congress",
    year: "1995",
  },
];

describe("cit129 merge and Stage 1", () => {
  it("does not treat a shorter title inside a longer title as the same source", () => {
    expect(titlesOverlap("Gettysburg Address", "Gettysburg Address: Online Exhibition")).toBe(false);
    const merged = mergeProvidedReadings([], paperCReadings);
    expect(merged).toHaveLength(2);
  });

  it("treats reference list as format-only, not an essay section", () => {
    expect(kindOfSection("APA reference list")).toBe("format");
    expect(kindOfSection("reference list (APA)")).toBe("format");
    expect(kindOfSection("reference list in APA")).toBe("format");
    const sections = assignmentSections({
      sheetText: "Intro. Body. Conclusion. Reference list in APA.",
      structuralRequirements: ["Intro", "Body", "Conclusion", "Reference list"],
    });
    expect(sections.map((s) => s.title)).not.toContain("Reference list in APA");
  });

  it("strips leading the only for organization authors", () => {
    expect(bibliographyAuthorDisplay("the Library of Congress")).toBe("Library of Congress");
    expect(bibliographyAuthorDisplay("The New Yorker")).toBe("The New Yorker");
  });

  it("strips list markers from section card titles", () => {
    expect(displaySectionLabel("- The historical context: What was the occasion")).toMatch(/^The historical context/);
  });

  it("parses B readings reply as sources, not sections", () => {
    const msg =
      'I read "Civil Disobedience" by Henry David Thoreau, 1849, and "Letter from Birmingham Jail" by Martin Luther King Jr., 1963.';
    const captured = readingsFromSourcesMessage(msg);
    expect(captured.length).toBe(2);
    expect(captured[0]?.author).toMatch(/Thoreau/i);
    expect(captured[1]?.year).toBe("1963");
    expect(plansFromStudentSections(msg)).toEqual([]);
  });
});

describe("cit129 citations A", () => {
  const cadeskyBody = readFileSync("tests/fixtures/qa-prod-cit128/sources/cadesky_2001_mjm.txt", "utf8");
  const decideSentence =
    "People should be able to decide for themselves whether to join a study that might give them a placebo, as long as they are fully informed.";

  it("cites or flags the decide-for-themselves paraphrase", () => {
    const { drafts, inserted, uncertain } = applyReadingsToSections({
      sections: [{ key: "body1", title: "Body", status: "confirmed" }],
      drafts: { body1: decideSentence },
      readings: paperAReadings.slice(0, 1),
      citationStyle: "APA 7",
      sourceTexts: new Map([[paperAReadings[0]!.title, cadeskyBody]]),
    });
    const cited = /\(Cadesky, 2001\)/.test(drafts.body1);
    const flagged = (uncertain ?? []).some((u) => u.sentence.includes("decide for themselves"));
    expect(cited || flagged).toBe(true);
    expect(inserted.length + (uncertain?.length ?? 0)).toBeGreaterThan(0);
  });

  it("does not cite A conclusion opinion", () => {
    const { drafts } = applyReadingsToSections({
      sections: [{ key: "conclusion", title: "Conclusion", status: "confirmed" }],
      drafts: {
        conclusion: "Placebo trials in depression can be fair when people are informed and kept safe.",
      },
      readings: paperAReadings,
      citationStyle: "APA 7",
      sourceTexts: new Map([
        [paperAReadings[0]!.title, cadeskyBody],
        [paperAReadings[1]!.title, "placebo controls declaration helsinki"],
      ]),
    });
    expect(drafts.conclusion).not.toMatch(/\(Cadesky|\(La Vaque/);
  });
});

describe("cit129 bibliography and export", () => {
  it("prints APA journal lines from the assignment and drops duplicate author lead", () => {
    const line = bibliographyLine(paperAReadings[1]!, "APA 7", {
      forExport: true,
      assignmentText: assignmentARefs,
    });
    expect(line.line).not.toMatch(/La Vaque.*La Vaque/);
    expect(line.line).toMatch(/Applied Psychophysiology Biofeedback, 26, 23-37/);
  });

  it("omits non-http urls such as Blackboard", () => {
    const line = bibliographyLine(
      {
        title: "Civil Disobedience",
        author: "Henry David Thoreau",
        year: "1849",
        url: "Blackboard",
      },
      "MLA 9",
      { forExport: true },
    );
    expect(line.line).not.toMatch(/Blackboard/);
  });

  it("capitalizes Library of Congress in Works Cited", () => {
    const line = bibliographyLine(paperCReadings[1]!, "MLA 9", { forExport: true });
    expect(line.line).toMatch(/Library of Congress/);
    expect(line.line).not.toMatch(/the Library of Congress/);
  });

  it("uses references page break, hanging indent, MLA title without bold, and PDF page numbers", () => {
    const body = paperCReadings
      .map((r, i) => (i === 0 ? "The speech says the field was made holy." : ""))
      .filter(Boolean)
      .join(" ");
    const result = buildFlowFormattingResult({
      title: "Gettysburg Address Analysis",
      studentName: "Alex Student",
      instructorName: "Dr. Lee",
      course: "HIST 101",
      due: "1 December 2026",
      citationStyle: "MLA 9",
      assignmentText: "Include a Works Cited page.",
      sections: [{ key: "body1", title: "Body", status: "confirmed" }],
      drafts: { body1: body },
      readings: paperCReadings,
    });
    const zip = unzipSync(studentDocx(result.paper));
    const xml = new TextDecoder().decode(zip["word/document.xml"]!);
    expect(xml).toContain("w:pageBreakBefore");
    expect(xml).toContain("w:hanging");
    expect(xml).toContain("Dr. Lee");
    const titleIdx = xml.indexOf("Gettysburg Address Analysis");
    const titleChunk = xml.slice(Math.max(0, titleIdx - 120), titleIdx + 40);
    expect(titleChunk).not.toContain("<w:b/>");

    const pdf = new TextDecoder().decode(studentPdf(result.paper));
    expect(pdf).toMatch(/1 0 0 1 520.*Tm \(1\)/);
  });
});