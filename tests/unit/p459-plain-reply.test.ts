import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { runContinuousTurn, type ModelCall } from "@/lib/coach/continuous-run";
import { buildContinuousCaptureSystem, buildContinuousCoachSystem } from "@/lib/coach/continuous-turn";
import type { SharedPaperDocument } from "@/lib/papers/shared-document";

// Audit PR order: split Pau's student-facing reply from the bookkeeping. Her reply is plain
// conversational text (no JSON form), and the Skeleton bookkeeping is its own small call. That also
// sets up streaming, which needs plain text.

const doc = {
  v: 1, paperId: "p", version: 1, title: "t", titleUpdatedBy: "pau",
  sections: [{ id: "intro", title: "intro with a thesis", role: "intro", order: 0, status: "open", prose: "", sentences: [], notes: [], sectionVersion: 1, lastStudentEditAt: null, updatedAt: "", updatedBy: "pau" }],
  updatedAt: "", updatedBy: "pau",
} as unknown as SharedPaperDocument;

const stats = () => ({ usedFallback: false, retried: false, modelMs: 0, calls: 0, promptChars: 0, failure: null as string | null });
const base = (call: ModelCall) => ({
  call,
  replySystem: buildContinuousCoachSystem(),
  captureSystem: buildContinuousCaptureSystem(),
  replyUser: { student_message: "Phones distract me." },
  captureUser: { student_message: "Phones distract me." },
  doc,
  message: "Phones distract me.",
  priorStudentTexts: [] as string[],
  effort: "none" as const,
  replyMs: 5000,
  retryMs: 3000,
  clean: (p: string[]) => p,
  stats: stats(),
});

describe("the reply is plain text; the bookkeeping is its own call", () => {
  it("asks for Pau's reply with no response schema, and for the bookkeeping with the capture schema", async () => {
    const seen: { schema: string | null; system: string }[] = [];
    const call: ModelCall = async (a) => {
      seen.push({ schema: a.schema?.name ?? null, system: a.system });
      if (a.schema?.name === "continuous_capture") return { ok: true, text: JSON.stringify({ paragraphIntent: "brainstorm_note", targetSectionId: "intro", noteUpdates: [] }) };
      return { ok: true, text: "That's a real problem for a lot of students.\n\nWhat does it look like in your class?" };
    };
    const out = await runContinuousTurn(base(call));
    expect(seen.filter((s) => s.schema === null)).toHaveLength(1);
    expect(seen.filter((s) => s.schema === "continuous_capture")).toHaveLength(1);
    expect(seen.some((s) => s.schema === "pau_reply")).toBe(false);
    expect(out.paras).toEqual(["That's a real problem for a lot of students.", "What does it look like in your class?"]);
    expect(out.payload.paragraphIntent).toBe("brainstorm_note");
    expect(out.failed).toBe(false);
  });

  it("the reply call never carries the bookkeeping form, and the bookkeeping call never writes Pau's words", async () => {
    const systems: Record<string, string> = {};
    const call: ModelCall = async (a) => {
      systems[a.schema?.name ?? "reply"] = a.system;
      return a.schema ? { ok: true, text: "{}" } : { ok: true, text: "Okay." };
    };
    await runContinuousTurn(base(call));
    expect(systems.reply).not.toMatch(/targetSectionId|noteUpdates|paragraphIntent|studentTextToPlace/);
    expect(systems.continuous_capture).toMatch(/never write to the student/i);
  });

  it("a plain reply the model fails to give is retried once, then an honest error, and the bookkeeping is still read", async () => {
    let replies = 0;
    const call: ModelCall = async (a) => {
      if (a.schema?.name === "continuous_capture") return { ok: true, text: JSON.stringify({ paragraphIntent: "none" }) };
      replies += 1;
      return { ok: false, reason: "timeout" };
    };
    const out = await runContinuousTurn(base(call));
    expect(replies).toBe(2);
    expect(out.failed).toBe(true);
  });

  it("strips list and markdown marks through the route's own cleanup, not a JSON parse", async () => {
    const call: ModelCall = async (a) => (a.schema ? { ok: true, text: "{}" } : { ok: true, text: "One idea.\n\nAnother idea." });
    const out = await runContinuousTurn({ ...base(call), clean: (p) => p.map((x) => x.toUpperCase()) });
    expect(out.paras).toEqual(["ONE IDEA.", "ANOTHER IDEA."]);
  });
});

describe("source: no reply form remains", () => {
  it("continuous-turn.ts no longer defines a reply schema", () => {
    expect(readFileSync("lib/coach/continuous-turn.ts", "utf8")).not.toContain("CONTINUOUS_REPLY_SCHEMA");
  });
  it("grok.ts has a plain-text call that sets no response format", () => {
    const s = readFileSync("lib/ai/grok.ts", "utf8");
    expect(s).toContain("export async function grokChatText");
  });
  it("the continuous route sends Pau's reply through the plain-text call", () => {
    const s = readFileSync("app/api/papers/[paperId]/coach/answer/route.ts", "utf8");
    expect(s).toContain("grokChatText(");
  });
});
