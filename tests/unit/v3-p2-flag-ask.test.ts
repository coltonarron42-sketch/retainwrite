// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { FlowChecksStage, explainFlagLocally } from "@/components/stages/flow-checks/flow-checks-stage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollIntoView = function () {};

const PAPER_ID = "0368aa9c-2222-4222-8222-222222222222";
const FORMATTING_LEAK = "Formatting sets up three parts";
const grokCalls: { system: string; user: string }[] = [];
const grokReplies: unknown[] = [];

vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: () => undefined }));
vi.mock("@/lib/demo/session-server", () => ({ getDemoSession: async () => null }));
vi.mock("@/lib/env", async (orig) => ({ ...(await orig<typeof import("@/lib/env")>()), hasSupabaseConfig: () => true }));
vi.mock("@/lib/server/paper-context/store", () => ({
  loadPauContextBlock: async () => ({
    block: "Assignment: remote work productivity essay. Required sources: Bloom 2024.",
    ctx: { readings: [{ title: "Bloom 2024", text: "Remote workers completed 13% more tasks." }] },
  }),
  loadPaperContextBlock: async () => ({
    block: "Assignment: remote work productivity essay. Required sources: Bloom 2024.",
    ctx: { readings: [{ title: "Bloom 2024", text: "Remote workers completed 13% more tasks." }] },
  }),
}));
vi.mock("@/lib/server/ghost/store", () => ({ readGhost: async () => null, backfillGhost: async () => undefined }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getClaims: async () => ({ data: { claims: { sub: "u-flag" } }, error: null }) },
    from: () => {
      const q: Record<string, unknown> = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: { id: PAPER_ID }, error: null }) };
      return q;
    },
  }),
}));
vi.mock("@/lib/ai/grok", async (orig) => ({
  ...(await orig<typeof import("@/lib/ai/grok")>()),
  grokChatJson: async (args: { system: string; user: string }) => {
    grokCalls.push({ system: args.system, user: args.user });
    return { ok: true, model: "m", text: JSON.stringify(grokReplies.shift() ?? { paras: [] }) };
  },
}));

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function unmount() {
  if (root) {
    act(() => root!.unmount());
    root = null;
  }
  host?.remove();
  host = null;
}

async function flush(ms = 35) {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}

function setBox(el: HTMLTextAreaElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

type TestFlag = Parameters<typeof explainFlagLocally>[0];

function makeFlag(over: Partial<TestFlag> & Pick<TestFlag, "id" | "type" | "reason" | "context">): TestFlag {
  return {
    suggestion: null,
    structureNote: null,
    leadIn: null,
    exampleSentence: null,
    exampleProtected: false,
    sectionKey: "body1",
    sectionTitle: "Body 1",
    ...over,
  };
}

function stubStage(session: Record<string, unknown>, onCoach?: () => Response) {
  const advanceBodies: Record<string, unknown>[] = [];
  const autosaveCalls: string[] = [];
  const coachBodies: Record<string, unknown>[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/autosave")) {
        autosaveCalls.push(url);
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (url.includes("/flow-checks/open")) return new Response(JSON.stringify(session), { status: 200 });
      if (url.includes("/flow-checks/advance")) {
        advanceBodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
        return new Response(JSON.stringify({ ok: true, phase: "flow_clean", message: "Your flow looks clean." }), { status: 200 });
      }
      if (url.includes("/coach/answer")) {
        coachBodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
        return onCoach ? onCoach() : new Response(JSON.stringify({ paras: [] }), { status: 200 });
      }
      if (url.includes("/coaching-examples")) return new Response(JSON.stringify({ examples: [] }), { status: 200 });
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }),
  );
  return { advanceBodies, autosaveCalls, coachBodies };
}

async function mountAndSend(
  boxSel: string,
  btnSel: string,
  text: string,
  laterStep: "flow_checks" | "formatting" = "flow_checks",
) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(createElement(FlowChecksStage, { paperId: PAPER_ID, laterStep }));
  });
  await flush();
  const box = host.querySelector(boxSel) as HTMLTextAreaElement;
  const btn = host.querySelector(btnSel) as HTMLButtonElement;
  await act(async () => setBox(box, text));
  await act(async () => btn.click());
  await flush();
  return host.querySelector("[data-flow-pau-reply]")?.textContent ?? "";
}

beforeEach(() => {
  localStorage.clear();
  grokCalls.length = 0;
  grokReplies.length = 0;
});

afterEach(() => {
  unmount();
  vi.unstubAllGlobals();
});

