import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { runContinuousTurn, type ModelCall } from "@/lib/coach/continuous-run";
import { captureInputFor, replyInputFor } from "@/lib/coach/continuous-input";
import { buildContinuousCaptureSystem } from "@/lib/coach/continuous-turn";
import { fetchPauAnswer } from "@/lib/coach/pau-stream-client";
import type { SharedPaperDocument } from "@/lib/papers/shared-document";

const read = (p: string) => readFileSync(p, "utf8");

const doc = {
  v: 1, paperId: "p", version: 1, title: "t", titleUpdatedBy: "pau",
  sections: [{ id: "intro", title: "intro with a thesis", role: "intro", order: 0, status: "open", prose: "", sentences: [], notes: [], sectionVersion: 1, lastStudentEditAt: null, updatedAt: "", updatedBy: "pau" }],
  updatedAt: "", updatedBy: "pau",
} as unknown as SharedPaperDocument;
const stats = () => ({ usedFallback: false, retried: false, modelMs: 0, calls: 0, promptChars: 0, failure: null as string | null });
const SENTENCE = "A four-day school week could give students more time to rest and recharge.";
const base = (call: ModelCall, extra: Record<string, unknown> = {}) => ({
  call,
  replySystem: "R",
  captureSystem: buildContinuousCaptureSystem(),
  replyUser: { student_message: SENTENCE },
  captureUser: { student_message: SENTENCE, conversation: [] },
  doc,
  message: SENTENCE,
  priorStudentTexts: [] as string[],
  effort: "none" as const,
  replyMs: 5000,
  retryMs: 3000,
  clean: (p: string[]) => p,
  stats: stats(),
  ...extra,
});
const captureJson = JSON.stringify({ paragraphIntent: "paper_sentence", targetSectionId: "intro", studentTextToPlace: SENTENCE });

// #460: the bookkeeping call must judge the turn the way Pau did, so it reads what she read and what she said.
describe("#460: the bookkeeping call sees what Pau saw and what she said", () => {
  it("builds its input from the same conversation, progress and newest message as Pau's", () => {
    const turns = [
      { who: "pau" as const, text: "What else should the intro say?" },
      { who: "student" as const, text: "Phones distract me." },
      { who: "pau" as const, text: "Say more about that. What does it look like in class?" },
    ];
    const args = { section: "intro with a thesis", ask: "Say more about that.", message: SENTENCE, block: "ctx", skeleton: { s: 1 }, progress: { sections: [] }, turns };
    const reply = replyInputFor(args);
    const cap = captureInputFor(args);
    expect(cap.conversation).toEqual(reply.conversation);
    expect(cap.progress).toEqual(reply.progress);
    expect(cap.skeleton).toEqual(reply.skeleton);
    expect(cap.coach_asked).toEqual(reply.coach_asked);
    expect(cap.student_message).toBe(SENTENCE);
    expect(Object.keys(cap)).not.toContain("paper_context");
  });

  it("runs after Pau's reply and receives her final words", async () => {
    const order: string[] = [];
    let captureUser = "";
    const call: ModelCall = async (a) => {
      if (a.schema) {
        order.push("capture");
        captureUser = a.user;
        return { ok: true, text: captureJson };
      }
      order.push("reply");
      return { ok: true, text: "That's another good line for the intro.\n\nWhat comes after it?" };
    };
    const out = await runContinuousTurn(base(call));
    expect(order).toEqual(["reply", "capture"]);
    const sent = JSON.parse(captureUser) as { pau_reply?: string[]; student_message: string };
    expect(sent.pau_reply).toEqual(["That's another good line for the intro.", "What comes after it?"]);
    expect(Object.keys(sent).at(-1)).toBe("student_message");
    expect(out.payload.paragraphIntent).toBe("paper_sentence");
  });

  it("gives the bookkeeping call the reply that survived review, not the draft that was redone", async () => {
    let captureUser = "";
    let n = 0;
    const call: ModelCall = async (a) => {
      if (a.schema) {
        captureUser = a.user;
        return { ok: true, text: "{}" };
      }
      n += 1;
      return { ok: true, text: n === 1 ? "The conclusion is finished, nice." : "Your conclusion has no sentences yet. What should it say?" };
    };
    const conclusionDoc = { ...doc, sections: [{ ...(doc.sections[0] as object), id: "conclusion", title: "conclusion", role: "conclusion" }] } as unknown as SharedPaperDocument;
    await runContinuousTurn(base(call, { doc: conclusionDoc, message: "ok" }));
    expect((JSON.parse(captureUser) as { pau_reply: string[] }).pau_reply.join(" ")).toMatch(/no sentences yet/);
  });

  it("still reads the student's message when Pau's reply failed, so a sentence is not lost", async () => {
    let captureUser = "";
    const call: ModelCall = async (a) => {
      if (a.schema) {
        captureUser = a.user;
        return { ok: true, text: captureJson };
      }
      return { ok: false, reason: "timeout" };
    };
    const out = await runContinuousTurn(base(call));
    expect(out.failed).toBe(true);
    expect(out.payload.paragraphIntent).toBe("paper_sentence");
    expect((JSON.parse(captureUser) as { pau_reply?: string[] }).pau_reply ?? []).toEqual([]);
  });

  it("the bookkeeping instructions treat a complete sentence in the student's words as their sentence and say how to use pau_reply", () => {
    const sys = buildContinuousCaptureSystem();
    expect(sys).toMatch(/pau_reply/);
    expect(sys).toMatch(/complete sentence/i);
    expect(sys).toMatch(/never write to the student/i);
  });
});

