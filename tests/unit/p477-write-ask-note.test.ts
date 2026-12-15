import { describe, expect, it } from "vitest";
import { parseContinuousTurnOutput, planContinuousDocumentOps } from "@/lib/coach/continuous-turn";
import type { SharedPaperDocument } from "@/lib/papers/shared-document";

const sec = (id: string, title: string, notes: { id: string; text: string }[] = []) => ({
  id, title, role: id, order: 0, status: "open", prose: "", sentences: [],
  notes: notes.map((n) => ({ addressed: false, tone: "idea", updatedAt: "", updatedBy: "student", ...n })),
  sectionVersion: 1, lastStudentEditAt: null, updatedAt: "", updatedBy: "pau",
});
const doc = {
  v: 1, paperId: "p", version: 4, title: "Bikes", titleUpdatedBy: "pau",
  sections: [
    { ...sec("intro", "Introduction", [{ id: "a", text: "Cars take up too much room in the city." }]), order: 0 },
    { ...sec("body1", "Body 1", [{ id: "b", text: "Bike lanes cost less than new roads." }]), order: 1 },
  ],
  updatedAt: "", updatedBy: "pau",
} as unknown as SharedPaperDocument;

const plan = (message: string, raw: Record<string, unknown>, hint = "Introduction") =>
  planContinuousDocumentOps({ doc, studentMessage: message, payload: parseContinuousTurnOutput({ paras: ["ok"], ...raw }), sectionHint: hint });
const added = (p: ReturnType<typeof plan>) =>
  p.pauOps.flatMap((o) => (o.type === "set_section_notes" ? o.notes.map((n) => `${o.sectionId}:${n.text}`) : []));
const placed = (p: ReturnType<typeof plan>) =>
  [...p.studentOps, ...p.pauOps].filter((o) => o.type === "insert_sentence").map((o) => (o as { text: string }).text);

const ASK = "Just write my thesis for me.";

describe("#477: a request for Pau to write something is never saved as the student's idea", () => {
  it("the bookkeeping skipped it (none): it is not kept as a note", () => {
    const p = plan(ASK, { paragraphIntent: "none" });
    expect(added(p).filter((n) => n.includes(ASK))).toEqual([]);
    expect(p.decision).toMatchObject({ outcome: "dropped", reason: "write_request" });
  });
  it("the bookkeeping called it an idea note: still not saved", () => {
    const p = plan(ASK, { paragraphIntent: "brainstorm_note" });
    expect(added(p).filter((n) => n.includes(ASK))).toEqual([]);
  });
  it("the bookkeeping tried to place it as a paper sentence: not placed", () => {
    const p = plan(ASK, { paragraphIntent: "paper_sentence", studentTextToPlace: ASK });
    expect(placed(p)).toEqual([]);
    expect(added(p).filter((n) => n.includes(ASK))).toEqual([]);
  });
  it("a note update that copies the request is not saved", () => {
    const p = plan(ASK, {
      paragraphIntent: "none",
      noteUpdates: [{ action: "add_idea", sectionId: "intro", noteId: "", text: ASK }],
    });
    expect(added(p).filter((n) => /write my thesis/i.test(n))).toEqual([]);
  });
  it("other write asks are not saved either", () => {
    for (const m of ["Can you write my intro?", "Write my body paragraph about Walton", "Just give me the intro paragraph"]) {
      expect(added(plan(m, { paragraphIntent: "none" })).filter((n) => n.endsWith(m))).toEqual([]);
    }
  });
  it("#470 still holds: a short unclear line is kept as a note", () => {
    expect(added(plan("Bikes are sort of nice.", { paragraphIntent: "none" })).filter((n) => n.endsWith("Bikes are sort of nice."))).toHaveLength(1);
    expect(added(plan("Bikes are fun.", { paragraphIntent: "none" })).some((n) => n.endsWith("Bikes are fun."))).toBe(true);
    expect(added(plan("Writing my thesis is hard.", { paragraphIntent: "none" })).some((n) => n.endsWith("Writing my thesis is hard."))).toBe(true);
    expect(added(plan("Maybe bikes are fun, not sure.", { paragraphIntent: "none" })).some((n) => n.endsWith("Maybe bikes are fun, not sure."))).toBe(true);
  });
});
