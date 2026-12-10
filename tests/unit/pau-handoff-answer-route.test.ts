/**
 * #327: Skeleton handoff must coach the quoted sentence, not the paper's stance
 * or the structured reading-point answer template.
 */
import { describe, expect, it, vi } from "vitest";
import { COACH_ANSWER_STRUCTURED } from "@/lib/coach/answer";

const PAPER_ID = "ed22e8a2-1111-4111-8111-111111111111";
const FOCUS = "The weather in Toronto is cold in February.";
const STANCE =
  "Informed consent must explain the chance of receiving an inactive pill. Safety monitoring should let participants who worsen leave and get treatment.";
const calls: { system: string; user: string }[] = [];
const replies: unknown[] = [];

vi.mock("next/server", async (orig) => ({
  ...(await orig<typeof import("next/server")>()),
  after: () => undefined,
}));
vi.mock("@/lib/demo/session-server", () => ({ getDemoSession: async () => null }));
vi.mock("@/lib/env", async (orig) => ({
  ...(await orig<typeof import("@/lib/env")>()),
  hasSupabaseConfig: () => true,
}));
vi.mock("@/lib/server/paper-context/store", () => ({
  loadPauContextBlock: async () => ({
    block: `Their early take (their words): "${STANCE}"\nStage 2 Body (locked, their words): consent | safety monitoring | placebo`,
    ctx: {
      summaries: [{ kind: "knowledge", title: "qa149 long", points: STANCE.split(". ").filter(Boolean) }],
    },
  }),
  loadPaperContextBlock: async () => ({ block: STANCE, ctx: null }),
}));
vi.mock("@/lib/server/ghost/store", () => ({ readGhost: async () => null, backfillGhost: async () => undefined }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getClaims: async () => ({ data: { claims: { sub: "u" } }, error: null }) },
    from: () => {
      const q: Record<string, unknown> = {
        select: () => q,
        eq: () => q,
        maybeSingle: async () => ({ data: { id: PAPER_ID }, error: null }),
      };
      return q;
    },
  }),
}));
vi.mock("@/lib/ai/grok", async (orig) => ({
  ...(await orig<typeof import("@/lib/ai/grok")>()),
  grokChatJson: async (args: { system: string; user: string }) => {
    calls.push({ system: args.system, user: args.user });
    return { ok: true, model: "m", text: JSON.stringify(replies.shift() ?? { paras: [] }) };
  },
}));

const QA_TEMPLATE = [
  "A focus sentence lands clearest when each clause names one concrete limit and links it straight to a reading point. Your version packs three ideas; split or trim so the sentence points exactly where the section will go.",
  `From your reading, qa149 long: ${STANCE}`,
  "Which of those three pieces do you want the sentence to carry first?",
];

async function post(message: string) {
  const { POST } = await import("@/app/api/papers/[paperId]/coach/answer/route");
  const req = new Request("http://x", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      mode: "answer",
      stage: 2,
      message,
      ask: "Coach only on revising the focus sentence in this section.",
      section: "Body",
      notes: `Focus sentence (3): "${FOCUS}"`,
      focus: { sentence: FOCUS, before: "Winters are long.", after: "People stay inside.", sectionTitle: "Body" },
    }),
  });
  return (await (await POST(req, { params: Promise.resolve({ paperId: PAPER_ID }) })).json()) as { paras: string[] };
}

describe("coach/answer Skeleton handoff (#327)", () => {
  it("puts the focus sentence at the top and skips stance and reading-point templates", async () => {
    calls.length = 0;
    replies.push({ paras: ["That sentence states one fact about February. Which word do you want a reader to feel?"] });
    const r = await post("How can I make this clearer?");
    expect(calls).toHaveLength(1);
    const prompt = `${calls[0]!.system}\n${calls[0]!.user}`;
    expect(calls[0]!.user.startsWith(`FOCUS SENTENCE: "${FOCUS}"`)).toBe(true);
    expect(prompt).toContain(FOCUS);
    expect(prompt).not.toContain("readingPoints");
    expect(prompt).not.toContain(COACH_ANSWER_STRUCTURED.slice(0, 40));
    expect(prompt).not.toContain("Their early take");
    expect(prompt).not.toContain("Informed consent");
    expect(prompt).not.toContain("Safety monitoring");
    expect(prompt).not.toContain("HIDDEN GUIDANCE");
    expect(r.paras.join(" ")).toContain("February");
    expect(r.paras.join(" ")).not.toMatch(/packs three ideas|from your reading|reading point/i);
  });

  it("does not return stance or reading-point template phrases for a handoff", async () => {
    calls.length = 0;
    replies.push({ paras: QA_TEMPLATE });
    const r = await post("How can I make this clearer?");
    const text = r.paras.join("\n");
    expect(text).not.toMatch(/packs three ideas/i);
    expect(text).not.toMatch(/from your reading/i);
    expect(text).not.toMatch(/reading point/i);
    expect(text).not.toMatch(/focus sentence lands/i);
    expect(text).not.toMatch(/which of those three pieces/i);
    expect(text).not.toContain("Informed consent");
    expect(text).not.toContain("Safety monitoring");
    expect(text.length).toBeGreaterThan(0);
  });
});
