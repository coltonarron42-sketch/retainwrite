import { describe, expect, it } from "vitest";
import { parseAssignmentCorpus } from "@/lib/assignment/parse";
import { isFormatOrLengthLine } from "@/lib/assignment/parse";
import { isPlaceholderTopic, parseAssignmentFallback } from "@/lib/assignment/parse-fallback";
import { pauPauNextAsk } from "@/lib/stage1/pau-pau";

const QA_TXT = `English 101 - Argument Essay
Prompt: Should high schools start later in the morning? Write a 3-page argumentative essay (MLA format, 12 pt Times New Roman, double-spaced) taking a clear position on this question. Use at least three credible sources, including one peer-reviewed study. Address at least one counterargument.
Rubric: Thesis (25 pts), Evidence and sources (30 pts), Counterargument (20 pts), Organization (15 pts), Grammar and MLA format (10 pts).
Sections: Introduction with thesis; Body paragraphs with evidence; Counterargument and rebuttal; Conclusion.
Due: December 5.`;

describe("rule read of a labeled .txt assignment (model timed out)", () => {
  it("fills the confirm card fields that are written in the text", async () => {
    const r = await parseAssignmentCorpus(QA_TXT, {
      mode: "live",
      askModel: async () => ({ ok: false, reason: "timeout" }),
    });
    const q = r.requirements;
    expect(r.needsConfirmation).toBe(false);
    expect(q.course.value).toBe("English 101");
    expect(q.promptQuestion.value).toBe("Should high schools start later in the morning?");
    expect(q.topic.value).not.toBe("this question");
    expect(q.length.value?.pagesMin).toBe(3);
    expect(q.dueDate.value).toBe("December 5");
    expect(q.citationStyle.value).toBe("MLA 9");
    expect(q.requiredSources.value?.countMin).toBe(3);
    expect(q.rubricCriteria.value?.map((c) => c.name)).toEqual([
      "Thesis",
      "Evidence and sources",
      "Counterargument",
      "Organization",
      "Grammar and MLA format",
    ]);
    expect(q.rubricCriteria.value?.[0].weight).toBe(25);
    expect(q.structuralRequirements.value).toHaveLength(4);
  });

  it("treats 'this question' as a pointer, not a topic", () => {
    expect(isPlaceholderTopic("this question")).toBe(true);
    expect(isPlaceholderTopic("high school start times")).toBe(false);
  });

  it("does not invent a due date that is not written", async () => {
    const r = await parseAssignmentCorpus(QA_TXT.replace("Due: December 5.", ""), {
      mode: "live",
      askModel: async () => ({ ok: false, reason: "timeout" }),
    });
    expect(r.requirements.dueDate.value).toBeNull();
  });
});

describe("fallback list headings", () => {
  const sheet = `BIO 150 - Intro to Ecology\nPrompt: How does road salt runoff affect\nfreshwater invertebrates in local streams?\n\nLength: 4-5 pages, double-spaced\nCitation style: APA 7\nSources: at least four peer-reviewed articles\nDue: April 22\n\nRubric:\n  Hypothesis and methods - 30 pts\n  Data and figures - 30 pts\n  Discussion - 25 pts\n  APA formatting - 15 pts`;
  it("reads a rubric listed under its heading", () => {
    const r = parseAssignmentFallback(sheet, {});
    expect(r.rubricCriteria.value?.map((c) => c.name)).toEqual([
      "Hypothesis and methods",
      "Data and figures",
      "Discussion",
      "APA formatting",
    ]);
  });
  it("does not run a sources count across lines", () => {
    const r = parseAssignmentFallback(sheet, {});
    expect(r.requiredSources.value?.countMin).toBe(4);
    expect(r.requiredSources.value?.types).not.toMatch(/\n/);
  });
});

describe("a pasted write-a-paper line is the assignment", () => {
  it("keeps the sentence as the prompt and does not ask them to paste it again", () => {
    const sheet = "History 201. Write a 2-page response paper in APA. Due December 8.";
    const req = parseAssignmentFallback(sheet);
    expect(req.promptQuestion.value).toMatch(/Write a 2-page response paper in APA/i);
    expect(isFormatOrLengthLine(req.promptQuestion.value)).toBe(false);
    expect(pauPauNextAsk(req, new Set(), sheet)).not.toBe("topic");
  });
});

describe("fallback course", () => {
  it("reads a department code and never a due date", () => {
    const r = parseAssignmentFallback("PSYC 101 - Introduction to Psychology\nReflection Essay\nDue date: February 28", {});
    expect(r.course.value).toBe("PSYC 101");
    const d = parseAssignmentFallback("Reflection essay on identity.\nDue date: February 28\nWrite 1200 words.", {});
    expect(d.course.value).not.toBe("February 28");
  });
});
