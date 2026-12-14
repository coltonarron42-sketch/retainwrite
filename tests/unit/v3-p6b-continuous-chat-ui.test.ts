// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyRequirements, extractedField } from "@/lib/assignment/schema";
import { classifyTurn } from "@/lib/coach/effort";
import type { DemoPaper } from "@/lib/demo/store";
import {
  applyDocumentPatch,
  createEmptySharedDocument,
  type SharedDocumentOp,
  type SharedPaperDocument,
} from "@/lib/papers/shared-document";
import {
  resetSharedDocumentStoreForTests,
  seedSharedDocument,
} from "@/lib/papers/use-shared-document";
import { resetFloatingSkeletonSeenForTests } from "@/lib/skeleton/floating-state";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollIntoView = function () {};
globalThis.scrollTo = () => {};
Object.defineProperty(globalThis, "matchMedia", {
  writable: true,
  value: (query: string) => ({
    matches: query.includes("min-width: 1024px"),
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }),
});

const PAPER_ID = "6b6b6b6b-2222-4222-8222-222222222222";
const routerPush = vi.fn();
const routerRefresh = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: routerPush,
    refresh: routerRefresh,
    replace: vi.fn(),
    prefetch: vi.fn(),
  }),
  usePathname: () => `/app/papers/${PAPER_ID}/chat`,
}));

vi.mock("@/lib/skeleton/use-skeleton", () => ({
  useSkeleton: () => null,
}));

vi.mock("@/components/chat/history-drawer", () => ({
  ChatToolsBar: () => null,
  ChatHistoryDrawer: () => null,
  useIntakePastLines: () => [],
}));

vi.mock("@/components/papers/export-actions", () => ({
  ExportActions: () => null,
}));

vi.mock("@/components/papers/hand-graded-export-actions", () => ({
  HandGradedExportActions: () => null,
}));

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function mount(element: React.ReactElement) {
  unmount();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => {
    root!.render(element);
  });
}

function unmount() {
  if (root) {
    act(() => root!.unmount());
    root = null;
  }
  host?.remove();
  host = null;
}

async function flush(ms = 60) {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}

