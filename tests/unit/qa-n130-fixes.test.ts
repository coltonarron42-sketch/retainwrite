import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { exportPaperTitle, paperTitleFromAssignmentSheet } from "@/lib/assignment/paper-title";
import {
  headingInstructorForFormatting,
  instructorEmbeddedInSubject,
  requirementsWithTrustedInstructor,
  trustedInstructorName,
} from "@/lib/assignment/instructor";
import { clientFormattingSummary } from "@/lib/flow-checks/session-view";
import { emptyRequirements } from "@/lib/assignment/schema";
import { buildFlowFormattingResult } from "@/lib/flow-checks/formatting";
import {
  incomingDroppedPriorSentences,
  persistedSectionProseForSave,
} from "@/lib/papers/section-sentence-save";
import { encodeSectionSentenceStore, sentenceStoreFromLegacyPlainText } from "@/lib/papers/sentence-records";
import { studentDocx, studentPdf } from "@/lib/papers/student-paper";
import {
  nonSectionMustInclude,
  readBackParas,
  readbackMustIncludeItem,
} from "@/lib/stage1/pau-pau";

const paperCAssignment = `Research one of the following famous persuasive moments and describe the circumstances - the historical situation, the issues at stake, the purpose of the argument - that make it so memorable.
1. Abraham Lincoln's Gettysburg Address (1863)`;

const paperBPrompt = `Write about Dr. Martin Luther King's protests and Henry David Thoreau's Civil Disobedience. MLA format.`;

const intro1 = "The Gettysburg Address is one of the most famous speeches in American history.";
const intro2 = "It was short, but it explained what the Civil War was really about.";

const qaAMustInclude = [
  "Are placebo-controlled studies ethical in psychiatric research?",
  "Cruel and unusual treatment",
  "A Comment on La Vaque and Rossiter",
  "title page with the paper number and title",
];

const qaBMustInclude = [
  "Letter from Birmingham Jail",
  "Civil Disobedience",
  "s protests and Henry David Thoreau",
  "Explain how Thoreau's essay was an early influence on the tactics of Dr. King and other renowned protesters",
];

