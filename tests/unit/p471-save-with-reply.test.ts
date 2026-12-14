import { describe, expect, it } from "vitest";
import { runContinuousTurn, type ModelCall } from "@/lib/coach/continuous-run";
import { buildContinuousCaptureSystem, parseContinuousTurnOutput, planContinuousDocumentOps } from "@/lib/coach/continuous-turn";
import { fetchPauAnswer } from "@/lib/coach/pau-stream-client";
import type { SharedPaperDocument } from "@/lib/papers/shared-document";

// #472: saving beside her reply put sentences in the wrong section, so the save reads her final words again.
// The Skeleton update still goes out the moment the save finishes (#467).

const doc = {
  v: 1, paperId: "p", version: 1, title: "t", titleUpdatedBy: "pau",
  sections: [{ id: "intro", title: "intro with a thesis", role: "intro", order: 0, status: "open", prose: "", sentences: [], notes: [], sectionVersion: 1, lastStudentEditAt: null, updatedAt: "", updatedBy: "pau" }],
  updatedAt: "", updatedBy: "pau",
} as unknown as SharedPaperDocument;
const stats = () => ({ usedFallback: false, retried: false, modelMs: 0, calls: 0, promptChars: 0, failure: null as string | null });
const SENTENCE = "A four-day school week could give students more time to rest and recharge.";
const captureJson = JSON.stringify({ paragraphIntent: "paper_sentence", targetSectionId: "intro", studentTextToPlace: SENTENCE });
const base = (call: ModelCall, extra: Record<string, unknown> = {}) => ({
  call,
  replySystem: "R",
  captureSystem: buildContinuousCaptureSystem(),
  replyUser: { student_message: SENTENCE },
  captureUser: { conversation: [], student_message: SENTENCE },
  doc,
  message: SENTENCE,
  priorStudentTexts: [] as string[],
  effort: "none" as const,
  replyMs: 5000,
  retryMs: 3000,
  stats: stats(),
  ...extra,
});

describe("#472: the save runs after Pau's reply and reads her final words", () => {
  it("is sent only after her reply, with pau_reply in its context", async () => {
    const order: string[] = [];
    let captureUser = "";
    const call: ModelCall = async (a) => {
      if (a.schema) {
        order.push("capture");
        captureUser = a.user;
        return { ok: true, text: captureJson };
      }
      order.push("reply");
      await new Promise((r) => setTimeout(r, 5));
      return { ok: true, text: "That works as your thesis." };
    };
    const out = await runContinuousTurn(base(call));
    expect(order).toEqual(["reply", "capture"]);
    expect((JSON.parse(captureUser) as { pau_reply: string[] }).pau_reply).toEqual(["That works as your thesis."]);
    expect(out.payload.paragraphIntent).toBe("paper_sentence");
  });

  it("hands the saved result to onCapture the moment it is ready, after her reply is announced", async () => {
    const events: string[] = [];
    const call: ModelCall = async (a) => (a.schema ? { ok: true, text: captureJson } : { ok: true, text: "Good line." });
    await runContinuousTurn(
      base(call, {
        onCapture: (p: { paragraphIntent: string; paras: string[] }) => void events.push(`capture:${p.paragraphIntent}`),
        onReply: () => void events.push("reply"),
      }),
    );
    expect(events).toEqual(["reply", "capture:paper_sentence"]);
  });

  it("still saves the student's sentence when Pau's reply fails", async () => {
    const call: ModelCall = async (a) => (a.schema ? { ok: true, text: captureJson } : { ok: false, reason: "timeout" });
    const out = await runContinuousTurn(base(call));
    expect(out.failed).toBe(true);
    expect(out.payload.paragraphIntent).toBe("paper_sentence");
  });

  it("the bookkeeping instructions tell it to follow her reply", () => {
    expect(buildContinuousCaptureSystem()).toMatch(/pau_reply/);
  });
});

describe("#467: the stream client hands a Skeleton update to the chat as soon as it arrives", () => {
  it("calls onDocument for a document line, before the answer is done", async () => {
    const enc = new TextEncoder();
    let ctl!: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({ start: (c) => void (ctl = c) });
    const orig = globalThis.fetch;
    globalThis.fetch = (async () => new Response(body, { status: 200, headers: { "content-type": "application/x-ndjson" } })) as typeof fetch;
    const got: string[] = [];
    const p = fetchPauAnswer("/x", {}, {}, { onDocument: (d) => void got.push(String((d as { title?: string }).title)), onReply: () => void got.push("reply") });
    await new Promise((r) => setTimeout(r, 5));
    ctl.enqueue(enc.encode(`${JSON.stringify({ type: "document", docUpdated: true, document: { title: "T" } })}\n`));
    ctl.enqueue(enc.encode(`${JSON.stringify({ type: "reply", paras: ["Hi."] })}\n`));
    ctl.enqueue(enc.encode(`${JSON.stringify({ type: "done", paras: ["Hi."] })}\n`));
    ctl.close();
    await p;
    globalThis.fetch = orig;
    expect(got).toEqual(["T", "reply"]);
  });
});

describe("#470: a line the bookkeeping could not classify is kept as an idea note", () => {
  it("clarify keeps the student's words as a note and places no sentence", () => {
    const message = "Maybe something about how tired kids get, not sure.";
    const planned = planContinuousDocumentOps({
      doc,
      studentMessage: message,
      payload: parseContinuousTurnOutput({ paras: ["ok"], paragraphIntent: "clarify", targetSectionId: "intro" }),
    });
    expect(planned.studentOps).toEqual([]);
    const notes = planned.pauOps.filter((o) => o.type === "set_section_notes") as { notes: { text: string }[] }[];
    expect(notes.flatMap((o) => o.notes.map((n) => n.text))).toEqual([message]);
  });
});

describe("#470: a vague line is an idea note on a paper that already has notes, too", () => {
  const withNote = {
    ...doc,
    sections: [{ ...(doc as unknown as { sections: object[] }).sections[0], notes: [{ id: "n1", text: "Rest matters for learning.", addressed: false, tone: "idea", updatedAt: "", updatedBy: "student" }] }],
  } as unknown as SharedPaperDocument;
  const message = "Something about how the day feels when you are tired, I think.";
  const textsOf = (updates: object[]) => {
    const planned = planContinuousDocumentOps({
      doc: withNote,
      studentMessage: message,
      payload: parseContinuousTurnOutput({ paras: ["ok"], paragraphIntent: "brainstorm_note", targetSectionId: "intro", noteUpdates: updates }),
    });
    const ops = planned.pauOps.filter((o) => o.type === "set_section_notes") as { notes: { text: string }[] }[];
    return ops.flatMap((o) => o.notes.map((n) => n.text));
  };

  it("a note update that only settles an older note does not stand in for the line", () => {
    expect(textsOf([{ action: "settle_direction", sectionId: "intro", noteId: "n1", text: "" }])).toContain(message);
  });

  it("a note update with no text does not stand in for the line", () => {
    expect(textsOf([{ action: "add_idea", sectionId: "intro", noteId: "", text: "" }])).toContain(message);
    expect(textsOf([{ action: "replace_direction", sectionId: "intro", noteId: "", text: "  " }])).toContain(message);
  });

  it("when the bookkeeping already saved the idea in its own text, the line is not saved twice", () => {
    const texts = textsOf([{ action: "add_idea", sectionId: "intro", noteId: "", text: "Tiredness changes how the school day feels." }]);
    expect(texts).toContain("Tiredness changes how the school day feels.");
    expect(texts).not.toContain(message);
  });
});
