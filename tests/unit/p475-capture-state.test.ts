import { describe, expect, it } from "vitest";
import { runContinuousTurn, type ModelCall } from "@/lib/coach/continuous-run";
import { parseContinuousTurnOutput, planContinuousDocumentOps } from "@/lib/coach/continuous-turn";
import { savedFromRecentMessages } from "@/lib/coach/continuous-input";
import type { SharedPaperDocument } from "@/lib/papers/shared-document";

const sec = (id: string, title: string, notes: { id: string; text: string; addressed?: boolean }[] = [], sentences: string[] = []) => ({
  id, title, role: id, order: 0, status: "open", prose: sentences.join(" "),
  sentences: sentences.map((text, order) => ({ id: `s${order}`, text, order, updatedAt: "", updatedBy: "student" })),
  notes: notes.map((n) => ({ addressed: false, tone: "idea", updatedAt: "", updatedBy: "student", ...n })),
  sectionVersion: 1, lastStudentEditAt: null, updatedAt: "", updatedBy: "pau",
});
const doc = {
  v: 1, paperId: "p", version: 4, title: "Bikes", titleUpdatedBy: "pau",
  sections: [
    { ...sec("intro", "Introduction", [{ id: "a", text: "Cars take up too much room in the city." }]), order: 0 },
    { ...sec("body1", "Body 1", [{ id: "b", text: "Bike lanes cost less than new roads." }]), order: 1 },
    { ...sec("conclusion", "Conclusion", [], ["Cities work better when people can choose how to move."]), order: 2 },
  ],
  updatedAt: "", updatedBy: "pau",
} as unknown as SharedPaperDocument;

const plan = (message: string, raw: Record<string, unknown>, hint = "Body 1") =>
  planContinuousDocumentOps({ doc, studentMessage: message, payload: parseContinuousTurnOutput({ paras: ["ok"], ...raw }), sectionHint: hint });
const added = (p: ReturnType<typeof plan>) =>
  p.pauOps.flatMap((o) => (o.type === "set_section_notes" ? o.notes.map((n) => `${o.sectionId}:${n.text}`) : []));

describe("#470: the app keeps a short line the bookkeeping skipped", () => {
  const LINE = "Bikes are sort of nice.";
  it("keeps a five-word line when the bookkeeping said none", () => {
    expect(added(plan(LINE, { paragraphIntent: "none" })).filter((n) => n.endsWith(LINE))).toHaveLength(1);
  });
  it("keeps a three-word line, but not a question or a procedural line", () => {
    expect(added(plan("Bikes are fun.", { paragraphIntent: "none" })).some((n) => n.endsWith("Bikes are fun."))).toBe(true);
    expect(added(plan("Why are bikes nice?", { paragraphIntent: "none" }))).toEqual([]);
    expect(added(plan("Okay thanks", { paragraphIntent: "none" }))).toEqual([]);
    expect(added(plan("ok", { paragraphIntent: "none" }))).toEqual([]);
  });
  it("records each line's decision and its reason", () => {
    expect(plan(LINE, { paragraphIntent: "none" }).decision).toMatchObject({ outcome: "note_added", intent: "none", finalIntent: "brainstorm_note" });
    expect(plan("Why are bikes nice?", { paragraphIntent: "none" }).decision).toMatchObject({ outcome: "dropped", reason: "question" });
    expect(plan("Okay, thanks a lot.", { paragraphIntent: "none" }).decision).toMatchObject({ outcome: "dropped", reason: "not_a_statement" });
    expect(plan("ok", { paragraphIntent: "none" }).decision).toMatchObject({ outcome: "dropped", reason: "too_short" });
    expect(plan("Cities work better when people can choose how to move.", { paragraphIntent: "brainstorm_note" }, "Conclusion").decision).toMatchObject({ outcome: "already_saved" });
  });
});