describe("v3-p2 flag Ask box (#398 item 1)", () => {
  const citationClaimFlag = makeFlag({
    id: "flag-cite-claim",
    type: "citation_claim",
    reason: "This statistic needs a named study or source to back it up.",
    suggestion: "Name the study for the 13% productivity gain.",
    context: {
      prev: "Many teams shifted online after 2020.",
      current: "Remote workers completed 13% more tasks per week.",
      next: "Managers tracked ticket closures across two quarters.",
    },
  });

  const citationCountFlag = makeFlag({
    id: "flag-cite-count",
    type: "citation_count",
    reason: "Your assignment asks for at least three cited sources and you currently cite one.",
    sectionKey: "body2",
    sectionTitle: "Body 2",
    context: { current: "Hybrid schedules also lowered office turnover costs." },
  });

  const thesisFlag = makeFlag({
    id: "flag-thesis",
    type: "thesis_support",
    reason: "Tie this paragraph detail back to your central claim about worker autonomy.",
    structureNote: "Show how flexible hours connect to your main argument.",
    context: { current: "Teams saved forty minutes each morning without a commute." },
  });

  const transitionFlag = makeFlag({
    id: "flag-trans",
    type: "transition",
    reason: "Add a bridge showing how commute savings lead into fewer sick days.",
    suggestion: "Signal the cause-and-effect link from the prior sentence.",
    sectionKey: "body2",
    sectionTitle: "Body 2",
    context: {
      prev: "Commute time dropped to zero for remote staff.",
      current: "Sick days fell sharply over the winter quarter.",
    },
  });

  it("answers citation_claim Ask via /coach/answer with flagContext, never Formatting copy, zero saves", async () => {
    const net = stubStage({ ok: true, phase: "flag", flag: citationClaimFlag }, () =>
      new Response(
        JSON.stringify({ paras: ["This flag is asking where the 13% figure comes from so a reader can verify it. Which study gave you that number?"] }),
        { status: 200 },
      ),
    );
    const reply = await mountAndSend("[data-flow-panel-reply]", "[data-flow-panel-send]", "What does this flag mean?");
    expect(net.coachBodies).toHaveLength(1);
    expect(net.coachBodies[0]?.flagContext).toMatchObject({
      id: "flag-cite-claim",
      type: "citation_claim",
      reason: citationClaimFlag.reason,
      current: citationClaimFlag.context.current,
    });
    expect(reply).toContain("13%");
    expect(reply).not.toContain(FORMATTING_LEAK);
    expect(net.advanceBodies).toEqual([]);
    expect(net.autosaveCalls).toEqual([]);
  });

  it("shows the honest error on a citation_count Why question when /coach/answer fails, never Formatting, canned or prose-box copy", async () => {
    const net = stubStage({ ok: true, phase: "flag", flag: citationCountFlag }, () =>
      new Response(JSON.stringify({ error: "busy" }), { status: 500 }),
    );
    const reply = await mountAndSend("[data-flow-panel-reply]", "[data-flow-panel-send]", "Why do I need a citation here?");
    expect(net.coachBodies).toHaveLength(1);
    expect(net.coachBodies[0]?.flagContext).toMatchObject({ id: "flag-cite-count", type: "citation_count", reason: citationCountFlag.reason });
    expect(reply).toContain("Sorry, I couldn't answer that just now. Please send it again in a moment.");
    expect(reply).not.toContain(FORMATTING_LEAK);
    expect(reply).not.toContain("Your updated sentence");
    expect(net.advanceBodies).toEqual([]);
    expect(net.autosaveCalls).toEqual([]);
  });

  it("shows the honest error, not a canned flag explanation, when the model returns nothing", async () => {
    const thesisLocal = explainFlagLocally(thesisFlag, "What does this flag mean?");
    expect(thesisLocal).toContain("central claim about worker autonomy");
    expect(thesisLocal).not.toContain(FORMATTING_LEAK);

    const transLocal = explainFlagLocally(transitionFlag, "What does this flag mean?");
    expect(transLocal).toContain("commute savings lead into fewer sick days");
    expect(transLocal).not.toContain(FORMATTING_LEAK);

    const net = stubStage({ ok: true, phase: "flag", flag: thesisFlag }, () => new Response(JSON.stringify({ paras: [] }), { status: 200 }));
    const reply = await mountAndSend("[data-flow-panel-reply]", "[data-flow-panel-send]", "What does this flag mean?");
    expect(reply).toContain("Sorry, I couldn't answer that just now. Please send it again in a moment.");
    expect(reply).not.toContain("worker autonomy");
    expect(reply).not.toContain(FORMATTING_LEAK);
    expect(net.advanceBodies).toEqual([]);
  });

  it("sends a flag question typed in the updated-sentence box to Pau, with no Formatting or canned copy", async () => {
    const net = stubStage({ ok: true, phase: "flag", flag: transitionFlag }, () =>
      new Response(JSON.stringify({ paras: ["This flag is about how commute savings lead into fewer sick days. What ties the two?"] }), { status: 200 }),
    );
    const reply = await mountAndSend("[data-flow-edit]", "[data-flow-fix]", "What does this flag mean?");
    expect(net.coachBodies).toHaveLength(1);
    expect(net.coachBodies[0]).toMatchObject({ message: "What does this flag mean?", flagContext: { id: transitionFlag.id } });
    expect(reply).toContain("commute savings lead into fewer sick days");
    expect(reply).not.toContain(FORMATTING_LEAK);
    expect(net.advanceBodies).toEqual([]);
  });

  it("keeps Formatting explanation on formatting_prompt and formatting_style_pick steps", async () => {
    stubStage({ ok: true, phase: "formatting_prompt", message: "Ready for correct formatting?", flowCleanNote: "Your flow looks clean." });
    expect(await mountAndSend("[data-flow-prompt-reply]", "[data-flow-prompt-send]", "What does formatting change?", "formatting")).toContain("Sorry, I couldn't answer that just now. Please send it again in a moment.");
    unmount();
    stubStage({ ok: true, phase: "formatting_style_pick", message: "Pick a citation style." });
    expect(await mountAndSend("[data-flow-panel-reply]", "[data-flow-panel-send]", "What does formatting change?", "formatting")).toContain("Sorry, I couldn't answer that just now. Please send it again in a moment.");
  });

  it("POST /coach/answer accepts flagContext, passes flag + paper_context, enforces assertCoachingOnly, and declines write-it-for-me", async () => {
    const { POST } = await import("@/app/api/papers/[paperId]/coach/answer/route");
    const postFlag = async (message: string) => {
      const req = new Request("http://x", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "answer",
          stage: 3,
          section: "body1",
          message,
          ask: citationClaimFlag.reason,
          flagContext: {
            id: citationClaimFlag.id,
            type: citationClaimFlag.type,
            reason: citationClaimFlag.reason,
            sectionTitle: citationClaimFlag.sectionTitle,
            sectionKey: citationClaimFlag.sectionKey,
            current: citationClaimFlag.context.current,
            prev: citationClaimFlag.context.prev,
            next: citationClaimFlag.context.next,
            suggestion: citationClaimFlag.suggestion,
          },
        }),
      });
      return (await (await POST(req, { params: Promise.resolve({ paperId: PAPER_ID }) })).json()) as { paras: string[]; gated: boolean; mode: string };
    };

    grokReplies.push({ paras: ["Because 13% is a specific figure, naming the Bloom 2024 study shows readers where the number came from."] });
    const okRes = await postFlag("Why do I need a citation here?");
    expect(grokCalls).toHaveLength(1);
    expect(grokCalls[0]!.user).toContain("citation_claim");
    expect(grokCalls[0]!.user).toContain("13% more tasks");
    expect(grokCalls[0]!.user).toContain("Bloom 2024");
    expect(okRes.paras.join(" ")).toContain("Bloom 2024");
    expect(okRes.gated).toBe(false);

    grokReplies.push({ paras: ["Here is your revised version: According to Bloom (2024), remote workers did 13% more."] });
    const blockedRes = await postFlag("What does this flag mean?");
    // A17: a blocked reply is replaced by a short honest error, never a template.
    expect(blockedRes.paras).toEqual(["Sorry, I couldn't answer that just now. Please send it again in a moment."]);
    expect(blockedRes.gated).toBe(true);

    // A2: the write-it-for-me ask reaches the model, and Pau declines in her own words.
    const beforeCalls = grokCalls.length;
    grokReplies.push({ paras: ["That one's yours, and it'll sound more like you that way. What is the sentence trying to prove?"] });
    const writeRes = await postFlag("Write this sentence for me");
    expect(grokCalls.length).toBeGreaterThan(beforeCalls);
    expect(writeRes.paras[0]).not.toMatch(/^That part's yours to write/);
    expect(writeRes.paras.join(" ")).not.toContain("Here is your revised version");
  });
});
