// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { SkeletonDock } from "@/components/skeleton/skeleton-dock";
import { PaperChatBridge } from "@/components/papers/paper-chat-bridge";
import {
  applyDocumentPatch,
  createEmptySharedDocument,
  type SharedPaperDocument,
} from "@/lib/papers/shared-document";
import {
  refreshSharedDocument,
  resetSharedDocumentStoreForTests,
} from "@/lib/papers/use-shared-document";
import {
  deriveSkeletonOutlineExists,
  EMPTY_SKELETON_HINT,
  resetFloatingSkeletonSeenForTests,
  resolveControlVisualState,
  skeletonContentSignature,
} from "@/lib/skeleton/floating-state";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/app/papers/test/chat",
  useSearchParams: () => new URLSearchParams(),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollIntoView = function () {};

const PAPER_ID = "3a500000-1111-4111-8111-111111111111";

let desktopMatch = true;
let scrollYValue = 0;
const scrollToCalls: { top: number; left: number }[] = [];
let mockViewportHeight = 844;
let mockInnerHeight = 844;
let mockViewportOffsetTop = 0;
const viewportListeners = new Map<string, Set<() => void>>();

function installViewportGlobals() {
  Object.defineProperty(globalThis, "matchMedia", {
    writable: true,
    configurable: true,
    value: (query: string) => ({
      matches: query.includes("1024px") ? desktopMatch : false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  });
  Object.defineProperty(globalThis, "scrollY", {
    configurable: true,
    get: () => scrollYValue,
  });
  Object.defineProperty(globalThis, "innerHeight", {
    configurable: true,
    get: () => mockInnerHeight,
  });
  Object.defineProperty(globalThis, "scrollTo", {
    writable: true,
    configurable: true,
    value: (arg: ScrollToOptions | number, y?: number) => {
      if (typeof arg === "number") {
        scrollToCalls.push({ left: arg, top: y ?? 0 });
      } else {
        scrollToCalls.push({ left: arg?.left ?? 0, top: arg?.top ?? 0 });
      }
    },
  });
  Object.defineProperty(globalThis, "visualViewport", {
    configurable: true,
    get: () => ({
      get height() {
        return mockViewportHeight;
      },
      get offsetTop() {
        return mockViewportOffsetTop;
      },
      addEventListener: (type: string, fn: () => void) => {
        const set = viewportListeners.get(type) ?? new Set();
        set.add(fn);
        viewportListeners.set(type, set);
      },
      removeEventListener: (type: string, fn: () => void) => {
        viewportListeners.get(type)?.delete(fn);
      },
    }),
  });
}

function emitViewportChange() {
  for (const fn of viewportListeners.get("resize") ?? []) fn();
  for (const fn of viewportListeners.get("scroll") ?? []) fn();
}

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

async function flush(ms = 30) {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}

function setTextarea(el: HTMLTextAreaElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

function buildOutlinedDoc(opts?: {
  bodyProse?: string;
  title?: string;
  pauNoteAfterDraft?: string;
}): SharedPaperDocument {
  const base = createEmptySharedDocument(PAPER_ID, {
    title: opts?.title ?? "Remote Work and Focus",
    now: "2026-12-01T10:00:00.000Z",
  });
  const step1 = applyDocumentPatch({
    current: base,
    revisions: [],
    baseVersion: 0,
    actor: "pau",
    ops: [
      { type: "add_section", id: "intro", title: "Introduction", role: "intro", status: "confirmed" },
      {
        type: "set_section_notes",
        sectionId: "intro",
        notes: [
          { id: "n-1", text: "Show why quiet mornings raise output.", addressed: false },
          { id: "n-2", text: "Retired idea already drafted.", addressed: true },
        ],
      },
    ],
    now: "2026-12-02T10:00:00.000Z",
  });
  if (!step1.ok) throw new Error("Failed to build outline");
  if (!opts?.bodyProse) return step1.document;
  const step2 = applyDocumentPatch({
    current: step1.document,
    revisions: step1.revisions,
    baseVersion: step1.version,
    actor: "student",
    ops: [{ type: "set_section_prose", sectionId: "intro", prose: opts.bodyProse }],
    now: "2026-12-02T10:05:00.000Z",
  });
  if (!step2.ok) throw new Error("Failed to add prose");
  if (!opts.pauNoteAfterDraft) return step2.document;
  const step3 = applyDocumentPatch({
    current: step2.document,
    revisions: step2.revisions,
    baseVersion: step2.version,
    actor: "pau",
    ops: [
      {
        type: "set_section_notes",
        sectionId: "intro",
        notes: [
          { id: "n-1", text: "Show why quiet mornings raise output.", addressed: false },
          { id: "n-2", text: "Retired idea already drafted.", addressed: true },
          { id: "n-3", text: opts.pauNoteAfterDraft, addressed: false },
        ],
      },
    ],
    now: "2026-12-02T10:10:00.000Z",
  });
  if (!step3.ok) throw new Error("Failed to add pau note");
  return step3.document;
}

function stubServerDocument(initialDoc: SharedPaperDocument) {
  let serverDoc = initialDoc;
  const patchCalls: { ops: unknown[] }[] = [];
  const coachAnswerCalls: string[] = [];
  const getDocCalls: string[] = [];

  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/coach/answer")) {
        coachAnswerCalls.push(url);
        return new Response(JSON.stringify({ paras: [] }), { status: 200 });
      }
      if (url.includes("/document")) {
        if (init?.method === "PATCH") {
          const parsed = JSON.parse(String(init.body ?? "{}")) as {
            baseVersion: number;
            actor: "student" | "pau";
            ops: Parameters<typeof applyDocumentPatch>[0]["ops"];
            opIds?: string[];
          };
          patchCalls.push({ ops: parsed.ops });
          const next = applyDocumentPatch({
            current: serverDoc,
            revisions: [],
            baseVersion: serverDoc.version,
            actor: parsed.actor ?? "student",
            ops: parsed.ops,
            opIds: parsed.opIds,
          });
          if (next.ok) serverDoc = next.document;
          return new Response(JSON.stringify({ ok: true, document: serverDoc, version: serverDoc.version }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        getDocCalls.push(url);
        return new Response(JSON.stringify({ ok: true, document: serverDoc }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/flow-checks/open")) {
        return new Response(
          JSON.stringify({
            ok: true,
            phase: "flag",
            flag: {
              id: "f1",
              type: "transition",
              reason: "Add a bridge.",
              sectionKey: "intro",
              sectionTitle: "Introduction",
              context: { current: "Quiet mornings help remote writers finish deeper work." },
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }),
  );

  return {
    getDoc: () => serverDoc,
    setServerDoc: (next: SharedPaperDocument) => {
      serverDoc = next;
    },
    patchCalls,
    coachAnswerCalls,
    getDocCalls,
  };
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  resetSharedDocumentStoreForTests();
  resetFloatingSkeletonSeenForTests();
  desktopMatch = true;
  scrollYValue = 0;
  scrollToCalls.length = 0;
  mockInnerHeight = 844;
  mockViewportHeight = 844;
  mockViewportOffsetTop = 0;
  viewportListeners.clear();
  document.documentElement.style.removeProperty("--rw-dock-h");
  installViewportGlobals();
});

afterEach(() => {
  unmount();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Phase 3a Floating Skeleton (p52 SKELETON 1-4, SILENCE 1, D1-D3, R-A, R-B)", () => {
  it("SKELETON 1 + D3: neutral before outline -> opens empty paper with hint (no Add-section) -> new with yellow dot on Pau outline -> calm after viewing; student edits never light dot", async () => {
    // Pure state checks
    const emptyDoc = createEmptySharedDocument(PAPER_ID);
    expect(deriveSkeletonOutlineExists({ sharedDoc: emptyDoc })).toBe(false);
    expect(
      resolveControlVisualState({
        hasOutline: false,
        isOpen: false,
        currentSignature: skeletonContentSignature(emptyDoc),
        lastSeenSignature: "",
        lastUpdatedBy: "student",
      }),
    ).toBe("neutral");

    const pauDoc = buildOutlinedDoc({
      bodyProse: "Quiet mornings help remote writers finish deeper work in February.",
      pauNoteAfterDraft: "Connect quiet mornings to deep focus.",
    });
    expect(deriveSkeletonOutlineExists({ sharedDoc: pauDoc })).toBe(true);
    const pauSig = skeletonContentSignature(pauDoc);
    expect(
      resolveControlVisualState({
        hasOutline: true,
        isOpen: false,
        currentSignature: pauSig,
        lastSeenSignature: "",
        lastUpdatedBy: "pau",
      }),
    ).toBe("new");
    expect(
      resolveControlVisualState({
        hasOutline: true,
        isOpen: false,
        currentSignature: pauSig,
        lastSeenSignature: pauSig,
        lastUpdatedBy: "pau",
      }),
    ).toBe("calm");

    // Mounted component lifecycle: starts Neutral (0 sections)
    const net = stubServerDocument(emptyDoc);
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(createElement(SkeletonDock, { paperId: PAPER_ID, stage: 1, paperStage: 1, surface: "workspace" }));
    });
    await flush();

    const neutralBtn = host.querySelector<HTMLButtonElement>("[data-skeleton-floating-control]");
    expect(neutralBtn).not.toBeNull();
    expect(neutralBtn!.getAttribute("data-skeleton-control-state")).toBe("neutral");
    expect(neutralBtn!.className).toContain("border-dashed");
    expect(neutralBtn!.querySelector("[data-skeleton-new-dot]")).toBeNull();

    // D3: clicking Neutral opens empty paper with hint and NO Add-section button
    await act(async () => neutralBtn!.click());
    await flush();
    const emptyPanel = host.querySelector("[data-skeleton-desktop-panel]");
    expect(emptyPanel).not.toBeNull();
    expect(emptyPanel!.textContent).toContain(EMPTY_SKELETON_HINT);
    expect(emptyPanel!.querySelector("[data-skeleton-add-section]")).toBeNull();
    expect(emptyPanel!.textContent).not.toMatch(/\bAdd section\b/i);

    // Close empty panel
    await act(async () => emptyPanel!.querySelector<HTMLButtonElement>("[data-skeleton-close]")!.click());
    await flush();

    // Pau adds outline while closed -> control flips to "new" (dark + yellow dot)
    net.setServerDoc(pauDoc);
    await act(async () => {
      await refreshSharedDocument(PAPER_ID);
    });
    await flush();

    const newBtn = host.querySelector<HTMLButtonElement>("[data-skeleton-floating-control]");
    expect(newBtn!.getAttribute("data-skeleton-control-state")).toBe("new");
    expect(newBtn!.querySelector("[data-skeleton-new-dot]")).not.toBeNull();

    // Opening then closing transitions to "calm" (no dot)
    await act(async () => newBtn!.click());
    await flush();
    // Control hides while desktop panel is open
    expect(host.querySelector("[data-skeleton-floating-control]")).toBeNull();
    await act(async () => host!.querySelector<HTMLButtonElement>("[data-skeleton-close]")!.click());
    await flush();

    const calmBtn = host.querySelector<HTMLButtonElement>("[data-skeleton-floating-control]");
    expect(calmBtn!.getAttribute("data-skeleton-control-state")).toBe("calm");
    expect(calmBtn!.querySelector("[data-skeleton-new-dot]")).toBeNull();

    // Student edits a sentence -> yellow dot NEVER lights on close
    await act(async () => calmBtn!.click());
    await flush();
    const sentBtn = host.querySelector<HTMLButtonElement>('[data-skeleton-section="intro"] [data-skeleton-sentence="0"]')!;
    await act(async () => sentBtn.click());
    const inlineInput = host.querySelector<HTMLTextAreaElement>("[data-skeleton-inline-input]")!;
    await act(async () => setTextarea(inlineInput, "Quiet mornings help remote writers finish deeper work in February. (qa)"));
    await act(async () => inlineInput.blur());
    await flush();
    await act(async () => host!.querySelector<HTMLButtonElement>("[data-skeleton-close]")!.click());
    await flush();

    const afterStudentEditBtn = host.querySelector<HTMLButtonElement>("[data-skeleton-floating-control]");
    expect(afterStudentEditBtn!.getAttribute("data-skeleton-control-state")).toBe("calm");
    expect(afterStudentEditBtn!.querySelector("[data-skeleton-new-dot]")).toBeNull();
  });

  it("SKELETON 2, 3, 4 + R-A: desktop side-by-side split (45%/55%), single X, chat stays mounted and unsent composer text survives, zero wide fixed-px classes in chat column", async () => {
    desktopMatch = true;
    const pauDoc = buildOutlinedDoc({
      bodyProse: "Quiet mornings help remote writers finish deeper work in February.",
      pauNoteAfterDraft: "Connect quiet mornings to deep focus.",
    });
    stubServerDocument(pauDoc);

    const paper = {
      id: PAPER_ID,
      title: "Remote Work and Focus",
      course: "ENG 101",
      due_date: null,
      assignment_prompt: "Argue how remote work changes deep focus.",
      required_length: "1,000 words",
      citation_style: "APA 7",
      is_free_paper: true,
      funded_by: null,
      audio_unlocked: false,
      current_stage: 1,
      stage_progress: [],
      resume: null,
    };

    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(
        createElement(PaperChatBridge, {
          paperId: PAPER_ID,
          demoMode: false,
          initialPaper: { ...paper, current_stage: 5, resume: { stage: 5, screen: "flow_checks" } },
          laterStep: "flow_checks",
        }),
      );
    });
    await flush();

    // Type unsent text into chat composer textarea before opening Skeleton
    const composer = host.querySelector<HTMLTextAreaElement>("textarea");
    expect(composer).not.toBeNull();
    await act(async () => setTextarea(composer!, "Unsent draft thought that must survive"));
    expect(composer!.value).toBe("Unsent draft thought that must survive");

    // Open desktop side-by-side Skeleton
    const control = host.querySelector<HTMLButtonElement>("[data-skeleton-floating-control]")!;
    expect(control.getAttribute("data-skeleton-control-variant")).toBe("desktop-tab");
    expect(control.className).toContain("top-1/2");
    expect(control.className).toContain("right-0");
    await act(async () => control.click());
    await flush();

    // Control hides while open; panel opens inline beside chat (not portaled dialog)
    expect(host.querySelector("[data-skeleton-floating-control]")).toBeNull();
    const chatCol = host.querySelector<HTMLElement>("[data-chat-column]")!;
    const desktopPanel = host.querySelector<HTMLElement>("[data-skeleton-desktop-panel]")!;
    expect(chatCol).not.toBeNull();
    expect(desktopPanel).not.toBeNull();
    expect(chatCol.inert).not.toBe(true);

    // R-A structural classes: min-w-0 + lg:w-[45%] on chat column, lg:w-[55%] on panel, no desktop fixed inset-x-0 composer
    expect(chatCol.className).toContain("min-w-0");
    expect(chatCol.className).toContain("lg:w-[45%]");
    expect(desktopPanel.className).toContain("lg:w-[55%]");
    const fixedChatChildren = Array.from(chatCol.querySelectorAll<HTMLElement>("*")).filter(
      (el) => el.className.includes("fixed") && el.className.includes("inset-x-0") && !el.className.includes("sm:sticky"),
    );
    expect(fixedChatChildren).toEqual([]);
    const wideMinChildren = Array.from(chatCol.querySelectorAll<HTMLElement>("*")).filter((el) => {
      const m = /(?<![a-z-])min-w-\[(\d+)px\]/.exec(String(el.className));
      return Boolean(m && Number(m[1]) > 400);
    });
    expect(wideMinChildren).toEqual([]);
    const composerDockSrc = readFileSync(join(process.cwd(), "components/stages/stage1/chat-bubbles.tsx"), "utf8");
    expect(composerDockSrc).toContain("sm:sticky sm:inset-x-auto");

    // Header has passive status, 1 close X, zero Save buttons, zero lock wording, zero counters
    expect(desktopPanel.querySelectorAll("[data-skeleton-close]")).toHaveLength(1);
    expect(desktopPanel.querySelector("[data-skeleton-back-to-chat]")).toBeNull();
    expect(desktopPanel.querySelector("[data-skeleton-sync-status]")).not.toBeNull();
    const buttons = Array.from(desktopPanel.querySelectorAll("button")).map((b) => (b.textContent ?? "").trim());
    expect(buttons.some((label) => /^save$/i.test(label))).toBe(false);
    expect(desktopPanel.textContent).not.toMatch(/\block(?:ed|ing)?\b/i);
    expect(desktopPanel.textContent).not.toMatch(/Section \d+ of \d+/i);
    expect(desktopPanel.textContent).not.toContain("Needs attention");

    // Same composer element stayed mounted with unsent text intact
    const composerWhileOpen = host.querySelector<HTMLTextAreaElement>("[data-chat-column] textarea");
    expect(composerWhileOpen).toBe(composer);
    expect(composerWhileOpen!.value).toBe("Unsent draft thought that must survive");

    // Close panel -> unsent text still survives
    await act(async () => desktopPanel.querySelector<HTMLButtonElement>("[data-skeleton-close]")!.click());
    await flush();
    expect(host.querySelector("[data-skeleton-desktop-panel]")).toBeNull();
    expect(host.querySelector<HTMLTextAreaElement>("[data-chat-column] textarea")).toBe(composer);
    expect(composer!.value).toBe("Unsent draft thought that must survive");

    // R-A CSS-level source scan: no fixed min-w-[Npx] or w-[Npx] > 440px in chat column components
    const chatSources = [
      "components/stages/stage1/chat-bubbles.tsx",
      "components/stages/flow-checks/flow-checks-stage.tsx",
      "components/stages/loop/coaching-loop.tsx",
      "components/stages/stage1/assignment-intake.tsx",
      "components/papers/paper-chat-bridge.tsx",
    ];
    const widthRe = /(?<![a-z-])(?:min-w|w)-\[(\d+)px\]/g;
    const violations: string[] = [];
    for (const rel of chatSources) {
      const src = readFileSync(join(process.cwd(), rel), "utf8");
      for (const match of src.matchAll(widthRe)) {
        const px = Number(match[1]);
        if (px > 440) violations.push(`${rel}: ${match[0]}`);
      }
    }
    expect(violations).toEqual([]);
  });

  it("SKELETON 2, 3, 4 + R-B: phone full-screen sheet has exactly one < Chat control, preserves scrollY + unsent text, pill clears composer/FlowChecks and hides on large keyboard", async () => {
    desktopMatch = false;
    scrollYValue = 312;
    stubServerDocument(
      buildOutlinedDoc({
        bodyProse: "Quiet mornings help remote writers finish deeper work in February.",
      }),
    );

    const paper = {
      id: PAPER_ID,
      title: "Remote Work and Focus",
      course: "ENG 101",
      due_date: null,
      assignment_prompt: "Argue how remote work changes deep focus.",
      required_length: "1,000 words",
      citation_style: "APA 7",
      is_free_paper: true,
      funded_by: null,
      audio_unlocked: false,
      current_stage: 5,
      stage_progress: [],
      resume: { stage: 5, screen: "flow_checks" },
    };

    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(
        createElement(PaperChatBridge, {
          paperId: PAPER_ID,
          demoMode: false,
          initialPaper: paper,
          laterStep: "flow_checks",
        }),
      );
    });
    await flush();

    // R-B: with FlowChecksStage mounted (--rw-dock-h unset), phone pill uses var(--rw-dock-h, 88px) + lift + 12px
    const pill = document.querySelector<HTMLButtonElement>("[data-skeleton-floating-control]")!;
    expect(pill).not.toBeNull();
    expect(pill.getAttribute("data-skeleton-control-variant")).toBe("phone-pill");
    expect(pill.style.bottom).toContain("var(--rw-dock-h, 88px)");
    expect(pill.style.bottom).toContain("12px");

    // R-B: when keyboard lift is moderate (viewport >= 60%), pill lifts above keyboard
    mockInnerHeight = 844;
    mockViewportHeight = 560; // ~66% of 844 -> lift = 284px, still visible
    await act(async () => emitViewportChange());
    expect(document.querySelector<HTMLButtonElement>("[data-skeleton-floating-control]")!.style.bottom).toContain("284px");

    // R-B: when keyboard covers > 40% (visualViewport height < 60% of layout height), pill hides
    mockViewportHeight = 460; // ~54.5% of 844 -> hidden
    await act(async () => emitViewportChange());
    expect(document.querySelector("[data-skeleton-floating-control]")).toBeNull();

    // Keyboard closes -> pill returns
    mockViewportHeight = 844;
    await act(async () => emitViewportChange());
    const pillBack = document.querySelector<HTMLButtonElement>("[data-skeleton-floating-control]")!;
    expect(pillBack).not.toBeNull();

    // Type unsent text into FlowChecks Ask textarea before opening phone sheet
    const askBox = host.querySelector<HTMLTextAreaElement>("[data-flow-panel-reply]");
    expect(askBox).not.toBeNull();
    await act(async () => setTextarea(askBox!, "Unsent phone ask text"));

    // Tap pill -> full-screen sheet opens with EXACTLY ONE control back ("< Chat", zero second X)
    await act(async () => pillBack.click());
    await flush();

    const phoneSheet = document.querySelector<HTMLElement>("[data-skeleton-phone-sheet]")!;
    expect(phoneSheet).not.toBeNull();
    expect(phoneSheet.getAttribute("role")).toBe("dialog");
    expect(phoneSheet.getAttribute("aria-modal")).toBe("true");
    const backBtn = phoneSheet.querySelector<HTMLButtonElement>("[data-skeleton-back-to-chat]")!;
    expect(backBtn).not.toBeNull();
    expect(backBtn.textContent?.replace(/\s+/g, " ").trim()).toBe("< Chat");
    expect(phoneSheet.querySelector("[data-skeleton-close]")).toBeNull();
    expect(phoneSheet.querySelector("[data-skeleton-dismiss]")).toBeNull();

    // Tap < Chat -> closes sheet, restores exact scrollY, chat never unmounted so unsent text survives
    await act(async () => backBtn.click());
    await flush();
    expect(document.querySelector("[data-skeleton-phone-sheet]")).toBeNull();
    expect(scrollToCalls.some((c) => c.top === 312)).toBe(true);
    expect(host.querySelector<HTMLTextAreaElement>("[data-flow-panel-reply]")).toBe(askBox);
    expect(askBox!.value).toBe("Unsent phone ask text");
  });

  it("SILENCE 1 + sync + reload: inline sentence edit preserves exact punctuation with zero /coach/answer calls, hides addressed notes, refreshes server edits on open, and survives reload", async () => {
    desktopMatch = true;
    const net = stubServerDocument(
      buildOutlinedDoc({
        bodyProse: "Quiet mornings help remote writers finish deeper work in February.",
      }),
    );

    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(createElement(SkeletonDock, { paperId: PAPER_ID, stage: 2, paperStage: 2, surface: "workspace" }));
    });
    await flush();

    // Open desktop panel -> fetches fresh doc, hides addressed note, shows unaddressed note
    await act(async () => host!.querySelector<HTMLButtonElement>("[data-skeleton-floating-control]")!.click());
    await flush();

    const panel = host.querySelector<HTMLElement>("[data-skeleton-desktop-panel]")!;
    expect(panel.textContent).toContain("Show why quiet mornings raise output.");
    expect(panel.textContent).not.toContain("Retired idea already drafted.");

    // Inline sentence edit preserving exact punctuation: "...February. (qa)"
    const sentBtn = panel.querySelector<HTMLButtonElement>('[data-skeleton-section="intro"] [data-skeleton-sentence="0"]')!;
    await act(async () => sentBtn.click());
    const editor = panel.querySelector<HTMLTextAreaElement>("[data-skeleton-inline-input]")!;
    const exactText = "Quiet mornings help remote writers finish deeper work in February. (qa)";
    await act(async () => setTextarea(editor, exactText));
    await act(async () => editor.blur());
    await flush(50);

    // Zero /coach/answer calls (SILENCE 1), exact punctuation persisted via PATCH /document
    expect(net.coachAnswerCalls).toEqual([]);
    expect(net.patchCalls.length).toBeGreaterThanOrEqual(1);
    expect(net.getDoc().sections[0]!.prose).toBe(exactText);
    expect(net.getDoc().sections[0]!.sentences[0]!.text).toBe(exactText);

    // Close panel, simulate a server-side update from chat/FlowChecks, then reopen -> refreshSharedDocument shows it
    await act(async () => panel.querySelector<HTMLButtonElement>("[data-skeleton-close]")!.click());
    await flush();
    const serverUpdated = buildOutlinedDoc({
      bodyProse: "Server updated sentence after Flow Checks fix.",
    });
    net.setServerDoc(serverUpdated);
    const getCountBefore = net.getDocCalls.length;
    await act(async () => host!.querySelector<HTMLButtonElement>("[data-skeleton-floating-control]")!.click());
    await flush();
    expect(net.getDocCalls.length).toBeGreaterThan(getCountBefore);
    expect(host.querySelector("[data-skeleton-desktop-panel]")!.textContent).toContain(
      "Server updated sentence after Flow Checks fix.",
    );

    // Reload: unmount, clear in-memory store, remount -> recovers state cleanly
    unmount();
    resetSharedDocumentStoreForTests();
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(createElement(SkeletonDock, { paperId: PAPER_ID, stage: 2, paperStage: 2, surface: "workspace" }));
    });
    await flush();
    await act(async () => host!.querySelector<HTMLButtonElement>("[data-skeleton-floating-control]")!.click());
    await flush();
    expect(host.querySelector("[data-skeleton-desktop-panel]")!.textContent).toContain(
      "Server updated sentence after Flow Checks fix.",
    );
  });
});
