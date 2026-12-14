import { describe, expect, it } from "vitest";
import { runContinuousTurn, type ModelCall } from "@/lib/coach/continuous-run";
import { buildContinuousCaptureSystem, parseContinuousTurnOutput, planContinuousDocumentOps } from "@/lib/coach/continuous-turn";
import { fetchPauAnswer } from "@/lib/coach/pau-stream-client";
import type { SharedPaperDocument } from "@/lib/papers/shared-document";

// #467: the student's sentence landed seconds after Pau's reply, because the bookkeeping call waited for her
// reply to finish. Saving the student's words is app work (North Star NS-23), so it now starts with the reply.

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

describe("#467: the bookkeeping call starts with Pau's reply, not after it", () => {
  it("is sent before her reply has finished", async () => {
    const order: string[] = [];
    let finishReply: () => void = () => undefined;
    const replyDone = new Promise<void>((r) => (finishReply = r));
    const call: ModelCall = async (a) => {
      if (a.schema) {
        order.push("capture start");
        finishReply();
        return { ok: true, text: captureJson };
      }
      order.push("reply start");
      await replyDone;
      order.push("reply end");
      return { ok: true, text: "Good line." };
    };
    const out = await runContinuousTurn(base(call));
    expect(order).toEqual(["reply start", "capture start", "reply end"]);
    expect(out.payload.paragraphIntent).toBe("paper_sentence");
  });

  it("hands the saved result to onCapture as soon as it is ready, before her reply is announced", async () => {
    const events: string[] = [];
    let finishReply: () => void = () => undefined;
    const replyDone = new Promise<void>((r) => (finishReply = r));
    const call: ModelCall = async (a) => {
      if (a.schema) return { ok: true, text: captureJson };
      await replyDone;
      return { ok: true, text: "Good line." };
    };
    const run = runContinuousTurn(
      base(call, {
        onCapture: (p: { paragraphIntent: string }) => {
          events.push(`capture:${p.paragraphIntent}`);
          finishReply();
        },
        onReply: () => void events.push("reply"),
      }),
    );
    await run;
    expect(events).toEqual(["capture:paper_sentence", "reply"]);
  });

  it("reads the same context Pau reads and does not wait on her words", async () => {
    let captureUser = "";
    const call: ModelCall = async (a) => {
      if (a.schema) {
        captureUser = a.user;
        return { ok: true, text: captureJson };
      }
      return { ok: true, text: "Good line." };
    };
    await runContinuousTurn(base(call, { captureUser: { conversation: [{ who: "pau", text: "Write the first sentence." }], student_message: SENTENCE } }));
    const sent = JSON.parse(captureUser) as Record<string, unknown>;
    expect(sent.conversation).toEqual([{ who: "pau", text: "Write the first sentence." }]);
    expect("pau_reply" in sent).toBe(false);
    expect(Object.keys(sent).at(-1)).toBe("student_message");
  });

  it("still saves the student's sentence when Pau's reply fails", async () => {
    const call: ModelCall = async (a) => (a.schema ? { ok: true, text: captureJson } : { ok: false, reason: "timeout" });
    const out = await runContinuousTurn(base(call));
    expect(out.failed).toBe(true);
    expect(out.payload.paragraphIntent).toBe("paper_sentence");
  });

  it("the bookkeeping instructions no longer depend on her reply", () => {
    expect(buildContinuousCaptureSystem()).not.toMatch(/pau_reply/);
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
