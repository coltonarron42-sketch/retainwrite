/**
 * QA walkthrough of PR #93 (papers 9cf5d4cf): #94 source-PDF nag / hidden Begin
 * coaching, #95 dropped Counterargument, plus #96 summary facts and a
 * correction / voice-profile reuse check.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { emptyRequirements, extractedField } from "@/lib/assignment/schema";
import { applyConfirmUpdates, emptyUpdates, rulesClassify } from "@/lib/stage1/confirm-reply";
import { BEGIN_COACHING } from "@/lib/stage1/chat-copy";
import { CONFIRM_INVITE, correctionAck, pauPauNextAsk, readBackParas, reconfirmParas, mergeGradedLines } from "@/lib/stage1/pau-pau";
import { isGenericSourceRequirement, namedWorksFrom } from "@/lib/stage1/readings";
import { assignmentSections } from "@/lib/stage1/assignment-sections";
import { NOT_STATED, summaryCardFacts } from "@/lib/stage1/summary-card";
import { stage2IntroText } from "@/lib/stages/stage2-intro";

const read = (p: string) => readFileSync(p, "utf8");

const QA_TXT = `English 101 - Argument Essay
Prompt: Should high schools start later in the morning? Write a 3-page argumentative essay (MLA format, 12 pt Times New Roman, double-spaced) taking a clear position on this question. Use at least three credible sources, including one peer-reviewed study. Address at least one counterargument.
Rubric: Thesis (25 pts), Evidence and sources (30 pts), Counterargument (20 pts), Organization (15 pts), Grammar and MLA format (10 pts).
Sections: Introduction with thesis; Body paragraphs with evidence; Counterargument and rebuttal; Conclusion.
Due: December 5.`;

function qaCard() {
  const req = emptyRequirements();
  req.course = extractedField("English 101", 0.9);
  req.paperType = extractedField("argumentative essay", 0.9);
  req.topic = extractedField("Should high schools start later in the morning?", 0.9);
  req.promptQuestion = extractedField("Should high schools start later in the morning?", 0.9);
  req.length = extractedField({ pagesMin: 3, pagesMax: 3, raw: "3-page" }, 0.9);
  req.citationStyle = extractedField("MLA 9" as const, 0.9);
  req.dueDate = extractedField("December 5", 0.9);
  req.structuralRequirements = extractedField(
    ["Introduction with thesis", "Body paragraphs with evidence", "Counterargument and rebuttal", "Conclusion"],
    0.9,
  );
  req.requiredSources = extractedField(
    { countMin: 3, types: "at least three credible sources, including one peer-reviewed study", scholarlyRequired: true },
    0.9,
  );
  req.rubricCriteria = extractedField(
    [
      { name: "Thesis", weight: 25 },
      { name: "Evidence and sources", weight: 30 },
      { name: "Counterargument", weight: 20 },
      { name: "Organization", weight: 15 },
      { name: "Grammar and MLA format", weight: 10 },
    ],
    0.9,
  );
  return req;
}

describe("QA #94: no source-upload step for a generic peer-reviewed requirement", () => {
  it("does not treat 'one peer-reviewed study' as a named course reading", () => {
    expect(isGenericSourceRequirement("one peer-reviewed study")).toBe(true);
    expect(isGenericSourceRequirement("at least three credible sources, including one peer-reviewed study")).toBe(true);
    expect(isGenericSourceRequirement("AAP (2014) policy statement")).toBe(false);
    expect(namedWorksFrom(qaCard(), QA_TXT).join(" ")).not.toMatch(/peer-reviewed/i);
    expect(pauPauNextAsk(qaCard(), new Set(), QA_TXT)).toBeNull();
  });

  it("the north-star summary has one Begin coaching button and no Upload a source PDF CTA", () => {
    const confirm = read("components/stages/stage1/pau-pau-confirm.tsx");
    expect(confirm).toContain("AssignmentSummaryCard");
    expect(confirm).toContain("confirmLabel === BEGIN_COACHING");
    expect(confirm).toContain("Upload a source PDF");
    expect(confirm).toMatch(/ask === "sources" && confirmLabel !== BEGIN_COACHING/);
    const card = read("components/stages/stage1/assignment-summary-card.tsx");
    expect(card).toContain("BEGIN_COACHING");
    expect(card).toContain("data-begin-coaching");
    expect(card).not.toContain("Upload a source PDF");
    expect(BEGIN_COACHING).toBe("Begin coaching");
    // A correction reply must not flip the button to "Starting…" (QA #98).
    expect(confirm).toContain("confirming={confirming}");
    expect(confirm).not.toMatch(/AssignmentSummaryCard[\s\S]{0,200}confirming=\{replying \|\| confirming\}/);
  });

  it("the Pattern 1 card lists sections, length and citation from stored facts and never invents a style", () => {
    const facts = summaryCardFacts(qaCard(), QA_TXT);
    expect(facts.sections.map((s) => s.title)).toEqual([
      "Introduction with thesis",
      "Body paragraphs with evidence",
      "Counterargument and rebuttal",
      "Conclusion",
    ]);
    expect(facts.length).toBe("3 pages");
    expect(facts.lengthCaption).toBeNull();
    expect(facts.citation).toBe("MLA 9");
    expect(facts.due).toBe("December 5");
    expect(facts.rubricCount).toBe(5);
    expect(facts.lengthMissing).toBe(false);
    expect(facts.citationMissing).toBe(false);
    const bare = emptyRequirements();
    bare.topic = extractedField("A reflection", 0.9);
    const missing = summaryCardFacts(bare, "");
    expect(missing.length).toBeNull();
    expect(missing.citation).toBeNull();
    expect(missing.lengthMissing).toBe(true);
    expect(missing.citationMissing).toBe(true);
    expect(NOT_STATED).toMatch(/Not stated in your assignment/);
  });
});

describe("QA #95: Stage 2 keeps every section from the Stage 1 summary", () => {
  it("builds four coaching sections including Counterargument and rebuttal", () => {
    const plan = assignmentSections({
      structuralRequirements: qaCard().structuralRequirements.value,
      sheetText: QA_TXT,
    });
    expect(plan).toHaveLength(4);
    expect(plan.map((s) => s.key)).toEqual(["intro", "body", "counterargument", "conclusion"]);
    expect(plan.map((s) => s.title)).toContain("Counterargument and rebuttal");
    const loop = read("components/stages/loop/coaching-loop.tsx");
    expect(loop).toContain("assignmentSections({ sheetText: assignmentText");
    expect(loop).toContain("keys !== want");
  });

  it("a sheet that only names intro, body and conclusion still has three sections", () => {
    const plan = assignmentSections({
      sheetText: "Sections: Introduction; Body; Conclusion.",
    });
    expect(plan.map((s) => s.title)).toEqual(["Introduction", "Body", "Conclusion"]);
    expect(plan).toHaveLength(3);
  });

  it("the Stage 2 restatement includes the counterargument and conclusion", () => {
    const intro = stage2IntroText(
      {
        ask: "Write a 3-page argumentative essay that takes a clear position on whether high schools should start later in the morning.",
        mustInclude: ["one peer-reviewed study", "Introduction with thesis", "Body paragraphs with evidence"],
        graded: [],
        sections: ["Introduction with thesis", "Body paragraphs with evidence", "Counterargument and rebuttal", "Conclusion"],
      },
      { heading: "h", body: "b" },
    );
    expect(intro.body).toMatch(/Counterargument and rebuttal/);
    expect(intro.body).toMatch(/Conclusion/);
    expect(intro.body).toMatch(/one peer-reviewed study/);
  });
});

describe("QA #96 and summary corrections", () => {
  it("keeps every rubric line, including Grammar and MLA format (10 pts)", () => {
    const lines = mergeGradedLines(qaCard(), ["Thesis (25 pts)"]);
    expect(lines.join(" ")).toMatch(/Grammar and MLA format \(10 pts\)/);
    expect(lines).toHaveLength(5);
    const text = readBackParas(qaCard(), {
      plain: {
        ask: "Write a 3-page argumentative essay that takes a clear position on whether high schools should start later in the morning.",
        mustInclude: ["one peer-reviewed study", "Introduction with thesis", "Body paragraphs with evidence", "Counterargument and rebuttal"],
        graded: ["thesis (25 pts)", "evidence and sources (30 pts)", "counterargument (20 pts)", "organization (15 pts)"],
      },
      sheetText: QA_TXT,
      seed: "x",
    }).join(" ");
    expect(text).toMatch(/[Gg]rammar and MLA format \(10 pts\)/);
    expect(text).toMatch(/The paper's sections are .*Introduction with thesis.*Body paragraphs with evidence.*Counterargument and rebuttal.*Conclusion/);
    expect(text).not.toMatch(/You'll need a conclusion\./);
  });

  it("a student correction updates the card in place (citation or length) without inventing the other field", () => {
    const req = qaCard();
    req.citationStyle = emptyRequirements().citationStyle;
    expect(summaryCardFacts(req, QA_TXT).citationMissing).toBe(true);
    const next = applyConfirmUpdates(req, { ...emptyUpdates(), citationStyle: "APA 7" });
    const facts = summaryCardFacts(next, QA_TXT);
    expect(facts.citation).toBe("APA 7");
    expect(facts.length).toBe("3 pages");
    expect(facts.citationMissing).toBe(false);
  });
});

describe("voice profiles are reused across papers", () => {
  it("the user-level voice_profiles upsert is keyed by user_id and an empty corpus does not overwrite", () => {
    const src = read("lib/server/voice/capture.ts");
    expect(src).toContain('.from("voice_profiles")');
    expect(src).toContain("user_id: userId");
    expect(src).toContain('skipped: "empty"');
    expect(src).toMatch(/if \(!corpus\.words\) return \{ ok: true, skipped: "empty" \}/);
    expect(src).toContain('.eq("user_id", userId)');
  });
});

describe("QA #98: a correction rebuilds the read-back from stored facts", () => {
  const CORRECTION = "The length should be 3 pages, double-spaced.";

  it("uses this exact correction, keeps every rubric line and does not invent sources or a new question", () => {
    const classified = rulesClassify(CORRECTION, null);
    expect(classified.intent).toBe("correction");
    const next = applyConfirmUpdates(qaCard(), classified.updates);
    expect(summaryCardFacts(next, QA_TXT).length).toBe("3 pages");
    expect(summaryCardFacts(next, QA_TXT).sections.map((s) => s.title)).toContain("Counterargument and rebuttal");

    const rewrite =
      "Got it, 3 pages double-spaced. You'll need a clear thesis, a conclusion, and a body paragraphs with evidence. It calls for at least three peer-reviewed sources. Look right now?";
    expect(correctionAck(rewrite, classified.updates)).toBe("Got it, 3 pages.");
    expect(correctionAck("Got it, 3 pages double-spaced.", classified.updates)).toBe("Got it, 3 pages double-spaced.");

    const paras = reconfirmParas(next, null, {
      plain: {
        ask: "Write a 3-page argumentative essay that takes a clear position on whether high schools should start later in the morning.",
        mustInclude: [
          "one peer-reviewed study",
          "Introduction with thesis",
          "Body paragraphs with evidence",
          "Counterargument and rebuttal",
        ],
        graded: [
          "thesis (25 pts)",
          "evidence and sources (30 pts)",
          "counterargument (20 pts)",
          "organization (15 pts)",
          "Grammar and MLA format (10 pts)",
        ],
      },
      sheetText: QA_TXT,
      ack: rewrite,
      updates: classified.updates,
    });
    const text = paras.join(" ");
    expect(paras[0]).toBe("Got it, 3 pages.");
    expect(text).toMatch(/[Gg]rammar and MLA format \(10 pts\)/);
    expect(text).toMatch(/[Tt]hesis \(25 pts\)/);
    expect(text).toMatch(
      /The paper's sections are .*Introduction with thesis.*Body paragraphs with evidence.*Counterargument and rebuttal.*Conclusion/,
    );
    expect(text).not.toMatch(/Look right now/i);
    expect(text).not.toMatch(/You ready to get rolling/i);
    expect(text).not.toMatch(/at least three peer-reviewed sources/i);
    expect(text).not.toMatch(/a body paragraphs/i);
    expect(text).toMatch(/credible sources/i);
    expect(text).toMatch(/one peer-reviewed study/i);
    expect(text).toContain(CONFIRM_INVITE);
    expect(CONFIRM_INVITE).not.toMatch(/\?/);
  });
});

describe("QA #99: never invent Introduction / Body / Conclusion", () => {
  const HISTORY = "History 201. Write a 2-page response paper in APA. Due December 8.";

  function historyCard() {
    const req = emptyRequirements();
    req.course = extractedField("History 201", 0.9);
    req.paperType = extractedField("response paper", 0.9);
    req.length = extractedField({ pagesMin: 2, pagesMax: 2, raw: "2-page" }, 0.9);
    req.citationStyle = extractedField("APA 7" as const, 0.9);
    req.dueDate = extractedField("December 8", 0.9);
    return req;
  }

  it("leaves sections unstated when the sheet named none, and still asks for the missing prompt", () => {
    expect(assignmentSections({ sheetText: HISTORY })).toEqual([]);
    const facts = summaryCardFacts(historyCard(), HISTORY);
    expect(facts.sections).toEqual([]);
    expect(facts.length).toBe("2 pages");
    expect(facts.citation).toBe("APA 7");
    expect(facts.due).toBe("December 8");
    const text = readBackParas(historyCard(), {
      pendingAsk: "topic",
      plain: { ask: "Write a 2-page response paper in APA.", mustInclude: [], graded: [] },
      sheetText: HISTORY,
      seed: "x",
    }).join(" ");
    expect(text).toMatch(/not stated in your assignment/i);
    expect(text).not.toMatch(/The paper's sections are Introduction, Body, and Conclusion/);
    expect(text).toContain("Can you paste the prompt, or tell me what the paper is about");
    expect(pauPauNextAsk(historyCard(), new Set(), HISTORY)).toBe("topic");
  });
});
