/**
 * Chunk 2 (pc39): Stage 2 research loop, empty-sections path, Pattern 2 skeleton,
 * and a #98 acceptance case where a correction actually changes a stored fact.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { emptyRequirements, extractedField } from "@/lib/assignment/schema";
import { applyConfirmUpdates, rulesClassify } from "@/lib/stage1/confirm-reply";
import { assignmentSections, displaySectionLabel } from "@/lib/stage1/assignment-sections";
import { readBackParas, reconfirmParas } from "@/lib/stage1/pau-pau";
import { summaryCardFacts } from "@/lib/stage1/summary-card";
import { LESSON_PROBE_OPENER } from "@/lib/coaching/memoryPath";
import {
  plansFromStudentSections,
  preferSessionOnReload,
  UNNAMED_SECTIONS_ASK,
  UNNAMED_SECTIONS_TEACH,
} from "@/lib/coaching/namedSections";
import { offersLeadsByDefault } from "@/lib/coaching/leadPolicy";
import { assembleLeadBatch } from "@/lib/coaching/leadBatch";
import { RESEARCH_LEADS_MAX_PER_PAPER } from "@/lib/config";
import { buildConfirmSnapshot } from "@/lib/coaching/confirmSnapshot";
import { skeletonSummaryWordCountOk } from "@/lib/coaching/skeletonRow";
import { afterProbe, stanceTurnFor } from "@/lib/stages/stance-turn";
import { showStage2Roadmap } from "@/lib/stages/stage2-roadmap";
import { afterContinueAnyway, probeSubmitTransition } from "@/lib/coaching/probeLogic";
import { stanceTurnParas } from "@/components/stages/loop/stance-chat";
import { paperSectionsFromLoop, resolveSkeletonRows } from "@/lib/skeleton/sections";
import { NEEDS_ATTENTION, sectionTeachLine } from "@/lib/coaching/researchCopy";
import { stage2IntroText } from "@/lib/stages/stage2-intro";
import { namedSectionsAck } from "@/lib/coaching/namedSections";
import { decisionLineFromNotes, skeletonDecisionSummary, skeletonDecisionTitle } from "@/lib/coaching/skeletonRow";
import { sourcesPhrase } from "@/lib/stage1/pau-pau";
import { SIGNATURE_QUIP, quipFor } from "@/lib/coach/quips";
import { finalizeLogicCheck, logicCheckFromNotes } from "@/lib/coaching/logicCheck";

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

describe("QA #98 acceptance: a correction that changes a stored fact", () => {
  it("it's 5 pages updates the card and the read-back, and everything else stays", () => {
    const classified = rulesClassify("it's 5 pages", null);
    expect(classified.intent).toBe("correction");
    expect(classified.updates.pagesMin).toBe(5);
    const next = applyConfirmUpdates(qaCard(), classified.updates);
    const facts = summaryCardFacts(next, QA_TXT);
    expect(facts.length).toBe("5 pages");
    expect(facts.citation).toBe("MLA 9");
    expect(facts.due).toBe("December 5");
    expect(facts.sections.map((s) => s.title)).toEqual([
      "Introduction with thesis",
      "Body paragraphs with evidence",
      "Counterargument and rebuttal",
      "Conclusion",
    ]);
    const paras = reconfirmParas(next, null, {
      plain: {
        ask: "Write a 3-page argumentative essay that takes a clear position on whether high schools should start later in the morning.",
        mustInclude: ["one peer-reviewed study", "Introduction with thesis", "Body paragraphs with evidence", "Counterargument and rebuttal"],
        graded: ["thesis (25 pts)", "evidence and sources (30 pts)", "counterargument (20 pts)", "organization (15 pts)", "Grammar and MLA format (10 pts)"],
      },
      sheetText: QA_TXT,
      ack: "Got it, 5 pages.",
      updates: classified.updates,
    });
    const text = paras.join(" ");
    expect(text).toMatch(/5-page|5 pages/);
    expect(text).not.toMatch(/\b3-page\b|\b3 pages\b/);
    expect(text).toMatch(/[Gg]rammar and MLA format \(10 pts\)/);
    expect(text).toMatch(/The paper's sections are .*Introduction with thesis.*Counterargument and rebuttal.*Conclusion/);
    expect(text).toMatch(/credible sources/i);
    expect(text).toMatch(/one peer-reviewed study/i);
    expect(text).not.toMatch(/Look right now/i);
    expect(text).toMatch(/MLA 9/);
    expect(text).toMatch(/December 5/);
  });
});

describe("empty sections: student names the list, never a hard stop", () => {
  const HISTORY = "History 201. Write a 2-page response paper in APA. Due December 8.";

  it("the sheet still names no sections, and Stage 2 copy asks the student to name them", () => {
    expect(assignmentSections({ sheetText: HISTORY })).toEqual([]);
    expect(UNNAMED_SECTIONS_TEACH).toMatch(/didn't name the sections/i);
    expect(UNNAMED_SECTIONS_ASK).toMatch(/simple roadmap/i);
    expect(UNNAMED_SECTIONS_ASK).not.toMatch(/which sections do you want/i);
    expect(UNNAMED_SECTIONS_ASK).not.toMatch(/\bIntroduction, Body, and Conclusion\b/);
    expect(read("components/stages/loop/unnamed-sections-chat.tsx")).toContain("UNNAMED_SECTIONS_TEACH");
    expect(read("components/stages/loop/coaching-loop.tsx")).toContain("showStage2Roadmap");
    expect(showStage2Roadmap({ roadmapConfirmed: false, sectionCount: 0, roadmapOpen: false, entry: false })).toBe(true);
  });

  it("parses the student's own words into the section list and does not invent a trio", () => {
    const plans = plansFromStudentSections("Intro, two body sections, and a conclusion");
    expect(plans.map((p) => p.kind)).toEqual(["intro", "body", "body", "conclusion"]);
    expect(plansFromStudentSections("I don't know")).toEqual([]);
    expect(assignmentSections({ sheetText: HISTORY, namedByStudent: plans.map((p) => p.title) }).map((s) => s.kind)).toEqual([
      "intro",
      "body",
      "body",
      "conclusion",
    ]);
  });
});

describe("Stage 2 locked loop", () => {
  it("is teach, then one probe, never a stacked What's your idea + probing ask", () => {
    const paras = stanceTurnParas("probe", {
      section: { key: "body", title: "Body", needs: "Develop", mode: "lesson", status: "open", concept: "style", teachAspect: null, chosenLead: null, logic: null },
      card: null,
      mirrorAsk: "",
      activeTrigger: null,
      seed: "x",
      index: 0,
      purpose: "You'll need a clear idea.",
    });
    const text = paras.join(" ");
    expect(paras[0]).toBe(sectionTeachLine("Body"));
    expect(paras).toContain(LESSON_PROBE_OPENER);
    expect(paras.filter((p) => p === LESSON_PROBE_OPENER)).toHaveLength(1);
    expect(text).not.toMatch(/What's your idea/i);
    expect(text).not.toMatch(/Let's start with your/);
    const src = read("components/stages/loop/stance-chat.tsx");
    expect(src).not.toContain("Prompt type");
    expect(src).not.toContain("Skip this section for now");
  });

  it("summarize is its own turn, not confirm", () => {
    expect(stanceTurnFor({ mode: "lesson", loopStep: "summarize", status: "open", hasLogic: false, logicRevealed: false }, { hasCard: true, personalized: true, hasBatch: true })).toBe("summarize");
    expect(stanceTurnFor({ mode: "lesson", loopStep: "select", status: "open", hasLogic: false, logicRevealed: false }, { hasCard: true, personalized: true, hasBatch: true })).toBe("select");
    expect(stanceTurnFor({ mode: "lesson", loopStep: "confirm", status: "open", hasLogic: false, logicRevealed: false }, { hasCard: true, personalized: true, hasBatch: true })).toBe("confirm");
  });

  it("after a probe, intro/memory skip leads and go to confirm; body lesson goes to search", () => {
    expect(afterProbe({ ideas: [], searchStatus: "not_needed" }, "Later start times help teens sleep and focus in first period.", false).loopStep).toBe("confirm");
    expect(afterProbe({ ideas: [], searchStatus: "required" }, "Later start times help teens sleep and focus in first period.", false).loopStep).toBe("confirm");
    expect(offersLeadsByDefault({ kind: "intro", mode: "lesson" })).toBe(false);
    expect(offersLeadsByDefault({ kind: "body", mode: "lesson" })).toBe(false);
    expect(offersLeadsByDefault({ kind: "body", mode: "lesson", requested: true })).toBe(true);
  });

  it("shown AI leads count toward the 20-lead cap", () => {
    const cand = (name: string) => ({
      name,
      rubricMatch: 0.8,
      rubricRef: "lesson_concept",
      lessonLink: "Shows the style",
      whyFits: "Fits the rubric",
    });
    const first = assembleLeadBatch({
      candidates: [cand("A"), cand("B"), cand("C"), cand("D"), cand("E")],
      wildcard: cand("Wild"),
      aiSuggestedSoFar: 0,
    });
    expect(first.ranked.length).toBeGreaterThanOrEqual(3);
    const shown = first.ranked.length + (first.wildcard ? 1 : 0);
    const next = assembleLeadBatch({
      candidates: [cand("F"), cand("G"), cand("H")],
      wildcard: cand("Wild 2"),
      aiSuggestedSoFar: shown,
    });
    expect(shown + next.ranked.length + (next.wildcard ? 1 : 0)).toBeLessThanOrEqual(RESEARCH_LEADS_MAX_PER_PAPER);
    const cap = assembleLeadBatch({
      candidates: [cand("Z")],
      wildcard: cand("Wild Z"),
      aiSuggestedSoFar: RESEARCH_LEADS_MAX_PER_PAPER,
    });
    expect(cap.ranked).toEqual([]);
    expect(cap.capReached).toBe(true);
  });

  it("lock-in writes a confirm_snapshot with a short skeleton summary", () => {
    const snap = buildConfirmSnapshot({
      sectionTitle: "Body 1",
      ideas: ["John Legere put the team first at T-Mobile"],
      leaderName: "John Legere",
      leaderTier: "safe",
      style: "servant leadership",
      verifiedSources: 1,
    });
    expect(snap.version).toBe(1);
    expect(snap.leaders[0]?.name).toBe("John Legere");
    expect(snap.style).toBe("servant leadership");
    expect(snap.ideas[0]?.text).toMatch(/John Legere/);
    expect(skeletonSummaryWordCountOk(snap.skeletonSummary)).toBe(true);
    expect(snap.skeletonTitle).toBe("Body 1");
    expect(snap.skeletonTitle).not.toMatch(/–/);
    expect(snap.skeletonSummary).toMatch(/John Legere/);
    expect(snap.skeletonSummary).toMatch(/1 verified source/);
  });
});

describe("Pattern 2 skeleton rows", () => {
  it("builds the outline from the named section list and flags unfinished rows", () => {
    const rows = paperSectionsFromLoop([
      { key: "intro", kind: "intro", status: "confirmed", ideas: ["hook"], title: "Introduction with thesis", skeletonTitle: "Introduction with thesis", skeletonSummary: "Later start · your thesis · 0 verified sources" },
      { key: "body", kind: "body", status: "open", ideas: [], title: "Body paragraphs with evidence" },
    ]);
    expect(rows.map((r) => r.title)).toEqual(["Introduction with thesis", "Body paragraphs with evidence"]);
    expect(rows[0]?.completed).toBe(true);
    expect(rows[0]?.decisionSummary).toBe("hook");
    expect(rows[1]?.needsAttention).toBe(true);
    expect(rows[1]?.completed).toBe(false);
    expect(NEEDS_ATTENTION).toMatch(/needs attention/i);
    expect(read("components/skeleton/skeleton-dock.tsx")).toContain("s.completed");
    expect(read("components/skeleton/skeleton-dock.tsx")).toContain("NEEDS_ATTENTION");
  });
});

describe("initial 3-page read-back is unchanged when no correction lands", () => {
  it("still lists 3 pages before a correction", () => {
    expect(summaryCardFacts(qaCard(), QA_TXT).length).toBe("3 pages");
    const text = readBackParas(qaCard(), { sheetText: QA_TXT, plain: { ask: "Write a 3-page essay.", mustInclude: [], graded: [] }, seed: "x" }).join(" ");
    expect(text).toMatch(/3-page|3 pages/);
  });
});

describe("QA #101: Stage 2 restatement uses confirmed stored facts", () => {
  it("after it's 5 pages, Stage 2 says 5-page and keeps sources, rubric, and due date", () => {
    const classified = rulesClassify("it's 5 pages", null);
    const next = applyConfirmUpdates(qaCard(), classified.updates);
    const intro = stage2IntroText(
      {
        ask: "Write a 3-page argumentative essay that takes a clear position on whether high schools should start later in the morning.",
        mustInclude: ["one peer-reviewed study", "Introduction with thesis", "Body paragraphs with evidence"],
        graded: [],
        sections: ["Introduction with thesis", "Body paragraphs with evidence", "Counterargument and rebuttal", "Conclusion"],
      },
      { heading: "h", body: "b" },
      { requirements: next, sheetText: QA_TXT },
    );
    expect(intro.body).toMatch(/5-page|5 pages/);
    expect(intro.body).not.toMatch(/\b3-page\b|\b3 pages\b/);
    expect(intro.body).toMatch(/Counterargument and rebuttal/);
    expect(intro.body).toMatch(/credible sources/i);
    expect(intro.body).toMatch(/one peer-reviewed study/i);
    expect(intro.body).not.toMatch(/at least three peer-reviewed sources/i);
    expect(intro.body).toMatch(/[Gg]rammar and MLA format \(10 pts\)/);
    expect(intro.body).toMatch(/Thesis \(25 pts\)/);
    expect(intro.body).toMatch(/December 5/);
    expect(sourcesPhrase(next)).toMatch(/credible sources/i);
  });
});

describe("QA #102: probing questions show the lead batch", () => {
  it("a probe request stays in the chat and does not open the lead batch", () => {
    const loop = read("components/stages/loop/coaching-loop.tsx");
    expect(loop).toContain('intent === "request_probe"');
    expect(loop).not.toContain('item.key === section.key ? { ...item, loopStep: "search" as const, searchStatus: "required" }');
    expect(loop).toContain("askedForSources");
  });
});

describe("QA #103: no placeholder lead, no extra lock gates, no cartoon line", () => {
  it("confirm does not render Lead: your lead, and the cartoon line is not dealt", () => {
    const src = read("components/stages/loop/stance-chat.tsx");
    expect(src).not.toContain('?? "your lead"');
    expect(src).toContain("visibleSourceLead(section.chosenLead)");
    expect(src).not.toContain("I'd write it for you, but I'm legally a cartoon.");
    const loop = read("components/stages/loop/coaching-loop.tsx");
    expect(loop).toContain('logic.result.tier === "pass"');
    expect(loop).toContain('continueAfterLogic("pass"');
    expect(quipFor("paper-1", 0, "pick_lead")).not.toBe(SIGNATURE_QUIP);
  });
});

describe("QA #104: skeleton row is the section title plus a short decision in the student's words", () => {
  it("does not use the lead question or clipped I think / My idea is that fragments", () => {
    const notes = [
      "I think high schools",
      "My idea is that",
      "high schools should start later because teenage sleep cycles make early classes worse for learning, and later start times show better attendance.",
    ];
    expect(decisionLineFromNotes(notes)).toMatch(/high schools should start later/i);
    expect(decisionLineFromNotes(notes)).not.toMatch(/My idea is that/);
    expect(skeletonDecisionTitle("Introduction with thesis", ["What would surprise a reader about your point?"], ["I think high schools", "My idea is that"])).toBe("Introduction with thesis");
    const summary = skeletonDecisionSummary({
      leaders: ["What would surprise a reader about your point?"],
      style: null,
      verifiedSources: 0,
      idea: notes,
    });
    expect(summary).toMatch(/high schools should start later/i);
    expect(summary).not.toMatch(/What would surprise/);
    expect(summary).toMatch(/0 verified sources/);
    expect(skeletonSummaryWordCountOk(summary)).toBe(true);
  });

  it("keeps a complete clause and never cuts mid-word, with the source count as its own fact", () => {
    const said = "I think high schools should start later because teenagers' body clocks shift, so early bells fight sleep.";
    const line = decisionLineFromNotes([said]);
    expect(line).toBe(said);
    expect(line).not.toMatch(/teenagers' body$/);
    expect(line.split(/\s+/).every((w) => !w.endsWith("-"))).toBe(true);
    const summary = skeletonDecisionSummary({ leaders: [], verifiedSources: 0, idea: said });
    expect(summary).toContain(said);
    expect(summary).toMatch(/0 verified sources/);
    expect(summary).not.toMatch(/teenagers' body ·/);
    expect(skeletonSummaryWordCountOk(summary)).toBe(true);
  });
});

describe("QA #105: unnamed sections stay not stated, not length and citation", () => {
  it("History 201 read-back does not call 2-page length and APA format the sections", () => {
    const req = emptyRequirements();
    req.course = extractedField("History 201", 0.9);
    req.paperType = extractedField("response paper", 0.9);
    req.length = extractedField({ pagesMin: 2, pagesMax: 2, raw: "2-page" }, 0.9);
    req.citationStyle = extractedField("APA 7" as const, 0.9);
    req.dueDate = extractedField("December 8", 0.9);
    req.promptQuestion = extractedField("Write a response to the assigned chapter on the New Deal.", 0.9);
    const text = readBackParas(req, {
      plain: {
        ask: "Write a 2-page response paper in APA.",
        mustInclude: ["2-page length", "APA format"],
        graded: [],
      },
      sheetText: "History 201. Write a 2-page response paper in APA. Due December 8.",
      seed: "h",
    }).join(" ");
    expect(text).toMatch(/The paper's sections are not stated in your assignment/);
    expect(text).not.toMatch(/sections are 2-page length and APA format/);
    expect(text).not.toMatch(/A strong answer needs [^.]*(2-page|APA format)/i);
    expect(text).not.toMatch(/You'll also need [^.]*(2-page|APA format)/i);
    expect(summaryCardFacts(req, "History 201. Write a 2-page response paper in APA. Due December 8.").sections).toEqual([]);
    expect(assignmentSections({ sheetText: "History 201. Write a 2-page response paper in APA. Due December 8.", mustInclude: ["2-page length", "APA format"] })).toEqual([]);
  });
});

describe("QA #106: every section opens with one-line teach plus the locked probe", () => {
  it("Body paragraphs with evidence is not a Yes/No teach card", () => {
    const paras = stanceTurnParas("probe", {
      section: { key: "body", title: "Body paragraphs with evidence", needs: "Develop the main examples", mode: "lesson", status: "open", concept: "sleep", teachAspect: null, chosenLead: null, logic: null },
      card: null,
      mirrorAsk: "",
      activeTrigger: null,
      seed: "x",
      index: 1,
    });
    expect(paras[0]).toBe(sectionTeachLine("Body paragraphs with evidence"));
    expect(paras).toContain(LESSON_PROBE_OPENER);
    expect(paras.join(" ")).not.toMatch(/Which of these could you build this section around/);
    expect(read("components/stages/loop/coaching-loop.tsx")).toMatch(/loopStep: "probe"/);
  });
});

describe("QA #107: after naming sections, copy does not say locked", () => {
  it("acks the named list without Yo or locked and loaded", () => {
    const line = namedSectionsAck(["Introduction", "A response to the chapter's main argument"]);
    expect(line).toMatch(/Got it/);
    expect(line).toMatch(/Introduction/);
    expect(line).toMatch(/A response to the chapter's main argument/);
    expect(line).not.toMatch(/locked|Yo\.|loaded/i);
    const src = read("components/stages/loop/stance-chat.tsx");
    expect(src).toContain('s.status === "confirmed"');
  });
});

describe("QA #105 residual: unnamed sections are not a strong-answer stand-in for length or citation", () => {
  it("does not say a strong answer needs 2-page response paper and APA format", () => {
    const req = emptyRequirements();
    req.course = extractedField("History 201", 0.9);
    req.paperType = extractedField("response paper", 0.9);
    req.length = extractedField({ pagesMin: 2, pagesMax: 2, raw: "2-page" }, 0.9);
    req.citationStyle = extractedField("APA 7" as const, 0.9);
    req.dueDate = extractedField("December 8", 0.9);
    req.promptQuestion = extractedField("Write a response to the assigned chapter on the New Deal.", 0.9);
    const text = readBackParas(req, {
      plain: {
        ask: "You are to write a 2-page response paper in APA format for History 201, due December 8.",
        mustInclude: ["2-page response paper", "APA format"],
        graded: [],
      },
      sheetText: "History 201. Write a 2-page response paper in APA. Due December 8.",
      seed: "h2",
    }).join(" ");
    expect(text).toMatch(/The paper's sections are not stated in your assignment/);
    expect(text).not.toMatch(/A strong answer needs/);
    expect(text).not.toMatch(/You'll also need/);
  });
});

describe("QA #107: the named-section ack is on section 1 so it shows before the teach", () => {
  it("writes the ack on the first section key, not only into Past chat", () => {
    const src = read("components/stages/loop/coaching-loop.tsx");
    expect(src).toContain("namedSectionsAck");
    expect(src).toMatch(/k: sections\[0\]\?\.key \?\? "plan"/);
    expect(src).not.toMatch(/k: "plan", who: "pau", text: namedSectionsAck/);
  });
});

describe("QA #108: confirm choices stay above the composer dock", () => {
  it("reserves the dock height at every breakpoint, scrolls the choice row into view, and does not steal clicks", () => {
    const dock = read("components/stages/stage1/chat-bubbles.tsx");
    expect(dock).toContain("data-composer-spacer");
    expect(dock).not.toMatch(/data-composer-spacer className="sm:hidden"/);
    expect(dock).toContain("composerDockHeightCSSValue");
    expect(dock).toContain('root.style.setProperty(COMPOSER_DOCK_HEIGHT_VAR');
    expect(dock).not.toMatch(/phone \? dockH : 0/);
    expect(dock).toContain("pointer-events-none");
    expect(dock).toContain("pointer-events-auto");
    expect(dock).toContain("[data-choice-row]");
    expect(read("components/stages/loop/stance-chat.tsx")).toContain("data-choice-row");
    expect(read("components/coaching/lead-batch.tsx")).toContain("data-choice-row");
    expect(read("components/coaching/logic-checkpoint.tsx")).toContain("data-choice-row");
  });
});

describe("QA #109: Begin coaching stays on Starting… until Stage 2 opens", () => {
  it("does not clear confirming after a successful completeStage1, and the pending flag survives a remount", () => {
    const intake = read("components/stages/stage1/assignment-intake.tsx");
    expect(intake).toContain("markPendingStage2(paperId)");
    expect(intake).toContain("isPendingStage2(paperId)");
    expect(intake).toMatch(/const left = await completeStage1\(\)/);
    expect(intake).not.toMatch(/await completeStage1\(\);\s*setConfirming\(false\)/);
    expect(intake).toContain("if (!left && !isStage2Leaving(paperId))");
    expect(intake).toContain("beginCoachingBusy(paperId, confirming || startingStance)");
    expect(read("lib/stage1/pendingStage2.ts")).toContain("rw:pending-stage2:");
    expect(read("components/stages/loop/coaching-loop.tsx")).toContain("clearPendingStage2(paperId)");
  });
});

describe("QA #103: the probe-submit path shows the warning on that turn", () => {
  const GREEN = "High schools should start later because the sky is green and that proves the bell is early.";
  const CLEAN = "I think high schools should start later because teenagers' body clocks shift, so early bells fight sleep.";

  function check(notes: string) {
    const raw = logicCheckFromNotes({
      notes,
      thesis: "",
      assignmentText: QA_TXT,
      rubricRef: "prompt",
      mode: "lesson",
      confirmedPrompt: "Should high schools start later in the morning?",
      confirmedTopic: "Should high schools start later in the morning?",
      onPrompt: null,
    });
    return finalizeLogicCheck(raw, {
      assignmentText: QA_TXT,
      studentNotes: notes,
      mode: "lesson",
      rubricRequiresCounterargument: false,
      validRubricRefs: ["prompt", "ethics", "lesson_concept"],
    });
  }

  it("a green-sky idea on a body section opens logic_check, never search, and Continue anyway goes to confirm", () => {
    const green = check(GREEN);
    expect(["moderate", "strong"]).toContain(green.result.tier);
    const step = probeSubmitTransition({ ideas: [], searchStatus: "required" }, GREEN, false, green);
    expect(step.showWarning).toBe(true);
    expect(step.loopStep).toBe("logic_check");
    expect(step.logicRevealed).toBe(true);
    expect(step.ideas).toContain(GREEN);
    expect(
      stanceTurnFor(
        { mode: "lesson", loopStep: step.loopStep, status: "open", hasLogic: true, logicRevealed: step.logicRevealed },
        { hasCard: false, personalized: true, hasBatch: true },
      ),
    ).toBe("logic_result");
    const next = afterContinueAnyway();
    expect(next.loopStep).toBe("confirm");
    expect(next.status).toBe("open");
    expect(next.continued).toBe(true);
  });

  it("a clean on-assignment idea does not warn and still offers leads", () => {
    const clean = check(CLEAN);
    expect(clean.result.tier).toBe("pass");
    const step = probeSubmitTransition({ ideas: [], searchStatus: "required" }, CLEAN, false, clean);
    expect(step.showWarning).toBe(false);
    expect(step.loopStep).toBe("confirm");
    expect(
      stanceTurnFor(
        { mode: "lesson", loopStep: step.loopStep, status: "open", hasLogic: false, logicRevealed: false },
        { hasCard: false, personalized: true, hasBatch: true },
      ),
    ).toBe("confirm");
  });

  it("wires the live onProbeSave handler through applyProbeLogic, not only the lock path", () => {
    const loop = read("components/stages/loop/coaching-loop.tsx");
    expect(loop).toContain("applyProbeLogic");
    expect(loop).toContain("afterContinueAnyway");
    expect(loop).toContain("const logic = checkNotes");
    expect(loop).toMatch(/applyProbeLogic\(probedStep, logic\)/);
    expect(loop).not.toMatch(/if \(choice === "continued"\) \{\s*void continueAfterLogic\("continued"/);
  });
});

describe("QA #109: pending is marked before the confirm fetch and resumes after a remount", () => {
  it("marks pending at the start of Begin coaching and does not clear the flag before Stage 2 mounts", () => {
    const intake = read("components/stages/stage1/assignment-intake.tsx");
    const markAt = intake.indexOf("markPendingStage2(paperId)");
    const confirmAt = intake.indexOf("/api/papers/${paperId}/assignment/confirm");
    expect(markAt).toBeGreaterThan(-1);
    expect(confirmAt).toBeGreaterThan(-1);
    expect(markAt).toBeLessThan(confirmAt);
    expect(intake).toContain("A remount during Begin coaching");
    expect(intake).toContain("setConfirming(isPendingStage2(paperId))");
    expect(intake.indexOf("This effect must live above")).toBeGreaterThan(-1);
    expect(intake.indexOf("This effect must live above")).toBeLessThan(
      intake.indexOf("if (!paper || resumePending || !confirmReady)"),
    );
    expect(read("components/stages/loop/coaching-loop.tsx")).toContain("clearPendingStage2(paperId)");
  });
});

describe("QA #110: named sections persist before the loop advances, and a reload keeps them", () => {
  it("awaits the loop_session write before the ack and Section 1, and keeps exact student names", () => {
    const loop = read("components/stages/loop/coaching-loop.tsx");
    expect(loop).toContain("async function onNamedSections");
    expect(loop).toContain('await saveLoop(next, "loop_session"');
    expect(loop).toContain("if (!(await saveLoop(next, \"loop_session\"");
    expect(read("components/stages/loop/unnamed-sections-chat.tsx")).toContain("Saving…");
    const plans = plansFromStudentSections("Introduction, and a response to the chapter's main argument.");
    expect(plans.map((p) => p.title)).toEqual(["Introduction", "a response to the chapter's main argument"]);
    expect(namedSectionsAck(plans.map((p) => p.title))).toBe(
      "Got it. We'll work through Introduction and a response to the chapter's main argument.",
    );
    const exact = "a response to the chapter's main argument";
    expect(displaySectionLabel(exact)).toBe(exact);
    const fromStudent = assignmentSections({
      sheetText: "History 201. Write a 2-page response paper in APA. Due December 8.",
      namedByStudent: ["Introduction", exact],
    });
    expect(fromStudent.map((s) => s.title)).toEqual(["Introduction", exact]);
    const rows = paperSectionsFromLoop(
      fromStudent.map((s) => ({ key: s.key, kind: s.kind, title: s.title, status: "open", ideas: [] })),
    );
    expect(rows.map((r) => r.title)).toEqual(["Introduction", exact]);
    expect(namedSectionsAck(fromStudent.map((s) => s.title))).toContain(exact);
    expect(rows[1]!.title).not.toBe("A response to the chapter's main argument");
  });

  it("names two sections, then immediately heals as if the page reloaded before any later debounce", () => {
    const HISTORY = "History 201. Write a 2-page response paper in APA. Due December 8.";
    const plans = plansFromStudentSections("Introduction, and a response to the chapter's main argument.");
    const local = {
      sections: plans.map((p) => ({
        key: p.key,
        kind: p.kind,
        title: p.title,
        status: "open",
        ideas: [] as string[],
        loopStep: "probe",
      })),
    };
    const remote = { sections: [] as typeof local.sections };
    // Server has not received the write yet: the just-named local list must win.
    const loaded = preferSessionOnReload(remote, local);
    expect(loaded).toBe(local);
    const rows = paperSectionsFromLoop(loaded!.sections);
    expect(rows.map((r) => r.title)).toEqual(["Introduction", "a response to the chapter's main argument"]);
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.needsAttention)).toBe(true);
    const blob = JSON.stringify(rows);
    expect(blob).not.toMatch(/Hook, context and your thesis/i);
    expect(blob).not.toMatch(/BODY PARAGRAPH/i);
    expect(blob).not.toMatch(/Bring it home/i);
    expect(assignmentSections({ sheetText: HISTORY })).toEqual([]);
    const resolved = resolveSkeletonRows({
      loopRows: rows,
      waiting: null,
      paperStage: 2,
      fallback: [
        { id: "intro", kicker: "INTRODUCTION", title: "Hook, context and your thesis", group: "intro", sectionKey: "intro", completed: false, preview: [] },
        { id: "body-1", kicker: "BODY PARAGRAPH 1", title: "Chapter's new deal argument", group: "body", sectionKey: "body", completed: false, preview: [] },
        { id: "body-2", kicker: "BODY PARAGRAPH 2", title: "Counterargument and reply", group: "body", sectionKey: "body-2", completed: false, preview: [] },
        { id: "conclusion", kicker: "CONCLUSION", title: "Bring it home and recap", group: "conclusion", sectionKey: "conclusion", completed: false, preview: [] },
      ],
    });
    expect(resolved.sections.map((s) => s.title)).toEqual(["Introduction", "a response to the chapter's main argument"]);
    const unnamed = resolveSkeletonRows({
      loopRows: [],
      waiting: "The assignment didn't name sections yet.",
      paperStage: 2,
      fallback: resolved.sections.length ? resolved.sections : [
        { id: "intro", kicker: "INTRODUCTION", title: "Hook, context and your thesis", group: "intro", sectionKey: "intro", completed: false, preview: [] },
      ],
    });
    expect(unnamed.sections).toEqual([]);
    expect(unnamed.waiting).toMatch(/didn't name sections/i);
  });
});