function setNativeTextareaValue(el: HTMLTextAreaElement, value: string) {
  const proto = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value");
  proto?.set?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

async function sendInChat(container: HTMLElement, text: string) {
  const ta = container.querySelector(
    "[data-continuous-coach-chat] textarea, textarea",
  ) as HTMLTextAreaElement | null;
  expect(ta).not.toBeNull();
  await act(async () => {
    setNativeTextareaValue(ta!, text);
  });
  const btn = container.querySelector('button[aria-label="Send"]') as HTMLButtonElement | null;
  expect(btn).not.toBeNull();
  await act(async () => {
    btn!.click();
  });
  await flush(90);
}

function makePaper(overrides: Partial<DemoPaper> = {}): DemoPaper {
  return {
    id: PAPER_ID,
    title: "Urban Heat Equity",
    course: "ENV 210",
    due_date: "2026-12-18",
    assignment_prompt: "Analyze how tree canopy shapes summer heat across Phoenix neighborhoods.",
    required_length: "1,200 words",
    citation_style: "APA 7",
    is_free_paper: true,
    funded_by: null,
    audio_unlocked: false,
    current_stage: 2,
    stage_progress: [
      { stage: 1, status: "complete", data: {} },
      { stage: 2, status: "in_progress", data: {} },
    ],
    ...overrides,
  };
}

function makeParsedRequirements() {
  const req = emptyRequirements();
  req.topic = extractedField("Urban heat equity in Phoenix neighborhoods", 0.9);
  req.promptQuestion = extractedField(
    "How do tree canopy gaps shape summer heat exposure across Phoenix neighborhoods?",
    0.9,
  );
  req.length = extractedField({ raw: "1,200 words", wordsMin: 1200, wordsMax: 1200 }, 0.9);
  req.citationStyle = extractedField("APA 7", 0.9);
  req.dueDate = extractedField("2026-12-18", 0.9);
  return req;
}

function buildDoc(
  title: string,
  sections: { id: string; title: string; role: string }[],
): SharedPaperDocument {
  const base = createEmptySharedDocument(PAPER_ID);
  const patched = applyDocumentPatch({
    current: base,
    revisions: [],
    baseVersion: 0,
    actor: "pau",
    ops: [
      { type: "set_title", title },
      ...sections.map((sec) => ({
        type: "add_section" as const,
        id: sec.id,
        title: sec.title,
        role: sec.role,
        status: "open",
      })),
    ],
  });
  if (!patched.ok) throw new Error("Failed to build shared document fixture");
  return patched.document;
}

function patchFixtureDoc(
  doc: SharedPaperDocument,
  actor: "pau" | "student",
  ops: SharedDocumentOp[],
): SharedPaperDocument {
  const res = applyDocumentPatch({
    current: doc,
    revisions: [],
    baseVersion: doc.version,
    actor,
    ops,
  });
  if (!res.ok) throw new Error("Failed to patch shared document fixture");
  return res.document;
}

describe("v3 Phase 6b: unified ContinuousCoachChat mounted in PaperChatBridge", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    resetSharedDocumentStoreForTests();
    resetFloatingSkeletonSeenForTests();
    routerPush.mockReset();
    routerRefresh.mockReset();
  });

  afterEach(() => {
    unmount();
    vi.restoreAllMocks();
  });

  it("1. transitions from intake straight into ContinuousCoachChat without mounting CoachingLoop, DraftingStage, or legacy gates", async () => {
    const parsedReqs = makeParsedRequirements();
    const openingTurn =
      "I read your assignment on urban heat equity in Phoenix. Let me know if anything looks off.\n\nWhich neighborhood heat factor pulls your attention first?";
    let serverDoc: SharedPaperDocument = createEmptySharedDocument(PAPER_ID);

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method ?? "GET").toUpperCase();
      if (url.includes("/assignment/parse-status")) {
        return new Response(JSON.stringify({ parseStatus: "idle", files: [], needsRetake: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/assignment/parse") && method === "POST") {
        return new Response(
          JSON.stringify({
            requirements: parsedReqs,
            rawText: "Write a 1,200-word APA 7 paper on urban heat equity in Phoenix.",
            parseStatus: "ready",
            saved: true,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/intake/complete") && method === "POST") {
        serverDoc = buildDoc("Urban Heat Equity in Phoenix", [
          { id: "intro", title: "Introduction", role: "intro" },
          { id: "body-1", title: "Canopy Gaps", role: "body" },
          { id: "conclusion", title: "Conclusion", role: "conclusion" },
        ]);
        return new Response(
          JSON.stringify({
            ok: true,
            stage2Url: `/app/papers/${PAPER_ID}/chat?mode=coach`,
            title: "Urban Heat Equity in Phoenix",
            outlineSections: serverDoc.sections.map((s) => ({ id: s.id, title: s.title, role: s.role })),
            openingTurn,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/document") && method === "GET") {
        return new Response(JSON.stringify({ ok: true, document: serverDoc }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/voice/realtime")) {
        return new Response(JSON.stringify({ enabled: false }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/autosave")) {
        return new Response(JSON.stringify({ drafts: [], answers: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    const { PaperChatBridge } = await import("@/components/papers/paper-chat-bridge");
    mount(
      createElement(PaperChatBridge, {
        paperId: PAPER_ID,
        demoMode: false,
        initialPaper: makePaper({ current_stage: 1, title: null }),
      }),
    );
    await flush(80);

    await sendInChat(host!, "Write a 1,200-word APA 7 paper on urban heat equity in Phoenix.");
    await flush(120);

    expect(host!.querySelector("[data-continuous-coach-chat]")).not.toBeNull();
    expect(host!.querySelector('[data-stage-chat="2"]')).toBeNull();
    expect(host!.querySelector("[data-drafting-main-chat]")).toBeNull();
    expect(host!.textContent).toContain("Which neighborhood heat factor pulls your attention first?");

    const bodyText = host!.textContent ?? "";
    expect(bodyText).not.toMatch(/\bStage\s+[1-6]\b/);
    expect(bodyText).not.toContain("This looks right");
    expect(bodyText).not.toContain("Your note:");
    expect(bodyText).not.toContain("Are you comfortable moving forward");
    expect(bodyText).not.toContain("Paste into this section");
    expect(bodyText).not.toContain("Go back");
    expect(bodyText).not.toContain("Continue anyway");
    expect(bodyText).not.toContain("Begin coaching");
    expect(bodyText).not.toContain("Yes, lock it in");
  });

  it("2. streams replies with sources and evolves Skeleton live across ideas, directions, verbatim early paragraphs, and idea-by-idea retirement", async () => {
    let serverDoc = buildDoc("Urban Heat Equity", [
      { id: "intro", title: "Introduction", role: "intro" },
      { id: "body-1", title: "Canopy Gaps", role: "body" },
    ]);
    const coachRequests: Record<string, unknown>[] = [];
    let turnNum = 0;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method ?? "GET").toUpperCase();

      if (url.includes("/document") && method === "GET") {
        return new Response(JSON.stringify({ ok: true, document: serverDoc }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/voice/realtime")) {
        return new Response(JSON.stringify({ enabled: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/pau-grade")) {
        return new Response(JSON.stringify({ ok: true, phase: "empty" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/coach/answer") && method === "POST") {
        const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        coachRequests.push(body);
        turnNum += 1;

        if (turnNum === 1) {
          serverDoc = patchFixtureDoc(serverDoc, "pau", [
            {
              type: "set_section_notes",
              sectionId: "body-1",
              notes: [
                { id: "n1", text: "Tree canopy cools sidewalks in summer.", addressed: false, tone: "idea" },
              ],
            },
          ]);
          const ndjson =
            `${JSON.stringify({ type: "status", text: "Pulling it together…" })}\n` +
            `${JSON.stringify({
              type: "done",
              paras: [
                "That sidewalk cooling point is a sharp place to start.",
                "What evidence from Phoenix do you want to connect to it?",
              ],
              sources: [
                { title: "Phoenix Urban Forestry Study", url: "https://example.edu/phoenix-canopy" },
              ],
              docUpdated: true,
              updatedTitle: null,
              correctedFields: [],
              readyForFlowCheck: false,
            })}\n`;
          return new Response(ndjson, {
            status: 200,
            headers: { "content-type": "application/x-ndjson" },
          });
        }

        if (turnNum === 2) {
          serverDoc = patchFixtureDoc(serverDoc, "pau", [
            {
              type: "set_section_notes",
              sectionId: "body-1",
              notes: [
                { id: "n1", text: "Tree canopy cools sidewalks in summer.", addressed: false, tone: "direction" },
                { id: "n2", text: "Lower-income blocks have less shade.", addressed: false, tone: "idea" },
                { id: "n3", text: "Asphalt holds evening heat longer.", addressed: false, tone: "idea" },
                { id: "n4", text: "Bus riders wait without cover.", addressed: false, tone: "idea" },
              ],
            },
          ]);
          return new Response(
            JSON.stringify({
              paras: ["Solid direction — you have four concrete points lined up for Canopy Gaps."],
              sources: [],
              docUpdated: true,
              updatedTitle: "Shade Inequality in Phoenix",
              correctedFields: [],
              readyForFlowCheck: false,
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }

        if (turnNum === 3) {
          // Student writes an early paragraph covering 2 of the 4 ideas: only n1 & n2 retire.
          serverDoc = patchFixtureDoc(serverDoc, "student", [
            {
              type: "insert_sentence",
              sectionId: "body-1",
              insertAt: 0,
              text: "Dense tree canopy lowers sidewalk temperatures across Phoenix.",
              sourceIdeaIds: ["n1"],
            },
            {
              type: "insert_sentence",
              sectionId: "body-1",
              insertAt: 1,
              text: "Lower-income blocks receive far less daytime shade.",
              sourceIdeaIds: ["n2"],
            },
          ]);
          serverDoc = patchFixtureDoc(serverDoc, "pau", [
            {
              type: "set_section_notes",
              sectionId: "body-1",
              notes: [
                { id: "n1", text: "Tree canopy cools sidewalks in summer.", addressed: true, tone: "direction" },
                { id: "n2", text: "Lower-income blocks have less shade.", addressed: true, tone: "idea" },
                { id: "n3", text: "Asphalt holds evening heat longer.", addressed: false, tone: "idea" },
                { id: "n4", text: "Bus riders wait without cover.", addressed: false, tone: "idea" },
              ],
            },
          ]);
          return new Response(
            JSON.stringify({
              paras: ["Placed your sentences into Canopy Gaps — two ideas left to weave in."],
              sources: [],
              docUpdated: true,
              updatedTitle: null,
              correctedFields: [],
              readyForFlowCheck: false,
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }

        // Turn 4: complete remaining ideas so section shows only paper sentences.
        serverDoc = patchFixtureDoc(serverDoc, "student", [
          {
            type: "insert_sentence",
            sectionId: "body-1",
            insertAt: 2,
            text: "Wide asphalt streets radiate stored heat long after sunset.",
            sourceIdeaIds: ["n3"],
          },
          {
            type: "insert_sentence",
            sectionId: "body-1",
            insertAt: 3,
            text: "Daily bus riders wait on exposed corners without shade cover.",
            sourceIdeaIds: ["n4"],
          },
        ]);
        serverDoc = patchFixtureDoc(serverDoc, "pau", [
          {
            type: "set_section_notes",
            sectionId: "body-1",
            notes: [
              { id: "n1", text: "Tree canopy cools sidewalks in summer.", addressed: true, tone: "direction" },
              { id: "n2", text: "Lower-income blocks have less shade.", addressed: true, tone: "idea" },
              { id: "n3", text: "Asphalt holds evening heat longer.", addressed: true, tone: "idea" },
              { id: "n4", text: "Bus riders wait without cover.", addressed: true, tone: "idea" },
            ],
          },
        ]);
        return new Response(
          JSON.stringify({
            paras: ["Canopy Gaps is now full paper prose."],
            sources: [],
            docUpdated: true,
            updatedTitle: null,
            correctedFields: [],
            readyForFlowCheck: false,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      return new Response(JSON.stringify({ drafts: [], answers: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    const { PaperChatBridge } = await import("@/components/papers/paper-chat-bridge");
    mount(
      createElement(PaperChatBridge, {
        paperId: PAPER_ID,
        demoMode: false,
        initialPaper: makePaper(),
        initialConversationTurns: [
          { id: "t0", who: "pau", text: "Where do you want to start on Canopy Gaps?" },
        ],
      }),
    );
    await flush(80);

    // Voice wave control stays mounted when realtime flag is enabled.
    expect(host!.querySelector("[data-main-chat-voice-call]")).not.toBeNull();

    // Turn 1: sends continuous:true, stream:true; renders sources link; wakes yellow dot while closed.
    await sendInChat(host!, "Maybe how tree canopy cools sidewalks in summer.");
    expect(coachRequests[0]?.continuous).toBe(true);
    expect(coachRequests[0]?.stream).toBe(true);
    const srcLink = host!.querySelector('[data-sources-line] a[href="https://example.edu/phoenix-canopy"]');
    expect(srcLink).not.toBeNull();
    expect(host!.querySelector("[data-skeleton-new-dot]")).not.toBeNull();

    // Open Skeleton panel: sees dashed YOUR IDEA note, empty intro placeholder, and zero lock buttons.
    const dockBtn = host!.querySelector("[data-skeleton-floating-control]") as HTMLButtonElement | null;
    expect(dockBtn).not.toBeNull();
    await act(async () => {
      dockBtn!.click();
    });
    await flush(80);

    const introSec = host!.querySelector('[data-skeleton-section="intro"]')!;
    expect(introSec.querySelector("[data-skeleton-section-empty]")).not.toBeNull();
    const bodySec = host!.querySelector('[data-skeleton-section="body-1"]')!;
    expect(bodySec.querySelector('[data-skeleton-note-card="idea"]')?.textContent).toContain(
      "Tree canopy cools sidewalks in summer.",
    );

    // Turn 2: direction settles to green DIRECTION + title refines live.
    await sendInChat(host!, "Let's commit to canopy shade, low-income blocks, asphalt, and bus stops.");
    expect(bodySec.querySelector('[data-skeleton-note-card="direction"]')?.textContent).toContain(
      "Tree canopy cools sidewalks in summer.",
    );
    expect(host!.textContent).toContain("Shade Inequality in Phoenix");
    expect(bodySec.textContent).not.toMatch(/unlock|lock it in/i);

    // Turn 3: early paragraph covers 2 of 4 ideas -> 2 sentences placed, only 2 notes left.
    await sendInChat(
      host!,
      "Dense tree canopy lowers sidewalk temperatures across Phoenix. Lower-income blocks receive far less daytime shade.",
    );
    const remainingCards = bodySec.querySelectorAll("[data-skeleton-note-card]");
    expect(remainingCards.length).toBe(2);
    expect(bodySec.textContent).toContain("Dense tree canopy lowers sidewalk temperatures across Phoenix.");
    expect(bodySec.textContent).toContain("Asphalt holds evening heat longer.");
    expect(bodySec.textContent).not.toContain("Tree canopy cools sidewalks in summer.");

    // Turn 4: remaining 2 ideas drafted -> completed section shows only paper sentences, zero note cards.
    await sendInChat(
      host!,
      "Wide asphalt streets radiate stored heat long after sunset. Daily bus riders wait on exposed corners without shade cover.",
    );
    expect(bodySec.querySelectorAll("[data-skeleton-note-card]").length).toBe(0);
    expect(bodySec.querySelectorAll("[data-skeleton-sentence]").length).toBe(4);
  });

  it("3. silent Skeleton edits emit zero chat messages or /coach/answer calls, and typing never loses text", async () => {
    let serverDoc = buildDoc("Urban Heat Equity", [
      { id: "body-1", title: "Canopy Gaps", role: "body" },
    ]);
    serverDoc = patchFixtureDoc(serverDoc, "student", [
      {
        type: "insert_sentence",
        sectionId: "body-1",
        insertAt: 0,
        text: "Original student sentence.",
      },
    ]);
    const coachCalls: Record<string, unknown>[] = [];
    const patchCalls: Record<string, unknown>[] = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method ?? "GET").toUpperCase();

      if (url.includes("/document") && method === "GET") {
        return new Response(JSON.stringify({ ok: true, document: serverDoc }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/document") && method === "PATCH") {
        const body = JSON.parse(String(init?.body ?? "{}")) as { ops?: SharedDocumentOp[] };
        patchCalls.push(body);
        if (body.ops?.length) {
          serverDoc = patchFixtureDoc(serverDoc, "student", body.ops);
        }
        return new Response(
          JSON.stringify({ ok: true, version: serverDoc.version, document: serverDoc }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/coach/answer") && method === "POST") {
        const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        coachCalls.push(body);
        return new Response(
          JSON.stringify({
            paras: ["Got it — building on your updated paragraph."],
            sources: [],
            docUpdated: false,
            updatedTitle: null,
            correctedFields: [],
            readyForFlowCheck: false,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/voice/realtime")) {
        return new Response(JSON.stringify({ enabled: false }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ ok: true, drafts: [], answers: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    const { PaperChatBridge } = await import("@/components/papers/paper-chat-bridge");
    mount(
      createElement(PaperChatBridge, {
        paperId: PAPER_ID,
        demoMode: false,
        initialPaper: makePaper(),
        initialConversationTurns: [{ id: "t0", who: "pau", text: "Keep going on Canopy Gaps." }],
      }),
    );
    await flush(80);

    const chatLinesBefore = host!.querySelectorAll("[data-chat-line]").length;

    // Open Skeleton and edit the sentence directly.
    const dockBtn = host!.querySelector("[data-skeleton-floating-control]") as HTMLButtonElement;
    await act(async () => dockBtn.click());
    await flush(60);

    const sentBtn = host!.querySelector('[data-skeleton-sentence="0"]') as HTMLButtonElement;
    expect(sentBtn).not.toBeNull();
    await act(async () => sentBtn.click());
    await flush(30);

    const inlineTa = host!.querySelector("[data-skeleton-inline-input]") as HTMLTextAreaElement;
    expect(inlineTa).not.toBeNull();
    await act(async () => {
      setNativeTextareaValue(inlineTa, "Edited directly in the Skeleton by the student.");
      inlineTa.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    await flush(100);

    // Direct Skeleton edit sent PATCH /document, emitted ZERO /coach/answer calls and ZERO chat lines.
    expect(patchCalls.length).toBeGreaterThanOrEqual(1);
    expect(coachCalls.length).toBe(0);
    expect(host!.querySelectorAll("[data-chat-line]").length).toBe(chatLinesBefore);

    // Next chat turn carries the edited Skeleton context naturally.
    await sendInChat(host!, "How does the paragraph read now?");
    expect(coachCalls.length).toBe(1);
    expect(String(coachCalls[0]?.notes ?? "")).toContain(
      "Edited directly in the Skeleton by the student.",
    );
  });

  it("4. handles declined advice, B3 corrections, and Flow Check handoff with zero Start, Confirm, or Back-to-chat buttons", async () => {
    const serverDoc = patchFixtureDoc(
      buildDoc("Urban Heat Equity", [{ id: "body-1", title: "Canopy Gaps", role: "body" }]),
      "student",
      [
        {
          type: "insert_sentence",
          sectionId: "body-1",
          insertAt: 0,
          text: "Shaded corridors protect commuters during extreme heat waves.",
        },
      ],
    );
    let callCount = 0;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method ?? "GET").toUpperCase();

      if (url.includes("/document") && method === "GET") {
        return new Response(JSON.stringify({ ok: true, document: serverDoc }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/coach/answer") && method === "POST") {
        callCount += 1;
        if (callCount === 1) {
          return new Response(
            JSON.stringify({
              paras: ["Updated your length to 1,500 words and MLA 9. Ready for Flow Check whenever you want."],
              sources: [],
              docUpdated: false,
              updatedTitle: "Urban Heat Equity — MLA Draft",
              correctedFields: ["length", "citationStyle"],
              readyForFlowCheck: false,
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(
          JSON.stringify({
            paras: ["Totally fair — your draft is complete, so let's walk through Flow Check together."],
            sources: [],
            docUpdated: false,
            updatedTitle: null,
            correctedFields: [],
            readyForFlowCheck: true,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/flow-checks/open")) {
        return new Response(
          JSON.stringify({
            ok: true,
            phase: "flag",
            flag: {
              id: "f1",
              type: "transition",
              reason: "Smooth the bridge into the next point.",
              suggestion: null,
              structureNote: null,
              leadIn: null,
              exampleSentence: null,
              exampleProtected: false,
              sectionKey: "body-1",
              sectionTitle: "Canopy Gaps",
              context: { current: "Shaded corridors protect commuters during extreme heat waves." },
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/voice/realtime")) {
        return new Response(JSON.stringify({ enabled: false }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ ok: true, drafts: [], answers: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    const { PaperChatBridge } = await import("@/components/papers/paper-chat-bridge");
    mount(
      createElement(PaperChatBridge, {
        paperId: PAPER_ID,
        demoMode: false,
        initialPaper: makePaper(),
        initialConversationTurns: [{ id: "t0", who: "pau", text: "How does your body look?" }],
      }),
    );
    await flush(80);

    // B3 correction propagates updatedTitle cleanly.
    await sendInChat(host!, "Actually it's 1,500 words and MLA 9.");
    expect(host!.textContent).toContain("Updated your length to 1,500 words and MLA 9.");

    // Student declines advice & server sets readyForFlowCheck: true -> FlowChecksStage mounts cleanly.
    await sendInChat(host!, "No, I like it, let's keep going into Flow Check.");
    await flush(100);

    const flowPanel = host!.querySelector("[data-flow-checks-panel]");
    expect(flowPanel).not.toBeNull();
    expect(host!.querySelector("[data-continuous-coach-chat]")).toBeNull();

    // No Start, Confirm, or Back to chat buttons added on Flow Checks.
    const buttons = Array.from(host!.querySelectorAll("button, a")).map((el) =>
      (el.textContent ?? "").trim(),
    );
    for (const label of buttons) {
      expect(label).not.toMatch(/^(Start|Confirm|Back to chat)$/i);
    }
  });

  it("5. removes SessionSectionPill, classifies continuous turns in effort.ts, highlights fresh notes, and projects legacy papers with memoryRecap", async () => {
    const chromeMod = (await import("@/components/stages/chat/main-chat-chrome")) as Record<
      string,
      unknown
    >;
    expect("SessionSectionPill" in chromeMod).toBe(false);
    const chromeSrc = readFileSync("components/stages/chat/main-chat-chrome.tsx", "utf8");
    expect(chromeSrc).not.toContain("SessionSectionPill");

    expect(classifyTurn("No idea yet", { step: "continuous" })).toMatchObject({
      intent: "lost",
      effort: "low",
      search: false,
    });
    expect(classifyTurn("Not sure yet", { step: "continuous" })).toMatchObject({
      intent: "lost",
      effort: "low",
      search: false,
    });
    expect(
      classifyTurn(
        "Tree canopy lowers afternoon pavement heat across dense urban blocks. Neighborhoods with older parks consistently record cooler evening air.",
        { step: "continuous" },
      ),
    ).toMatchObject({ intent: "story", effort: "low", search: false });

    // SkeletonSectionEditor: empty section hint + fresh-note glow when a note arrives.
    const { SkeletonSectionEditor } = await import(
      "@/components/skeleton/skeleton-section-editor"
    );
    const noop = () => {};
    const baseProps = {
      isFirst: true,
      isLast: true,
      isPhone: false,
      isDragOver: false,
      autoEditHeading: false,
      onAutoEditHandled: noop,
      onRenameSection: noop,
      onMoveSection: noop,
      onAddSectionBelow: noop,
      onDeleteSection: noop,
      onEditNote: noop,
      onReplaceSentence: noop,
      onFinishSentenceEdit: noop,
      onAddSentence: noop,
      onDragStartSection: noop,
      onDragOverSection: noop,
      onDropSection: noop,
      onDragEndSection: noop,
    };

    mount(
      createElement(SkeletonSectionEditor, {
        ...baseProps,
        section: {
          id: "sec-1",
          title: "Introduction",
          role: "intro",
          status: "open",
          prose: "",
          sentences: [],
          notes: [],
        },
      }),
    );
    await flush(30);
    expect(host!.querySelector("[data-skeleton-section-empty]")?.textContent).toContain(
      "Your words will appear here as the conversation goes.",
    );

    // Re-render with a fresh note added -> triggers data-skeleton-note-fresh highlight.
    await act(async () => {
      root!.render(
        createElement(SkeletonSectionEditor, {
          ...baseProps,
          section: {
            id: "sec-1",
            title: "Introduction",
            role: "intro",
            status: "open",
            prose: "",
            sentences: [],
            notes: [{ id: "n-fresh", text: "Fresh idea from conversation.", tone: "idea" }],
          },
        }),
      );
    });
    await flush(30);
    expect(host!.querySelector("[data-skeleton-section-empty]")).toBeNull();
    expect(host!.querySelector('[data-skeleton-note-fresh="true"]')).not.toBeNull();

    // Legacy Stage 2/3 paper projects existing work into ContinuousCoachChat with memoryRecap and zero legacy toggle.
    seedSharedDocument(PAPER_ID, {
      demoMode: true,
      actor: "pau",
      title: "Legacy Leadership Paper",
      sections: [
        {
          id: "body-1",
          title: "Body 1",
          role: "body",
          status: "confirmed",
          notes: ["Servant leaders listen first."],
          prose: "Existing drafted sentence from earlier session.",
        },
      ],
    });
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ enabled: false }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const { PaperChatBridge } = await import("@/components/papers/paper-chat-bridge");
    mount(
      createElement(PaperChatBridge, {
        paperId: PAPER_ID,
        demoMode: true,
        initialPaper: makePaper({ current_stage: 5, title: "Legacy Leadership Paper" }),
        memoryRecap: "Welcome back — you already drafted one sentence in Body 1.",
      }),
    );
    await flush(80);

    expect(host!.querySelector("[data-continuous-coach-chat]")).not.toBeNull();
    expect(host!.textContent).toContain("Welcome back — you already drafted one sentence in Body 1.");
    expect(host!.textContent).not.toMatch(/legacy mode|classic view|switch to old/i);
  });
});
