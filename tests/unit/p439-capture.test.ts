import { describe, expect, it } from "vitest";
import { buildContinuousCaptureSystem, parseContinuousTurnOutput, planContinuousDocumentOps } from "@/lib/coach/continuous-turn";
import type { SharedPaperDocument } from "@/lib/papers/shared-document";

// Real student turns from QA paper 248e56b1 (read-only copy) and the doc the model saw.
const AT = "2026-12-14T04:45:00.000Z";
const SECTIONS: [string, string, string][] = [
  ["intro", "introduction paragraph leading into topic and context", "intro"],
  ["summary-paragraph-of-professiona", "summary paragraph of professional text", "other"],
  ["intro-2", "thesis statement presenting an arguable claim about effectiveness of methods", "intro"],
  ["body", "analysis section (body) of at least two to three full pages", "body"],
  ["conclusion", "conclusion restating thesis and tying together claims", "conclusion"],
];

function doc(): SharedPaperDocument {
  return {
    v: 1,
    paperId: "248e56b1",
    version: 3,
    title: null,
    titleUpdatedBy: null,
    updatedAt: AT,
    updatedBy: "pau",
    sections: SECTIONS.map(([id, title, role], order) => ({
      id,
      title,
      role,
      order,
      status: "open",
      prose: "",
      sentences: [],
      notes: [],
      sectionVersion: 1,
      lastStudentEditAt: null,
      updatedAt: AT,
      updatedBy: "pau",
    })),
  } as unknown as SharedPaperDocument;
}

// What the model returned on those turns: no intent, nothing to place.
const NONE = parseContinuousTurnOutput({ paras: ["ok"], paragraphIntent: "none", targetSectionId: "", noteUpdates: [] });

const INTRO = SECTIONS[0]![1];
const SUMMARY = SECTIONS[1]![1];
const THESIS = SECTIONS[2]![1];

const KEPT: [string, string][] = [
  [INTRO, "I want to look at his emotional appeal, the stories about real kids in poor schools."],
  [INTRO, "My main point is that Kozol's emotional stories make readers feel how unfair segregation still is."],
  [SUMMARY, 'In "Still Separate, Still Unequal," Jonathan Kozol argues that American schools have become segregated again even after Brown v. Board.'],
  [SUMMARY, "He backs this up with visits to schools and talks with students and teachers."],
  [SUMMARY, "The essay sounds sad and frustrated about how little has changed."],
  [SUMMARY, "His tone is frustrated and sad because so little has changed since Brown."],
  [SUMMARY, "Kozol's personal stories from the kids he meets make his argument about segregation hit harder than just listing numbers."],
];

const SKIPPED = [
  "I'm ready to start drafting the intro.",
  "Let's go.",
  "Okay, so how should I connect that history to Kozol's essay?",
  "I'm done with the intro, what's next?",
  "That's my summary done, what's next?",
  "Thesis is done, what's next?",
];

function notesOf(ops: ReturnType<typeof planContinuousDocumentOps>) {
  return ops.pauOps.flatMap((o) => (o.type === "set_section_notes" ? [{ sectionId: o.sectionId, texts: o.notes.map((n) => n.text) }] : []));
}

describe("P1 #439: student statements are never dropped", () => {
  for (const [section, message] of KEPT) {
    it(`captures: ${message.slice(0, 48)}`, () => {
      const planned = planContinuousDocumentOps({ doc: doc(), studentMessage: message, payload: NONE, sectionHint: section });
      const wanted = SECTIONS.filter(([, t]) => t === section)[0]![0];
      const saved =
        notesOf(planned).some((n) => n.sectionId === wanted && n.texts.includes(message)) ||
        planned.studentOps.some((o) => o.type === "insert_sentence" && o.sectionId === wanted && message.includes(o.text));
      expect(saved).toBe(true);
    });
  }

  for (const message of SKIPPED) {
    it(`does not save a procedural line: ${message}`, () => {
      const planned = planContinuousDocumentOps({ doc: doc(), studentMessage: message, payload: NONE, sectionHint: THESIS });
      expect(planned.studentOps).toEqual([]);
      expect(planned.pauOps).toEqual([]);
    });
  }

  it("a paper_sentence the model could not echo verbatim keeps the student's own message, never the model's rewrite (#489)", () => {
    const message = "Kozol shows segregation is still there by describing crowded, run-down schools he visited.";
    const payload = parseContinuousTurnOutput({
      paras: ["ok"],
      paragraphIntent: "paper_sentence",
      targetSectionId: "summary-paragraph-of-professiona",
      studentTextToPlace: "Kozol shows that segregation still exists in crowded schools.",
    });
    const planned = planContinuousDocumentOps({ doc: doc(), studentMessage: message, payload, sectionHint: SUMMARY });
    expect(planned.studentOps).toEqual([expect.objectContaining({ type: "insert_sentence", sectionId: "summary-paragraph-of-professiona", text: message })]);
    expect(JSON.stringify(planned.studentOps)).not.toContain("segregation still exists");
  });

  it("#470: a line that is unclear is kept as an idea note, never dropped", () => {
    const payload = parseContinuousTurnOutput({ paras: ["Do you want that as a note?"], paragraphIntent: "clarify" });
    const planned = planContinuousDocumentOps({
      doc: doc(),
      studentMessage: "Kozol uses kids' stories to argue that segregation is still real in America today.",
      payload,
      sectionHint: SUMMARY,
    });
    expect(planned.studentOps).toEqual([]);
    expect(notesOf(planned).flatMap((n) => n.texts)).toContain("Kozol uses kids' stories to argue that segregation is still real in America today.");
  });

  it("an unresolved target falls back to the section the student is in, not the first section", () => {
    const message = "He backs this up with visits to schools and talks with students and teachers.";
    const payload = parseContinuousTurnOutput({ paras: ["ok"], paragraphIntent: "brainstorm_note", targetSectionId: "made-up" });
    const planned = planContinuousDocumentOps({ doc: doc(), studentMessage: message, payload, sectionHint: SUMMARY });
    // #489: a finished sentence is placed as the student's sentence, in the section the student is in.
    expect(planned.studentOps.map((o) => (o as { sectionId?: string }).sectionId)).toEqual(["summary-paragraph-of-professiona"]);
  });

  it("does not repeat a note that is already saved", () => {
    const d = doc();
    d.sections[1]!.notes.push({ id: "n1", text: "The essay sounds sad and frustrated about how little has changed.", updatedAt: AT, updatedBy: "pau" } as never);
    const planned = planContinuousDocumentOps({
      doc: d,
      studentMessage: "The essay sounds sad and frustrated about how little has changed.",
      payload: NONE,
      sectionHint: SUMMARY,
    });
    expect(planned.pauOps).toEqual([]);
  });
});

describe("P1 #439: the model is told not to skip statements", () => {
  it("the bookkeeping prompt limits none to questions and procedural lines", () => {
    expect(buildContinuousCaptureSystem()).toMatch(/"none" for questions, greetings and procedural lines/);
  });
});