describe("streaming: the reply call can send its words as they are written", () => {
  it("hands onDelta to the reply call only, and reports a reset before an attempt that replaces streamed text", async () => {
    const events: string[] = [];
    let calls = 0;
    const call: ModelCall = async (a) => {
      if (a.schema) {
        expect(a.onDelta).toBeUndefined();
        return { ok: true, text: "{}" };
      }
      calls += 1;
      a.onDelta?.(calls === 1 ? "Half a thou" : "Second try");
      return calls === 1 ? { ok: false, reason: "stream_failed" } : { ok: true, text: "Second try works." };
    };
    const out = await runContinuousTurn(
      base(call, {
        onDelta: (t: string) => events.push(`delta:${t}`),
        onReset: () => events.push("reset"),
        onReply: (p: string[]) => events.push(`reply:${p.join("|")}`),
      }),
    );
    expect(out.paras).toEqual(["Second try works."]);
    expect(events[0]).toBe("delta:Half a thou");
    expect(events).toContain("reset");
    expect(events.join(",")).toMatch(/reset,delta:Second try/);
    expect(events.at(-1)).toBe("reply:Second try works.");
  });

  it("announces the final reply before the bookkeeping call starts, so the Skeleton waits on capture and the words do not", async () => {
    const order: string[] = [];
    const call: ModelCall = async (a) => {
      if (a.schema) {
        order.push("capture");
        return { ok: true, text: "{}" };
      }
      return { ok: true, text: "Hello." };
    };
    await runContinuousTurn(base(call, { onReply: () => order.push("reply-event") }));
    expect(order).toEqual(["reply-event", "capture"]);
  });

  it("a reply that failed twice is announced as the honest error, never as partial text", async () => {
    let announced: string[] = [];
    const call: ModelCall = async (a) => {
      if (a.schema) return { ok: true, text: "{}" };
      a.onDelta?.("Partial");
      return { ok: false, reason: "stream_failed" };
    };
    const out = await runContinuousTurn(base(call, { onReply: (p: string[]) => (announced = p) }));
    expect(out.failed).toBe(true);
    expect(announced).toEqual(out.paras);
    expect(announced.join(" ")).not.toMatch(/Partial/);
  });

  it("grok.ts has a streaming plain-text call that sets no response format and reports a failure partway", () => {
    const s = read("lib/ai/grok.ts");
    expect(s).toContain("export async function grokChatTextStream");
    expect(s).toMatch(/stream:\s*true/);
    expect(s).toContain("stream_failed");
  });

  it("the route streams the reply's words only when no copy or paste check could pull them back", () => {
    const s = read("app/api/papers/[paperId]/coach/answer/route.ts");
    expect(s).toContain("grokChatTextStream(");
    expect(s).toMatch(/type:\s*"delta"/);
    expect(s).toMatch(/type:\s*"reset"/);
    expect(s).toMatch(/type:\s*"reply"/);
  });
});

function ndjsonResponse(lines: unknown[], gapMs = 0) {
  const enc = new TextEncoder();
  return new Response(
    new ReadableStream({
      async start(c) {
        for (const l of lines) {
          if (gapMs) await new Promise((r) => setTimeout(r, gapMs));
          c.enqueue(enc.encode(`${JSON.stringify(l)}\n`));
        }
        c.close();
      },
    }),
    { headers: { "content-type": "application/x-ndjson" } },
  );
}

describe("browser side: fetchPauAnswer passes the streamed words along", () => {
  it("calls onDelta for each piece, onReset, onReply, and resolves with the done answer", async () => {
    const seen: string[] = [];
    const orig = globalThis.fetch;
    globalThis.fetch = (async () =>
      ndjsonResponse([
        { type: "delta", text: "Hel" },
        { type: "delta", text: "lo there." },
        { type: "reset" },
        { type: "delta", text: "Hi." },
        { type: "reply", paras: ["Hi."] },
        { type: "done", paras: ["Hi."], docUpdated: true },
      ])) as typeof fetch;
    try {
      const ans = await fetchPauAnswer("/x", { message: "m" }, {}, { onDelta: (t) => seen.push(`d:${t}`), onReset: () => seen.push("reset"), onReply: (p) => seen.push(`r:${p.join("|")}`) });
      expect(seen).toEqual(["d:Hel", "d:lo there.", "reset", "d:Hi.", "r:Hi."]);
      expect(ans?.paras).toEqual(["Hi."]);
    } finally {
      globalThis.fetch = orig;
    }
  });

  it("returns null when the stream ends without a done line (the chat then shows its own error)", async () => {
    const orig = globalThis.fetch;
    globalThis.fetch = (async () => ndjsonResponse([{ type: "delta", text: "Partial" }])) as typeof fetch;
    try {
      const ans = await fetchPauAnswer("/x", { message: "m" }, {}, { onDelta: () => undefined });
      expect(ans).toBeNull();
    } finally {
      globalThis.fetch = orig;
    }
  });
});

describe("the chat shows streamed words and replaces them with the final reply", () => {
  it("keeps streamed paragraphs in state and clears them when the answer is in", () => {
    const s = read("components/stages/chat/continuous-coach-chat.tsx");
    expect(s).toMatch(/onDelta/);
    expect(s).toMatch(/onReset/);
    expect(s).toMatch(/onReply/);
    expect(s).toMatch(/streamedParas/);
  });
});