describe("P3: one idea is saved in one section, not two", () => {
  const LINE = "Maybe the real issue is how scary traffic feels to new riders.";
  it("when the bookkeeping saved the idea in another section, the line is not saved again here", () => {
    const p = plan(LINE, {
      paragraphIntent: "brainstorm_note",
      targetSectionId: "intro",
      noteUpdates: [{ action: "add_idea", sectionId: "body1", noteId: "", text: "Traffic feels scary to new riders." }],
    }, "Introduction");
    const notes = added(p);
    expect(notes.filter((n) => /scary/i.test(n))).toHaveLength(1);
    expect(p.decision).toMatchObject({ outcome: "covered_by_note_update" });
  });
  it("a note already saved word for word in any section is not saved again in another", () => {
    const again = "Bike lanes cost less than new roads.";
    const p = plan(again, { paragraphIntent: "brainstorm_note", targetSectionId: "intro" }, "Introduction");
    expect(added(p)).toEqual([]);
    expect(p.decision).toMatchObject({ outcome: "already_saved", reason: "same_note_in_body1" });
  });
});

describe("#475: Pau can see what the app saved from the student's recent messages", () => {
  it("lists the sentence or note that holds the student's last messages, with where it went", () => {
    const saved = savedFromRecentMessages(doc, [
      { who: "student", text: "Bike lanes cost less than new roads." },
      { who: "pau", text: "Nice, that's a real point. Can you say it as a sentence?" },
      { who: "student", text: "Cities work better when people can choose how to move." },
    ]);
    expect(saved).toEqual([
      { section: "Body 1", as: "idea note", text: "Bike lanes cost less than new roads." },
      { section: "Conclusion", as: "sentence", text: "Cities work better when people can choose how to move." },
    ]);
  });
  it("is empty when nothing from those messages was saved", () => {
    expect(savedFromRecentMessages(doc, [{ who: "student", text: "What should I do next?" }])).toEqual([]);
  });
});

describe("#474: a clean turn never clears her words; a redo is logged with its reason", () => {
  const base = (call: ModelCall, extra: Record<string, unknown> = {}) => ({
    call, replySystem: "R", captureSystem: "C", replyUser: {}, captureUser: { student_message: "hi there friend" }, doc, message: "hi there friend",
    priorStudentTexts: [] as string[], effort: "none" as const, replyMs: 1000, retryMs: 1000,
    stats: { usedFallback: false, retried: false, modelMs: 0, calls: 0, promptChars: 0, failure: null as string | null } as { resets?: string[] } & Record<string, unknown>,
    ...extra,
  });
  it("a normal reply streams once with no reset", async () => {
    const events: string[] = [];
    const call: ModelCall = async (a) => {
      if (a.schema) return { ok: true, text: "{}" };
      a.onDelta?.("Nice one. ");
      a.onDelta?.("Keep going.");
      return { ok: true, text: "Nice one. Keep going." };
    };
    const input = base(call, { onDelta: (t: string) => events.push(`d:${t}`), onReset: () => events.push("reset") });
    await runContinuousTurn(input as never);
    expect(events).not.toContain("reset");
    expect(input.stats.resets).toBeUndefined();
  });
  it("a redo clears her words once and records why", async () => {
    const events: string[] = [];
    let n = 0;
    const call: ModelCall = async (a) => {
      if (a.schema) return { ok: true, text: "{}" };
      n += 1;
      a.onDelta?.(n === 1 ? "First draft." : "Second draft.");
      return { ok: true, text: n === 1 ? "First draft." : "Second draft." };
    };
    const input = base(call, {
      review: (p: string[]) => (p[0] === "First draft." ? { note: "A sentence stated the student's thesis for them.", salvage: (x: string[]) => x } : null),
      onDelta: (t: string) => events.push(`d:${t}`),
      onReset: () => events.push("reset"),
    });
    await runContinuousTurn(input as never);
    expect(events.filter((e) => e === "reset")).toHaveLength(1);
    expect(input.stats.resets).toEqual(["redo: A sentence stated the student's thesis for them."]);
  });
});