describe("QA n=130 review fixes", () => {
  it("sentenceCommit merge appends when client sends only the new sentence", () => {
    const encoded = encodeSectionSentenceStore(sentenceStoreFromLegacyPlainText(intro1));
    const merged = persistedSectionProseForSave({
      existingStoreRaw: encoded,
      proseBeforeSave: intro1,
      fullPlainText: intro2,
      sentenceCommit: { text: intro2, sourceIdeaIds: [] },
    });
    expect(merged).toContain(intro1);
    expect(merged).toContain(intro2);
  });

  it("full section save without sentenceCommit stores shortened prose", () => {
    const encoded = encodeSectionSentenceStore(
      sentenceStoreFromLegacyPlainText(`${intro1} ${intro2}`),
    );
    const shortened = intro1;
    const out = persistedSectionProseForSave({
      existingStoreRaw: encoded,
      proseBeforeSave: `${intro1} ${intro2}`,
      fullPlainText: shortened,
    });
    expect(out).toBe(shortened);
    expect(out).not.toContain(intro2);
  });

  it("stale autosave after flow-checks edit does not restore longer prose", () => {
    const fixed = `${intro1} It was short.`;
    const encoded = encodeSectionSentenceStore(sentenceStoreFromLegacyPlainText(fixed));
    expect(incomingDroppedPriorSentences(fixed, `${intro1} ${intro2}`)).toBe(true);
    const out = persistedSectionProseForSave({
      existingStoreRaw: encoded,
      proseBeforeSave: fixed,
      fullPlainText: `${intro1} ${intro2}`,
    });
    expect(out).toBe(`${intro1} ${intro2}`);
  });

  it("C replay keeps Professor Lee; B replay drops Dr. Martin Luther; panel keeps Prof. Garcia", () => {
    const extracted = "Dr. Martin Luther";
    expect(
      headingInstructorForFormatting({
        sheetText: paperBPrompt,
        extractedInstructor: extracted,
        studentInstructor: "Professor Lee",
      }),
    ).toBe("Professor Lee");
    expect(
      headingInstructorForFormatting({
        sheetText: paperBPrompt,
        extractedInstructor: extracted,
        studentInstructor: "Dr. Martin Luther",
      }),
    ).toBeUndefined();
    expect(
      headingInstructorForFormatting({
        sheetText: paperBPrompt,
        extractedInstructor: extracted,
        studentInstructor: "Prof. Garcia",
      }),
    ).toBe("Prof. Garcia");

    const bResult = buildFlowFormattingResult({
      title: "Protest paper",
      studentName: "QA Test Student",
      instructorName: null,
      course: "ENGL 1010",
      due: "9 December 2026",
      citationStyle: "MLA 9",
      assignmentText: paperBPrompt,
      sections: [{ key: "body1", title: "Body", ideas: [], status: "confirmed" }],
      drafts: { body1: "Text." },
      readings: [],
      headingDetailPatches: {
        studentName: "QA Test Student",
        instructorName: headingInstructorForFormatting({
          sheetText: paperBPrompt,
          extractedInstructor: extracted,
          studentInstructor: "Dr. Martin Luther",
        }),
      },
    });
    expect(bResult.paper.instructorName).toBeNull();
    const bView = clientFormattingSummary(bResult);
    expect(bView.mlaHeadingGaps?.instructor).toBe(true);
    expect(bView.headingDetails?.studentName).toBe("QA Test Student");
    expect(bView.headingDetails?.due).toMatch(/December/);

    const cResult = buildFlowFormattingResult({
      title: "Abraham Lincoln's Gettysburg Address (1863)",
      studentName: "QA Test Student",
      instructorName: null,
      course: "HIST 101",
      due: "9 December 2026",
      citationStyle: "MLA 9",
      assignmentText: paperCAssignment,
      sections: [{ key: "intro", title: "Intro", ideas: [], status: "confirmed" }],
      drafts: { intro: intro1 },
      readings: [],
      headingDetailPatches: {
        instructorName: headingInstructorForFormatting({
          sheetText: paperCAssignment,
          extractedInstructor: null,
          studentInstructor: "Professor Lee",
        }),
      },
    });
    expect(cResult.paper.instructorName).toBe("Professor Lee");
    expect(clientFormattingSummary(cResult).headingDetails?.instructorName).toBe("Professor Lee");
  });

  it("drops Dr. Martin Luther as instructor when embedded in subject text", () => {
    expect(instructorEmbeddedInSubject(paperBPrompt, "Dr. Martin Luther")).toBe(true);
    expect(trustedInstructorName(paperBPrompt, "Dr. Martin Luther")).toBeNull();
    const req = emptyRequirements();
    req.instructor = { value: "Dr. Martin Luther", confidence: 0.9, confirmed: false, source: "extracted" };
    const cleaned = requirementsWithTrustedInstructor(req, paperBPrompt);
    expect(cleaned.instructor?.value).toBeUndefined();
  });

  it("export title uses numbered option, not stored prompt", () => {
    const storedPrompt = paperCAssignment.replace(/\n/g, " ");
    const title = exportPaperTitle({
      storedTitle: storedPrompt,
      assignmentSheet: paperCAssignment,
      topicValue: storedPrompt,
      topicSource: "extracted",
    });
    expect(title).toBe("Abraham Lincoln's Gettysburg Address (1863)");
    expect(paperTitleFromAssignmentSheet("1. Essay length is restricted to 750 words.", "")).not.toBe(
      "Essay Length Is Restricted To 750 Words",
    );
  });

  it("filters QA A/B mustInclude for plain read-back", () => {
    for (const item of qaAMustInclude) {
      if (/title page/i.test(item)) expect(readbackMustIncludeItem(item)).toBe(false);
    }
    const aStrong = nonSectionMustInclude(qaAMustInclude, []);
    expect(aStrong.some((x) => /title page/i.test(x))).toBe(false);
    expect(aStrong.some((x) => /La Vaque/i.test(x))).toBe(true);

    const bStrong = nonSectionMustInclude(qaBMustInclude, []);
    expect(bStrong).toEqual(expect.arrayContaining(["Letter from Birmingham Jail", "Civil Disobedience"]));
    expect(bStrong.some((x) => /^s protests/i.test(x))).toBe(false);
    expect(bStrong.some((x) => /^Explain how/i.test(x))).toBe(false);
  });

  it("plain read-back uses stored due Feb. 11, not Feb.", () => {
    const req = emptyRequirements();
    req.course = {
      value: "PSYD33H3S - Current Topics in Clinical Psychology",
      confidence: 1,
      confirmed: true,
      source: "extracted",
    };
    req.dueDate = { value: "Feb. 11", confidence: 1, confirmed: true, source: "extracted" };
    const paras = readBackParas(req, {
      plain: { ask: "Write about placebo ethics.", mustInclude: qaAMustInclude, graded: [] },
      sheetText: "PSYD33H3S - Current Topics in Clinical Psychology. Due Feb. 11.",
    });
    const tail = paras.at(-1) ?? "";
    expect(tail).toMatch(/Feb\. 11/);
    expect(tail).not.toMatch(/It's due Feb\.\s+You/);
  });

  it("writes proof exports when WRITE_PROOF_ARTIFACTS=1", () => {
    if (process.env.WRITE_PROOF_ARTIFACTS !== "1") return;
    const outDir = "/opt/cursor/artifacts/qa-n130-review";
    mkdirSync(outDir, { recursive: true });
    const cTitle = exportPaperTitle({
      storedTitle: paperCAssignment,
      assignmentSheet: paperCAssignment,
      topicValue: paperCAssignment,
      topicSource: "extracted",
    });
    const cPaper = buildFlowFormattingResult({
      title: cTitle,
      studentName: "QA Test Student",
      course: "HIST 101",
      due: "9 December 2026",
      citationStyle: "MLA 9",
      assignmentText: paperCAssignment,
      sections: [{ key: "intro", title: "Intro", ideas: [], status: "confirmed" }],
      drafts: { intro: `${intro1} ${intro2}` },
      readings: [
        { title: "Gettysburg Address", author: "Abraham Lincoln", year: "1863" },
        { title: "Gettysburg Address: Online Exhibition", author: "Library of Congress", year: "1995" },
      ],
    }).paper;
    writeFileSync(join(outDir, "c.pdf"), studentPdf(cPaper));
    writeFileSync(join(outDir, "c.docx"), studentDocx(cPaper));
    const bPaper = buildFlowFormattingResult({
      title: "Civil Disobedience and Protest",
      studentName: "QA Test Student",
      instructorName: trustedInstructorName(paperBPrompt, "Dr. Martin Luther"),
      course: "ENGL 1010 Composition",
      due: "9 December 2026",
      citationStyle: "MLA 9",
      assignmentText: paperBPrompt,
      sections: [{ key: "body1", title: "Body", ideas: [], status: "confirmed" }],
      drafts: { body1: "Henry David Thoreau wrote Civil Disobedience. Martin Luther King Jr. wrote from jail." },
      readings: [],
    }).paper;
    expect(bPaper.instructorName).toBeNull();
    writeFileSync(join(outDir, "b.pdf"), studentPdf(bPaper));
    const xml = new TextDecoder().decode(studentDocx(bPaper));
    expect(xml).not.toMatch(/Dr\. Martin Luther/);
    mkdirSync(dirname(outDir), { recursive: true });
  });
});