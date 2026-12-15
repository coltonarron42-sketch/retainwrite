import { describe, expect, it } from "vitest";
import { createEmptySharedDocument, type SharedPaperDocument } from "@/lib/papers/shared-document";
import { sectionStudentSentences } from "@/lib/papers/section-student-sentences";
import { gradeSourceFromSkeleton } from "@/lib/pau-grade/grade-paper-context";
import { buildPauGradeModelUserPrompt } from "@/lib/pau-grade/model-grade-prompt";
import { welcomeBackContext } from "@/lib/server/coach/welcome-back-greeting";
import { formatSkeletonContextForContinuousPrompt, parseContinuousTurnOutput, planContinuousDocumentOps } from "@/lib/coach/continuous-turn";

const now = "2026-12-15T00:42:14.080Z";
const sent = (id: string, texts: string[]) =>
  texts.map((text, i) => ({ id: `${id}-${i}`, text, order: i, sourceIdeaIds: [], updatedAt: now, updatedBy: "student" }));

const BODY = [
  "For my first body paragraph, teens who sleep more get better grades.",
  "For my second body paragraph, later starts would mean fewer sleepy students in first period.",
  "For my third body paragraph, rested teens are safer driving to school.",
  "When students are rested, they can pay attention and remember what the teacher says.",
  "So more sleep helps them do better on tests and homework.",
  "Right now many kids show up half asleep and miss the lesson.",
  "A later bell would give them time to actually wake up before class.",
  "Tired drivers react more slowly and are more likely to crash.",
  "Later starts could prevent accidents on the way to school.",
];

function paper(): SharedPaperDocument {
  const d = createEmptySharedDocument("p", { title: "Should Schools Start Later?" });
  const sec = (id: string, title: string, role: string, order: number, texts: string[], notes: object[] = []) => ({
    id, title, role, order, status: "open", prose: texts.join(" "), sentences: sent(id, texts), notes,
    sectionVersion: 1, lastStudentEditAt: now, updatedAt: now, updatedBy: "student",
  });
  return {
    ...d,
    sections: [
      sec("intro", "Intro with a thesis", "intro", 0, ["Schools should start later in the morning because teens need more sleep to learn."]),
      sec("body", "three body paragraphs", "body", 1, BODY, [
        { id: "note_body_1", text: BODY[0], addressed: true, tone: "idea", updatedAt: now, updatedBy: "pau" },
        { id: "note_body_2", text: "maybe something about sleep?", addressed: false, tone: "idea", updatedAt: now, updatedBy: "pau" },
      ]),
      sec("conclusion", "conclusion", "conclusion", 2, [
        "For my conclusion, later start times would help teens learn better and stay safe.",
        "Schools should change their schedules so students can be healthy and ready to learn.",
      ]),
    ],
  } as unknown as SharedPaperDocument;
}

describe("#496: every student sentence in a section is read, including '+ Add sentence' ones", () => {
  it("reads all nine body sentences through the shared reader", () => {
    expect(sectionStudentSentences(paper().sections[1])).toEqual(BODY);
  });
  it("falls back to prose when a section has no sentence list", () => {
    expect(sectionStudentSentences({ sentences: [], prose: "One thing. Two things." })).toEqual(["One thing.", "Two things."]);
  });
  it("the grade grades every body sentence and lists them one per line", () => {
    const doc = paper();
    const g = gradeSourceFromSkeleton(
      [{ field_key: "shared_document", draft_text: JSON.stringify(doc) }],
      { sections: [], drafts: {}, thesis: "" },
      doc,
    );
    for (const s of BODY) expect(g.drafts.body).toContain(s);
    const prompt = buildPauGradeModelUserPrompt({
      sections: g.sections, drafts: g.drafts, thesis: g.thesis, storyAngle: "", basisText: "Student goals:\n- x",
    });
    expect(prompt).toContain("9 sentences saved in this section:");
    expect(prompt).toContain("9. Later starts could prevent accidents on the way to school.");
  });
  it("Pau's chat and flag context lists every body sentence", () => {
    const ctx = formatSkeletonContextForContinuousPrompt(paper());
    expect(ctx?.sections.find((s) => s.id === "body")?.sentences).toEqual(BODY);
  });
  it("the welcome back context includes the supporting sentences added after the topic sentences", () => {
    const ctx = welcomeBackContext({ document: paper(), turns: [] });
    expect(ctx).toContain("9 saved sentences");
    expect(ctx).toContain("Later starts could prevent accidents on the way to school.");
    expect(ctx).toContain("Schools should change their schedules");
    expect(ctx).not.toContain(`${BODY[0]} [idea note]`);
  });
});

describe("#489: a line placed as a sentence is not also kept as a note", () => {
  it("retires a note with the same words as a sentence placed this turn", () => {
    const text = BODY[0]!;
    const p = planContinuousDocumentOps({
      doc: paper() && ({ ...paper(), sections: paper().sections.map((s) => (s.id === "body" ? { ...s, sentences: [], prose: "", notes: [] } : s)) } as SharedPaperDocument),
      studentMessage: text,
      payload: parseContinuousTurnOutput({
        paragraphIntent: "paper_sentence",
        targetSectionId: "body",
        studentTextToPlace: text,
        noteUpdates: [{ sectionId: "body", action: "add_idea", text }],
      }),
    });
    expect(p.studentOps).toEqual([expect.objectContaining({ type: "insert_sentence", sectionId: "body", text })]);
    // The note update did save the line as a note; it must come out retired, not missing from the check by accident.
    expect(p.pauOps.some((o) => o.type === "set_section_notes")).toBe(true);
    const notes = p.pauOps.flatMap((o) => (o.type === "set_section_notes" ? (o as unknown as { notes: { text: string; addressed?: boolean }[] }).notes : []));
    expect(notes.filter((n) => n.text === text && !n.addressed)).toEqual([]);
  });
  it("keeps a real idea note that is not a sentence", () => {
    const p = planContinuousDocumentOps({
      doc: paper(),
      studentMessage: "maybe something about breakfast too?",
      payload: parseContinuousTurnOutput({ paragraphIntent: "brainstorm_note", targetSectionId: "body" }),
    });
    const notes = p.pauOps.flatMap((o) => (o.type === "set_section_notes" ? (o as unknown as { notes: { text: string; addressed?: boolean }[] }).notes : []));
    expect(notes.some((n) => n.text.includes("breakfast") && !n.addressed)).toBe(true);
  });
});
