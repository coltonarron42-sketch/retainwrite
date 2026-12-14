import { beforeEach, describe, expect, it, vi } from "vitest";
import { focusSectionFor, shapeContinuousReply } from "@/lib/coach/continuous-progress";
import { planContinuousDocumentOps, parseContinuousTurnOutput } from "@/lib/coach/continuous-turn";
import { readingNameStartsResearch } from "@/lib/coach/continuous-turn";
import { dropGroundedReadingLabel } from "@/lib/coach/skeleton-claims";
import { buildFlowSessionView } from "@/lib/flow-checks/session-view";
import { coachLinkWinsOverFlow, showFlowChecksSurface } from "@/lib/papers/active-section";
import { missingEarlierLine } from "@/lib/coach/skeleton-claims";
import { emptySectionLabels } from "@/lib/flow-checks/empty-sections";
import {
  applyServerDocument,
  resetSharedDocumentStoreForTests,
  seedSharedDocument,
} from "@/lib/papers/use-shared-document";
import { applyDocumentPatch, createEmptySharedDocument, type SharedPaperDocument } from "@/lib/papers/shared-document";

// Real turns and Skeleton from QA paper 248e56b1, run n=234 on a9da0a7 (read-only copy).
const AT = "2026-12-14T05:19:55.533Z";
const SECTIONS: [string, string][] = [
  ["intro", "introduction paragraph leading into topic and context"],
  ["summary-paragraph-of-professiona", "summary paragraph of professional text"],
  ["intro-2", "thesis statement presenting an arguable claim about effectiveness of methods"],
  ["body", "analysis section (body) of at least two to three full pages"],
  ["conclusion", "conclusion restating thesis and tying together claims"],
];
function doc(written: string[] = ["intro", "summary-paragraph-of-professiona", "intro-2", "body"]): SharedPaperDocument {
  return {
    v: 1,
    paperId: "248e56b1",
    version: 9,
    title: null,
    titleUpdatedBy: null,
    updatedAt: AT,
    updatedBy: "pau",
    sections: SECTIONS.map(([id, title], order) => ({
      id,
      title,
      role: "other",
      order,
      status: "open",
      prose: "",
      notes: [],
      sentences: written.includes(id) ? [{ id: `${id}-s`, text: "Kozol quotes a student about worth.", order: 0, sourceIdeaIds: [], updatedAt: AT, updatedBy: "student" }] : [],
      sectionVersion: 1,
      lastStudentEditAt: null,
      updatedAt: AT,
      updatedBy: "pau",
    })),
  } as unknown as SharedPaperDocument;
}

describe("P2 #442: 'Analysis is done. Next is the conclusion.' moves to the conclusion", () => {
  it.each([
    ["Analysis is done. Next is the conclusion.", "conclusion"],
    ["Analysis is done. For my conclusion, I think Kozol's emotional appeal works because it makes the gap feel personal.", "conclusion"],
    ["The analysis is finished, moving on to the conclusion.", "conclusion"],
    ["In conclusion, Kozol's emotional appeal works because it makes the gap between schools feel personal to the reader.", "conclusion"],
    ["Let's work on the analysis section.", "body"],
  ])("%s", (message, id) => {
    expect(focusSectionFor({ doc: doc(), turns: [], message })?.id).toBe(id);
  });
  it("'Analysis is done.' alone names no new section", () => {
    expect(focusSectionFor({ doc: doc(), turns: [], message: "Analysis is done." })).toBeNull();
  });
  it("the reply asks about the conclusion, not the analysis (QA n=234 turn 6)", () => {
    const out = shapeContinuousReply({
      paras: ["Got it."],
      message: "Analysis is done. Next is the conclusion.",
      doc: doc(),
      turns: [],
      sectionHint: SECTIONS[3]![1],
    });
    expect(out.join(" ")).toMatch(/conclusion/i);
    expect(out.at(-1)).not.toMatch(/analysis/i);
    expect(out.at(-1)).toMatch(/\?$/);
  });
  it("the conclusion statement is saved under the conclusion", () => {
    const message = "In conclusion, Kozol's emotional appeal works because it makes the gap between schools feel personal to the reader.";
    const payload = parseContinuousTurnOutput(JSON.stringify({ paras: ["Nice."], paragraphIntent: "none" }));
    const planned = planContinuousDocumentOps({
      doc: doc(),
      studentMessage: message,
      sectionHint: SECTIONS[3]![1],
      focusSectionId: focusSectionFor({ doc: doc(), turns: [], message })?.id ?? null,
      payload,
    });
    const op = planned.pauOps.filter((o) => o.type === "set_section_notes")[0] as unknown as { sectionId: string; notes: { text: string }[] };
    expect(op.sectionId).toBe("conclusion");
    expect(op.notes.some((n) => n.text.includes("emotional appeal"))).toBe(true);
  });
});

