import { describe, expect, it } from "vitest";
import {
  asksToKeepAsSentences,
  buildContinuousCaptureSystem,
  isMetaTalk,
  parseContinuousTurnOutput,
  planContinuousDocumentOps,
} from "@/lib/coach/continuous-turn";
import type { SharedPaperDocument } from "@/lib/papers/shared-document";

const BODY_1 = "School uniforms reduce bullying because students cannot judge each other by their clothes.";
const BODY_2 = "Uniforms also save families money at the start of each school year.";

function doc(): SharedPaperDocument {
  const sec = (id: string, title: string, order: number, notes: { id: string; text: string }[] = []) => ({
    id,
    title,
    role: order === 0 ? "intro" : "body",
    order,
    status: "open",
    prose: "",
    sentences: [],
    notes: notes.map((n) => ({ ...n, addressed: false, updatedAt: "", updatedBy: "student" })),
    sectionVersion: 1,
    lastStudentEditAt: null,
    updatedAt: "",
    updatedBy: "student",
  });
  return {
    v: 1,
    paperId: "p",
    version: 1,
    title: "School uniforms",
    titleUpdatedBy: null,
    sections: [
      sec("intro", "Introduction", 0),
      sec("body-1", "Body paragraph 1", 1, [
        { id: "n1", text: BODY_1 },
        { id: "n2", text: BODY_2 },
        { id: "n3", text: "Keep these as sentences." },
      ]),
    ],
    updatedAt: "",
    updatedBy: "student",
  } as unknown as SharedPaperDocument;
}

const notesOf = (planned: ReturnType<typeof planContinuousDocumentOps>) =>
  planned.pauOps.flatMap((op) => (op.type === "set_section_notes" ? op.notes : []));

describe("#489: sentences stay sentences, and talk to the coach is never a note", () => {
  it("recognizes requests and meta talk", () => {
    expect(isMetaTalk("Keep these as sentences.")).toBe(true);
    expect(isMetaTalk("I want to call it finished.")).toBe(true);
    expect(isMetaTalk("My draft is done. What happens next?")).toBe(true);
    expect(isMetaTalk(BODY_1)).toBe(false);
    expect(asksToKeepAsSentences("Keep these as sentences.")).toBe(true);
  });

  it("does not save 'Keep these as sentences.' or 'I want to call it finished.' as notes", () => {
    for (const message of ["Keep these as sentences.", "I want to call it finished."]) {
      const payload = parseContinuousTurnOutput({ paragraphIntent: "none", targetSectionId: "body-1" });
      const planned = planContinuousDocumentOps({ doc: doc(), studentMessage: message, payload, sectionHint: "body-1" });
      expect(notesOf(planned).flatMap((n) => (n.addressed ? [] : [n.text]))).not.toContain(message);
      expect(planned.studentOps).toEqual([]);
    }
  });

  it("places a sentence the bookkeeping marked as theirs even when it did not copy the text back", () => {
    const payload = parseContinuousTurnOutput({ paragraphIntent: "paper_sentence", targetSectionId: "body-1", studentTextToPlace: "" });
    const planned = planContinuousDocumentOps({ doc: doc(), studentMessage: "Uniforms make mornings easier for students.", payload, sectionHint: "body-1" });
    expect(planned.studentOps).toMatchObject([{ type: "insert_sentence", sectionId: "body-1", text: "Uniforms make mornings easier for students." }]);
  });

  it("'Keep these as sentences' turns the student's earlier lines saved as notes into sentences and retires those notes", () => {
    const payload = parseContinuousTurnOutput({ paragraphIntent: "none", targetSectionId: "body-1" });
    const planned = planContinuousDocumentOps({
      doc: doc(),
      studentMessage: "Keep these as sentences.",
      payload,
      sectionHint: "body-1",
      earlierStudentMessages: [BODY_1, BODY_2, "Keep these as sentences."],
    });
    expect(planned.studentOps.map((op) => (op.type === "insert_sentence" ? op.text : ""))).toEqual([BODY_1, BODY_2]);
    const live = notesOf(planned).filter((n) => !n.addressed).map((n) => n.text);
    expect(live).not.toContain(BODY_1);
    expect(live).not.toContain(BODY_2);
  });

  it("tells the bookkeeping that a complete sentence stays a sentence when Pau suggests adding more", () => {
    expect(buildContinuousCaptureSystem()).toMatch(/stays their sentence even when pau_reply suggests they could add more/);
    expect(buildContinuousCaptureSystem()).toMatch(/placeNotesAsSentences/);
  });
});

describe("#489 (second fail): a thesis typed in chat is saved as the student's sentence, not a note", () => {
  const THESIS = "School uniforms should be required because they reduce bullying and help students focus on learning.";
  const empty = () => ({ ...doc(), sections: doc().sections.map((s) => ({ ...s, notes: [] })) }) as SharedPaperDocument;
  const placed = (planned: ReturnType<typeof planContinuousDocumentOps>) =>
    planned.studentOps.filter((o) => o.type === "insert_sentence") as unknown as { sectionId: string; text: string }[];
  const notes = (planned: ReturnType<typeof planContinuousDocumentOps>) =>
    planned.pauOps.flatMap((o) => (o.type === "set_section_notes" ? (o as unknown as { notes: { text: string }[] }).notes.map((n) => n.text) : []));

  for (const intent of ["brainstorm_note", "none"]) {
    it(`bookkeeping said ${intent}: the thesis still goes into the introduction as a sentence`, () => {
      const planned = planContinuousDocumentOps({
        doc: empty(),
        studentMessage: THESIS,
        payload: parseContinuousTurnOutput({ paras: ["Good, that's a clear claim."], paragraphIntent: intent, targetSectionId: "intro" }),
      });
      expect(placed(planned)).toEqual([expect.objectContaining({ sectionId: "intro", text: THESIS })]);
      expect(notes(planned)).not.toContain(THESIS);
    });
  }

  it("a rough idea stays a note", () => {
    const rough = "Maybe something about uniforms and bullying, not sure yet.";
    const planned = planContinuousDocumentOps({
      doc: empty(),
      studentMessage: rough,
      payload: parseContinuousTurnOutput({ paras: ["ok"], paragraphIntent: "brainstorm_note", targetSectionId: "intro" }),
    });
    expect(placed(planned)).toEqual([]);
    expect(notes(planned)).toContain(rough);
  });
});
