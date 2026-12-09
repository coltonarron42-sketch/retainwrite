import { describe, expect, it } from "vitest";
import { parseAssignmentFallback } from "@/lib/assignment/parse-fallback";
import { normalizeSourceUrl } from "@/lib/assignment/provided-sources";
import { numberedAssignmentOptions, paperTitleFromAssignmentSheet } from "@/lib/assignment/paper-title";
import { buildFlowSessionView, clientFormattingSummary } from "@/lib/flow-checks/session-view";
import { buildFlowFormattingResult } from "@/lib/flow-checks/formatting";
import { emptyFlowProgress } from "@/lib/flow-checks/progress";
import type { FlowAnalysis } from "@/lib/flow-checks/types";
import { emptyRequirements } from "@/lib/assignment/schema";
import { pdfCenteredWrapLines } from "@/lib/papers/pdf-times-metrics";
import {
  persistedSectionProseForSave,
  pickSafestSectionProse,
} from "@/lib/papers/section-sentence-save";
import { encodeSectionSentenceStore, sentenceStoreFromLegacyPlainText } from "@/lib/papers/sentence-records";
import { studentPdf } from "@/lib/papers/student-paper";
import { savedReadingsPhrase } from "@/lib/stage1/pau-pau";
import { summaryCardFacts } from "@/lib/stage1/summary-card";

const paperCAssignment = `Research one of the following famous persuasive moments and describe the circumstances - the historical situation, the issues at stake, the purpose of the argument - that make it so memorable.
1. Abraham Lincoln's Gettysburg Address (1863)`;

const intro1 = "The Gettysburg Address is one of the most famous speeches in American history.";
const intro2 = "It was short, but it explained what the Civil War was really about.";

describe("QA n=130 fixes", () => {
  it("sentenceCommit save does not drop an earlier intro sentence when client sends only the new line", () => {
    const store = sentenceStoreFromLegacyPlainText(intro1);
    const encoded = encodeSectionSentenceStore(store);
    const merged = persistedSectionProseForSave({
      existingStoreRaw: encoded,
      proseBeforeSave: intro1,
      fullPlainText: intro2,
      sentenceCommit: { text: intro2, sourceIdeaIds: [] },
    });
    expect(merged).toContain(intro1);
    expect(merged).toContain(intro2);
    expect(pickSafestSectionProse(intro1, intro2)).toBe(intro1);
  });

  it("picks numbered assignment option as paper title, not the whole prompt", () => {
    expect(numberedAssignmentOptions(paperCAssignment)).toEqual([
      "Abraham Lincoln's Gettysburg Address (1863)",
    ]);
    const title = paperTitleFromAssignmentSheet(paperCAssignment, paperCAssignment);
    expect(title).toBe("Abraham Lincoln's Gettysburg Address (1863)");
    const req = emptyRequirements();
    req.topic = { value: paperCAssignment, confidence: 0.9, confirmed: true, source: "extracted" };
    expect(summaryCardFacts(req, paperCAssignment).title).toBe("Abraham Lincoln's Gettysburg Address (1863)");
  });

  it("wraps long centered PDF titles within margins", () => {
    const long =
      "Research One Of The Following Famous Persuasive Moments And Describe The Circumstances That Make It Memorable";
    const lines = pdfCenteredWrapLines(long);
    expect(lines.length).toBeGreaterThan(1);
    const pdf = studentPdf({
      title: long,
      displayTitle: long,
      studentName: null,
      instructorName: null,
      course: null,
      due: null,
      citationStyle: "MLA 9",
      titlePage: false,
      runningHead: null,
      doubleSpaced: true,
      timesNewRoman: true,
      fontSizePt: 12,
      pageNumbers: true,
      mlaHeading: true,
      bodyFirstLineIndent: true,
      omitSectionHeadings: true,
      sections: [{ title: "Body", text: "Hello." }],
    });
    expect(Buffer.from(pdf).toString("latin1")).toContain("Tm");
  });

  it("does not treat Dr. Martin Luther in protest text as instructor", () => {
    const text =
      "Write about Dr. Martin Luther King's protests and Henry David Thoreau. MLA format. No instructor listed.";
    const req = parseAssignmentFallback(text);
    expect(req.instructor?.value ?? "").not.toMatch(/Martin Luther$/);
  });

  it("omits Blackboard as a stored source URL", () => {
    expect(normalizeSourceUrl("Blackboard")).toBeNull();
  });

  it("shows format summary once on the result screen (list only, not duplicated in message)", () => {
    const formatting = buildFlowFormattingResult({
      title: "Test",
      studentName: "QA Test Student",
      course: "ENGL 1010",
      due: "9 December 2026",
      citationStyle: "MLA 9",
      formattingRules: [],
      assignmentText: "",
      sections: [{ key: "body1", title: "Body", ideas: [], status: "confirmed" }],
      drafts: { body1: "One sentence." },
      readings: [],
    });
    const analysis: FlowAnalysis = { v: 1, flags: [], at: Date.now() };
    const progress = emptyFlowProgress();
    progress.formattingConfirmed = true;
    const view = buildFlowSessionView({
      analysis,
      progress,
      sentences: [],
      mode: "work",
      formatting,
    }) as { message?: string; formatting?: { formatSummary?: string[] } };
    expect(view.message).toBe("Formatted paper is ready to download.");
    expect(view.formatting?.formatSummary?.length).toBeGreaterThan(0);
    const summary = clientFormattingSummary(formatting);
    expect(summary.formatSummary.some((line) => /Word header and PDF/i.test(line))).toBe(true);
  });

  it("read-back lists saved sources with author and year", () => {
    const req = emptyRequirements();
    req.providedReadings = {
      value: [
        { title: "Civil Disobedience", author: "Henry David Thoreau", year: "1849", origin: "manual" },
        { title: "Letter from Birmingham Jail", author: "Martin Luther King Jr.", year: "1963", origin: "manual" },
      ],
      confidence: 1,
      confirmed: true,
      source: "student_entered",
    };
    const phrase = savedReadingsPhrase(req);
    expect(phrase).toMatch(/Thoreau/);
    expect(phrase).toMatch(/1849/);
    expect(phrase).toMatch(/1963/);
  });
});