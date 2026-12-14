import { describe, expect, it, vi } from "vitest";
import { replyInputFor, captureInputFor } from "@/lib/coach/continuous-input";

// P465 #1: the wait before Pau's first word. Her requests are sent to the same model server every turn of a
// paper (so her long, unchanging start is already computed), and what she reads puts what changes least first.

describe("model requests are routed to one server per paper", () => {
  let seen: { body: Record<string, unknown>; opts: { headers?: Record<string, string> } }[] = [];

  async function fresh() {
    vi.resetModules();
    seen = [];
    process.env.GROK_API_KEY = "test-key";
    vi.doMock("openai", () => {
      class FakeOpenAI {
        chat = {
          completions: {
            create: async (body: Record<string, unknown>, opts: { headers?: Record<string, string> }) => {
              seen.push({ body, opts });
              if (body.stream) {
                return (async function* () {
                  yield { choices: [{ delta: { content: "Hello there." } }], usage: null };
                  yield { choices: [{ delta: {} }], usage: { prompt_tokens_details: { cached_tokens: 900 } } };
                })();
              }
              return { choices: [{ message: { content: "Hello there." } }] };
            },
          },
        };
      }
      return { default: FakeOpenAI };
    });
    return import("@/lib/ai/grok");
  }

  it("a streamed reply sends the paper's conversation id as x-grok-conv-id", async () => {
    const grok = await fresh();
    const res = await grok.grokChatTextStream({ model: grok.MODEL_FAST ?? ("grok-4.3" as never), system: "s", user: "u", conversationId: "paper-1", onDelta: () => undefined });
    expect(res.ok).toBe(true);
    expect(seen[0]!.opts.headers?.["x-grok-conv-id"]).toBe("paper-1");
  });

  it("a plain reply and the bookkeeping call send the same id", async () => {
    const grok = await fresh();
    await grok.grokChatText({ model: "grok-4.3" as never, system: "s", user: "u", conversationId: "paper-1" });
    await grok.grokChatJson({ model: "grok-4.3" as never, system: "s", user: "u", conversationId: "paper-1", jsonSchema: { name: "x", schema: { type: "object" } } });
    expect(seen.map((x) => x.opts.headers?.["x-grok-conv-id"])).toEqual(["paper-1", "paper-1"]);
  });

  it("sends no routing header when there is no id", async () => {
    const grok = await fresh();
    await grok.grokChatText({ model: "grok-4.3" as never, system: "s", user: "u" });
    expect(seen[0]!.opts.headers?.["x-grok-conv-id"]).toBeUndefined();
  });
});

describe("what Pau reads puts the slowest-changing part first", () => {
  const base = {
    section: "Introduction",
    ask: "What is your main point?",
    message: "Phones distract me.",
    block: "ASSIGNMENT: argue about phones.\nREQUIREMENTS: 1,000 words, APA 7.\n".repeat(20),
    skeleton: { title: "Phones", sections: [{ id: "intro", notes: [] }] },
    progress: { next: "intro" },
    turns: [{ who: "pau" as const, text: "Hi, what is your topic?" }],
  };

  it("paper_context comes first and the student's message is still last", () => {
    expect(Object.keys(replyInputFor(base)).join(",")).toBe(
      "paper_context,skeleton,progress,section,coach_asked,conversation,student_message",
    );
  });

  it("two consecutive turns share everything up to where the conversation actually changes", () => {
    const a = JSON.stringify(replyInputFor(base));
    const b = JSON.stringify(
      replyInputFor({
        ...base,
        section: "Body 1",
        ask: "Which example do you want to use?",
        message: "I want to use my school.",
        turns: [...base.turns, { who: "student" as const, text: "Phones distract me." }, { who: "pau" as const, text: "Which example do you want to use?" }],
      }),
    );
    let n = 0;
    while (n < a.length && a[n] === b[n]) n += 1;
    // paper_context, skeleton and progress are all inside the shared start, not cut off by section or coach_asked.
    expect(n).toBeGreaterThan(JSON.stringify(base.block).length + JSON.stringify(base.skeleton).length);
  });

  it("the bookkeeping input keeps the same order (shared start, student message last)", () => {
    expect(Object.keys(captureInputFor(base)).join(",")).toBe("skeleton,progress,section,coach_asked,conversation,student_message");
  });
});