describe("P1 #442: naming the author in a statement does not send the turn to the reading search", () => {
  const statement = "In conclusion, Kozol's emotional appeal works because it makes the gap between schools feel personal to the reader.";
  it("a continuous-chat statement stays in the chat (so it is captured)", () => {
    expect(readingNameStartsResearch({ message: statement, continuous: true })).toBe(false);
  });
  it("a question about the reading still goes to the reading path", () => {
    expect(readingNameStartsResearch({ message: "What does Kozol say about funding?", continuous: true })).toBe(true);
    expect(readingNameStartsResearch({ message: statement, continuous: false })).toBe(true);
  });
});

describe("P3: the 'I don't have your copy' label is dropped when the line comes from known text", () => {
  const LABEL = "I don't have your copy, so here's the general idea:";
  const known = "Assignment: show how the author's methods land on readers, the effect of student quotes and the tone. Kozol Still Separate Still Unequal";
  it("drops it for a line built from the assignment and the student's own words", () => {
    const out = dropGroundedReadingLabel(
      [`${LABEL} Got it, analysis section coming up. The assignment wants you to dig into how Kozol's methods actually land on readers, so this part is where you show the effect of those student quotes and the tone you noted. What's the next detail you want to add?`],
      `${known}\nthe tone I noted`,
    );
    expect(out[0]).not.toMatch(/don't have your copy/);
    expect(out[0]).toMatch(/^Got it/);
  });
  it("keeps it for a claim about the reading that nothing known supports", () => {
    const paras = [`${LABEL} Kozol argues that charter vouchers drained Chicago's budget during 1998.`];
    expect(dropGroundedReadingLabel(paras, known)).toEqual(paras);
  });
});

describe("P2 #440: Flow Check works from the Skeleton's real contents", () => {
  it("names sections with no writing", () => {
    expect(emptySectionLabels(doc())).toEqual(["conclusion"]);
    expect(emptySectionLabels(doc(SECTIONS.map(([id]) => id)))).toEqual([]);
  });
  it("never calls the paper clean or offers export while a section is empty", () => {
    const view = buildFlowSessionView({
      analysis: { v: 1, flags: [], at: 1 },
      progress: { v: 1, resolved: {}, finalPassDone: true },
      sentences: [],
      mode: "work",
      paperId: "p",
      emptySections: ["conclusion"],
    }) as Record<string, unknown>;
    expect(view.phase).toBe("flow_clean");
    expect(view.emptySections).toEqual(["conclusion"]);
    expect(String(view.message)).toMatch(/conclusion has none of your writing yet/i);
    expect(JSON.stringify(view)).not.toMatch(/flow-clean|exportChoices|Ready for correct formatting/);
  });
  it("with every section written the view is unchanged", () => {
    const view = buildFlowSessionView({
      analysis: { v: 1, flags: [], at: 1 },
      progress: { v: 1, resolved: {} },
      sentences: [],
      mode: "work",
      emptySections: [],
    }) as Record<string, unknown>;
    expect(view.phase).toBe("flow_clean");
    expect(String(view.message)).toMatch(/flow-clean/);
    expect(view.emptySections).toBeUndefined();
  });
});

describe("P3: a captured line shows from the turn response", () => {
  beforeEach(() => resetSharedDocumentStoreForTests());
  it("applies the document the turn returned, with no second fetch", () => {
    const spy = vi.spyOn(globalThis, "fetch");
    let d = createEmptySharedDocument("resp-paper");
    const r1 = applyDocumentPatch({
      current: d,
      revisions: [],
      baseVersion: 0,
      actor: "student",
      ops: [{ type: "add_section", id: "s1", title: "Conclusion", role: "other", status: "open" }],
    });
    if (!r1.ok) throw new Error("fixture");
    d = r1.document;
    seedSharedDocument("resp-paper", {});
    const r2 = applyDocumentPatch({
      current: d,
      revisions: [],
      baseVersion: d.version,
      actor: "pau",
      ops: [{ type: "set_section_notes", sectionId: "s1", notes: [{ id: "n1", text: "My conclusion idea.", addressed: false, tone: "idea" }] }],
    });
    if (!r2.ok) throw new Error("fixture");
    applyServerDocument("resp-paper", r2.document);
    const now = seedSharedDocument("resp-paper", {});
    expect(now.sections[0]?.notes[0]?.text).toBe("My conclusion idea.");
    expect(spy).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });
});

describe("P2 #447: the coaching chat is always reachable after a Flow Check", () => {
  const stored = { flowChecksRevealed: false, backToChat: false, openCoach: false, isLaterStage: true, flowChecksOpen: true, flowByStep: true, flowByScreen: true };
  it("stored Flow Check progress alone still resumes Flow Check", () => {
    expect(showFlowChecksSurface(stored)).toBe(true);
  });
  it("?mode=coach and ?section= (Continue coaching) open the chat", () => {
    expect(showFlowChecksSurface({ ...stored, openCoach: true })).toBe(false);
  });
  it("QA n=235: a Drafting paper with stored Flow Check progress follows ?mode=coach to the chat", () => {
    expect(coachLinkWinsOverFlow({ openCoach: true, currentStage: 3, laterStep: "flow_checks", resumeScreen: "flow_checks" })).toBe(true);
  });
  it("a paper already at formatting or export keeps its step", () => {
    expect(coachLinkWinsOverFlow({ openCoach: true, currentStage: 2, laterStep: "export", resumeScreen: "export" })).toBe(false);
    expect(coachLinkWinsOverFlow({ openCoach: true, currentStage: 5, laterStep: "flow_checks", resumeScreen: null })).toBe(false);
  });
  it("Back to coaching chat opens the chat", () => {
    expect(showFlowChecksSurface({ ...stored, backToChat: true })).toBe(false);
  });
  it("asking for Flow Check in the chat opens it, even right after going back", () => {
    expect(showFlowChecksSurface({ ...stored, backToChat: true, openCoach: true, flowChecksRevealed: true })).toBe(true);
  });
});

describe("P2 #440: an earlier line that is not there is said gently, not accepted", () => {
  const prior = ["Kozol quotes a student who says the school makes him feel he isn't worth anything.", "His tone is frustrated because almost nothing has changed."];
  it("QA n=235: 'my earlier line about school funding statistics'", () => {
    const out = missingEarlierLine({ message: "Can I build on my earlier line about school funding statistics?", doc: doc(), priorStudentTexts: prior });
    expect(out?.[0]).toMatch(/don't see an earlier line about school funding statistics/);
    expect(out?.at(-1)).toMatch(/\?$/);
  });
  it("a real earlier line is kept", () => {
    expect(missingEarlierLine({ message: "Can I build on my earlier line about the student quote about worth?", doc: doc(), priorStudentTexts: prior })).toBeNull();
  });
  it("'What have I already written so far?' is not a claim", () => {
    expect(missingEarlierLine({ message: "What have I already written so far?", doc: doc(), priorStudentTexts: prior })).toBeNull();
  });
});
