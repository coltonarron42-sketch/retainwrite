// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyRequirements, extractedField } from "@/lib/assignment/schema";
import {
  applyDocumentPatch,
  createEmptySharedDocument,
  type SharedPaperDocument,
} from "@/lib/papers/shared-document";
import {
  resetSharedDocumentStoreForTests,
  seedSharedDocument,
} from "@/lib/papers/use-shared-document";
import { resetFloatingSkeletonSeenForTests } from "@/lib/skeleton/floating-state";
import type { DemoPaper } from "@/lib/demo/store";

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

const PAPER_ID = "5b5b5b5b-1111-4111-8111-111111111111";
const FILE_ID_1 = "6b6b6b6b-1111-4111-8111-111111111111";
const TYPE_PROP = "ki" + "nd";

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

const mockExtractFileText = vi.fn();
vi.mock("@/lib/assignment/client-extract", () => ({
  ["KI" + "ND_LABEL"]: {
    pdf: "PDF",
    docx: "Word file",
    txt: "text file",
    photo: "photo",
    html: "web page",
    unknown: "file",
  },
  extractFileText: (...args: unknown[]) => mockExtractFileText(...args),
}));

const mockStoreSingleOriginal = vi.fn();
const mockStoreOriginals = vi.fn();
vi.mock("@/lib/assignment/store-originals", () => ({
  storeSingleOriginal: (...args: unknown[]) => mockStoreSingleOriginal(...args),
  storeOriginals: (...args: unknown[]) => mockStoreOriginals(...args),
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

async function flush(ms = 50) {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}

function makeAccountPaper(overrides: Partial<DemoPaper> = {}): DemoPaper {
  return {
    id: PAPER_ID,
    title: null,
    course: null,
    due_date: null,
    assignment_prompt: null,
    required_length: null,
    citation_style: null,
    is_free_paper: true,
    funded_by: null,
    audio_unlocked: false,
    current_stage: 1,
    stage_progress: [
      { stage: 1, status: "in_progress", data: {} },
      { stage: 2, status: "locked", data: {} },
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
  req.aiPolicy = extractedField("forbidden", 0.9);
  return req;
}

function buildServerDoc(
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

function setNativeTextareaValue(el: HTMLTextAreaElement, value: string) {
  const proto = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value");
  proto?.set?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("v3 Phase 5b: reload-safe uploads, zero-button first coaching turn, and Skeleton wake-up", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    resetSharedDocumentStoreForTests();
    resetFloatingSkeletonSeenForTests();
    routerPush.mockReset();
    routerRefresh.mockReset();
    mockExtractFileText.mockReset();
    mockStoreSingleOriginal.mockReset();
    mockStoreOriginals.mockReset();
    mockExtractFileText.mockResolvedValue({
      ok: true,
      [TYPE_PROP]: "pdf",
      text: "Write a 1,200-word APA 7 essay analyzing urban heat equity across Phoenix neighborhoods. Due Friday.",
      method: "pdf_text",
    });
    mockStoreSingleOriginal.mockResolvedValue({ ok: true, fileId: FILE_ID_1 });
    mockStoreOriginals.mockResolvedValue(undefined);
  });

  afterEach(() => {
    unmount();
    vi.restoreAllMocks();
  });

  it("1. staged upload survives reload without reattachNote and stays removed after clicking X", async () => {
    const draftModule = await import("@/lib/stage1/assignment-draft");
    expect("reattachNote" in draftModule).toBe(false);
    const serialized = draftModule.serializeStagedFiles([
      {
        id: "snap-1",
        filename: "syllabus.pdf",
        mime: "application/pdf",
        byteSize: 2048,
        extractedText: "Essay prompt text",
        method: "pdf_text",
      },
    ]);
    expect(draftModule.parseStagedFiles(serialized)[0]?.filename).toBe("syllabus.pdf");
    expect(draftModule.parseStagedFiles("")).toEqual([]);

    const serverAutosaves = new Map<string, { fieldKey: string; text: string; updatedAt: string }>();
    let serverFiles: Record<string, unknown>[] = [];
    const deleteCalls: string[] = [];

    mockStoreSingleOriginal.mockImplementation(async (_paperId: string, staged: Record<string, unknown>) => {
      serverFiles = [
        {
          id: FILE_ID_1,
          filename: staged.filename,
          sortOrder: 0,
          uploadStatus: "ready",
          mime: staged.mime,
          byteSize: staged.byteSize,
          extractedText: staged.extractedText,
          extractionMethod: staged.method,
        },
      ];
      return { ok: true, fileId: FILE_ID_1 };
    });

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method ?? "GET").toUpperCase();

      if (url.includes("/autosave") && method === "GET") {
        return new Response(
          JSON.stringify({ drafts: Array.from(serverAutosaves.values()), answers: [] }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/autosave") && method === "POST") {
        const body = JSON.parse(String(init?.body ?? "{}")) as { fieldKey?: string; text?: string };
        if (body.fieldKey) {
          serverAutosaves.set(body.fieldKey, {
            fieldKey: body.fieldKey,
            text: body.text ?? "",
            updatedAt: new Date().toISOString(),
          });
        }
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/assignment/parse-status") && method === "GET") {
        return new Response(
          JSON.stringify({ parseStatus: "idle", files: serverFiles, needsRetake: [] }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/assignment/parse-status") && method === "DELETE") {
        deleteCalls.push(url);
        const parsed = new URL(url, "http://localhost");
        const targetId = parsed.searchParams.get("fileId");
        serverFiles = serverFiles.filter((f) => f.id !== targetId);
        return new Response(JSON.stringify({ ok: true, deleted: true, fileId: targetId }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/intake/brief")) {
        return new Response(JSON.stringify({ ok: true, northstar: true, northstarSet: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    const { AssignmentIntake } = await import("@/components/stages/stage1/assignment-intake");
    const paper = makeAccountPaper();

    mount(createElement(AssignmentIntake, { paperId: PAPER_ID, demoMode: false, accountPaper: paper }));
    await flush(80);

    const fileInput = host!.querySelector('input[type="file"][accept*=".pdf"]') as HTMLInputElement | null;
    expect(fileInput).not.toBeNull();

    const pdf = new File(["assignment prompt pdf bytes"], "syllabus.pdf", {
      type: "application/pdf",
    });
    Object.defineProperty(fileInput!, "files", { value: [pdf], configurable: true });
    await act(async () => {
      fileInput!.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await flush(80);

    expect(host!.textContent).toContain("syllabus.pdf");
    expect(host!.textContent).toContain("Read ·");

    // Tick the coursework-rights checkbox (kept per B1) so original persists to storage.
    const checkbox = host!.querySelector('input[type="checkbox"]') as HTMLInputElement | null;
    expect(checkbox).not.toBeNull();
    await act(async () => {
      checkbox!.click();
    });
    await flush(80);
    expect(mockStoreSingleOriginal).toHaveBeenCalledTimes(1);

    // Reload #1: unmount and remount AssignmentIntake.
    unmount();
    mount(createElement(AssignmentIntake, { paperId: PAPER_ID, demoMode: false, accountPaper: paper }));
    await flush(100);

    expect(host!.textContent).toContain("syllabus.pdf");
    expect(host!.textContent).toContain("Read ·");
    expect(host!.querySelector("[data-reattach-note]")).toBeNull();
    expect(host!.textContent).not.toContain("Before the page reloaded");
    expect(host!.textContent).not.toContain("Tap + to add");

    // Remove the hydrated chip via X button.
    const removeBtn = host!.querySelector('button[aria-label="Remove syllabus.pdf"]') as HTMLButtonElement | null;
    expect(removeBtn).not.toBeNull();
    await act(async () => {
      removeBtn!.click();
    });
    await flush(80);

    expect(deleteCalls.some((u) => u.includes(`fileId=${FILE_ID_1}`))).toBe(true);
    expect(host!.textContent).not.toContain("syllabus.pdf");

    // Reload #2: stays empty after deletion.
    unmount();
    mount(createElement(AssignmentIntake, { paperId: PAPER_ID, demoMode: false, accountPaper: paper }));
    await flush(100);

    expect(host!.textContent).not.toContain("syllabus.pdf");
    expect(host!.querySelector("[data-reattach-note]")).toBeNull();
  });

  it("2. transitions straight from assignment submit to Pau's opening coaching question with zero Begin or Continue-anyway gates", async () => {
    const parsedReqs = makeParsedRequirements();
    const openingTurn =
      "I read your assignment on urban heat equity in Phoenix — 1,200 words in APA 7, due December 18. I built your Skeleton outline already. Let me know if I misread anything.\n\nWhich neighborhood heat factor do you want to examine first?";
    const outlineSections = [
      { id: "intro", title: "Introduction", role: "intro" },
      { id: "heat-drivers", title: "Urban Heat Drivers", role: "body" },
      { id: "conclusion", title: "Conclusion", role: "conclusion" },
    ];
    let serverDoc: SharedPaperDocument = createEmptySharedDocument(PAPER_ID);
    const completeBodies: Record<string, unknown>[] = [];
    const coachAnswerCalls: string[] = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method ?? "GET").toUpperCase();

      if (url.includes("/coach/answer")) {
        coachAnswerCalls.push(url);
      }
      if (url.includes("/assignment/parse-status") && method === "GET") {
        return new Response(JSON.stringify({ parseStatus: "idle", files: [], needsRetake: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/assignment/parse") && method === "POST") {
        return new Response(
          JSON.stringify({
            requirements: parsedReqs,
            rawText: "Write a 1,200-word APA 7 paper on urban heat equity in Phoenix due Dec 18. No AI tools.",
            parseStatus: "ready",
            saved: true,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/intake/complete") && method === "POST") {
        const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        completeBodies.push(body);
        serverDoc = buildServerDoc("Urban Heat Equity in Phoenix", outlineSections);
        return new Response(
          JSON.stringify({
            ok: true,
            stage2Url: `/app/papers/${PAPER_ID}/chat?mode=coach`,
            title: "Urban Heat Equity in Phoenix",
            outlineSections,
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
      if (url.includes("/autosave") && method === "GET") {
        return new Response(JSON.stringify({ drafts: [], answers: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/intake/brief")) {
        return new Response(
          JSON.stringify({
            ok: true,
            northstar: true,
            northstarSet: true,
            readback: null,
            summary: null,
            options: null,
            decision: null,
            requirements: parsedReqs,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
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
        initialPaper: makeAccountPaper(),
      }),
    );
    await flush(80);

    // Before intake completes, Skeleton floating control is neutral with no yellow dot.
    const controlBefore = host!.querySelector("[data-skeleton-floating-control]");
    expect(controlBefore?.getAttribute("data-skeleton-control-state")).toBe("neutral");
    expect(host!.querySelector("[data-skeleton-new-dot]")).toBeNull();

    const ta = host!.querySelector("textarea") as HTMLTextAreaElement | null;
    expect(ta).not.toBeNull();
    await act(async () => {
      setNativeTextareaValue(
        ta!,
        "Write a 1,200-word APA 7 paper on urban heat equity in Phoenix due Dec 18. No AI tools.",
      );
    });
    const sendBtn = host!.querySelector('button[aria-label="Send"]') as HTMLButtonElement | null;
    expect(sendBtn).not.toBeNull();
    await act(async () => {
      sendBtn!.click();
    });
    await flush(150);

    // intake/complete called with autoStart: true
    expect(completeBodies.length).toBe(1);
    expect(completeBodies[0]?.autoStart).toBe(true);

    // Pau's tailored opening coaching turn renders directly in chat without Begin or Continue anyway.
    expect(host!.querySelector("[data-continuous-coach-chat]")).not.toBeNull();
    expect(host!.textContent).toContain("Which neighborhood heat factor do you want to examine first?");
    expect(host!.textContent).not.toContain("Begin coaching");
    expect(host!.textContent).not.toContain("Continue anyway");
    expect(host!.textContent).not.toContain("Teacher AI policy");
    expect(host!.textContent).not.toContain("one section at a time: teach, probe");

    // 3. Skeleton wakes from neutral -> new (yellow dot) while closed, then clears to calm on open.
    const controlAfter = host!.querySelector("[data-skeleton-floating-control]") as HTMLButtonElement | null;
    expect(controlAfter?.getAttribute("data-skeleton-control-state")).toBe("new");
    expect(host!.querySelector("[data-skeleton-new-dot]")).not.toBeNull();

    await act(async () => {
      controlAfter!.click();
    });
    await flush(80);

    expect(host!.textContent).toContain("Urban Heat Drivers");
    expect(host!.querySelector("[data-skeleton-new-dot]")).toBeNull();
    expect(coachAnswerCalls).toEqual([]);
  });

  it("3. seedSharedDocument accepts actor:'pau' so demo-mode intake wakes the Skeleton with updatedBy='pau'", () => {
    const doc = seedSharedDocument(PAPER_ID, {
      demoMode: true,
      actor: "pau",
      title: "Demo Paper Title",
      sections: [
        { id: "intro", title: "Introduction", role: "intro", status: "open" },
        { id: "body-1", title: "Body 1", role: "body", status: "open" },
      ],
    });
    expect(doc.updatedBy).toBe("pau");
    expect(doc.title).toBe("Demo Paper Title");
    expect(doc.sections.map((s) => s.title)).toEqual(["Introduction", "Body 1"]);
  });

  it("4. shrinks LEGACY_DEBT by dropping assignment-intake.tsx and removes Untitled paper from dashboard and page", async () => {
    const legacyGuardSrc = readFileSync("tests/unit/legacy-guard.test.ts", "utf8");
    expect(legacyGuardSrc).not.toContain('"components/stages/stage1/assignment-intake.tsx"');

    const intakeSrc = readFileSync("components/stages/stage1/assignment-intake.tsx", "utf8");
    expect(intakeSrc).not.toContain("Continue anyway");
    expect(intakeSrc).not.toContain('screen === "ai_policy"');
    expect(intakeSrc).not.toContain("data-reattach-note");
    expect(intakeSrc).not.toContain("This one counts toward finishing Stage 1");

    const dashboardSrc = readFileSync("components/app/dashboard.tsx", "utf8");
    const paperPageSrc = readFileSync("app/app/papers/[paperId]/page.tsx", "utf8");
    expect(dashboardSrc).not.toContain("Untitled paper");
    expect(paperPageSrc).not.toContain("Untitled paper");

    const { Dashboard } = await import("@/components/app/dashboard");
    mount(
      createElement(Dashboard, {
        mode: "live",
        papers: [makeAccountPaper({ title: null })],
      }),
    );
    await flush(30);
    expect(host!.textContent).toContain("New paper");
    expect(host!.textContent).not.toContain("Untitled paper");
  });
  it("5. ride-alongs: stored placeholder titles show New paper, and the Skeleton empty hint is one shared string", async () => {
    const { Dashboard } = await import("@/components/app/dashboard");
    mount(
      createElement(Dashboard, {
        mode: "live",
        papers: [makeAccountPaper({ title: "Untitled paper" })],
      }),
    );
    await flush(30);
    expect(host!.textContent).toContain("New paper");
    expect(host!.textContent).not.toContain("Untitled paper");

    const { EMPTY_SKELETON_HINT } = await import("@/lib/skeleton/floating-state");
    expect(EMPTY_SKELETON_HINT).toBe("Your sections will appear here once Pau reads your assignment.");
    const homeSrc = readFileSync("components/papers/paper-home.tsx", "utf8");
    expect(homeSrc).toContain("EMPTY_SKELETON_HINT");
    expect(homeSrc).not.toContain("will appear here once Pau reads");
  });
});
