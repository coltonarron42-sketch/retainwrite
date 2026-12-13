// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { SkeletonDock } from "@/components/skeleton/skeleton-dock";
import * as sharedDoc from "@/lib/papers/shared-document";
import { resetSharedDocumentStoreForTests } from "@/lib/papers/use-shared-document";
import { publishSkeleton } from "@/lib/skeleton/live";
import type { PaperSection } from "@/lib/skeleton/sections";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollIntoView = function () {};
globalThis.scrollTo = () => {};

const PAPER_ID = "40104010-3333-4333-8333-401040104010";
const INTRO_SENTENCES = [
  "Opening sentence sets up the topic.",
  "Thesis states the central claim clearly.",
];
const BODY_SENTENCES = [
  "Sentence one opens the body.",
  "Sentence two adds background.",
  "Sentence three tests fluoxetine.",
  "Sentence four notes patient gains.",
  "Sentence five adds a limitation.",
  "Sentence six closes the body.",
];

const SECTIONS: PaperSection[] = [
  {
    id: "intro",
    kicker: null,
    title: "Introduction",
    group: "intro",
    sectionKey: "intro",
    completed: true,
    preview: [],
    notes: ["Intro idea"],
  },
  {
    id: "body",
    kicker: null,
    title: "Body",
    group: "body",
    sectionKey: "body",
    completed: true,
    preview: [],
    notes: ["Body idea"],
  },
];

function seedTwoSectionDoc(): sharedDoc.SharedPaperDocument {
  const empty = sharedDoc.createEmptySharedDocument(PAPER_ID, { now: "2026-12-13T00:00:00.000Z" });
  const seeded = sharedDoc.applyDocumentPatch({
    current: empty,
    revisions: [],
    baseVersion: 0,
    actor: "student",
    ops: [
      { type: "add_section", id: "intro", title: "Introduction", role: "intro", status: "confirmed" },
      { type: "set_section_prose", sectionId: "intro", prose: INTRO_SENTENCES.join(" ") },
      { type: "add_section", id: "body", title: "Body", role: "body", status: "confirmed" },
      { type: "set_section_prose", sectionId: "body", prose: BODY_SENTENCES.join(" ") },
    ],
    now: "2026-12-13T00:00:01.000Z",
  });
  if (!seeded.ok) throw new Error("seed failed");
  return {
    ...seeded.document,
    sections: seeded.document.sections.map((sec) => ({
      ...sec,
      sentences: sec.sentences.map((s, pos) => ({
        ...s,
        id: `${sec.id}-s-${pos}`,
        sourceIdeaIds: [`${sec.id}:idea-${pos}`],
      })),
    })),
  };
}

function bodySection(doc: sharedDoc.SharedPaperDocument) {
  return doc.sections.filter((s) => s.id === "body")[0]!;
}

function introSection(doc: sharedDoc.SharedPaperDocument) {
  return doc.sections.filter((s) => s.id === "intro")[0]!;
}

function setTextareaValue(el: HTMLTextAreaElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
  setter.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

async function flushUi(ms = 40) {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}

let host: HTMLDivElement | null = null;
let root: Root | null = null;

function unmountHost() {
  if (root) {
    act(() => root!.unmount());
    root = null;
  }
  host?.remove();
  host = null;
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  resetSharedDocumentStoreForTests();
  publishSkeleton(PAPER_ID, null);
});

afterEach(() => {
  unmountHost();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("hotfix #401 bug 3: sentence-level inverse undo never duplicates or drops slots", () => {
  it("buildSentenceUndoOps restores edit-mode revisions (including trailing citation) with exact slots and untouched sibling section", () => {
    const buildUndo = (sharedDoc as Record<string, unknown>).buildSentenceUndoOps as
      | ((input: {
          sectionId: string;
          priorSentences: readonly string[];
          currentSentences: readonly string[];
        }) => sharedDoc.SharedDocumentOp[])
      | undefined;
    expect(typeof buildUndo).toBe("function");

    const edits = [
      { slot: 2, text: "Sentence three tests fluoxetine. (Smith, 2020)." },
      { slot: 3, text: "Sentence four notes faster patient gains." },
    ];

    for (const edit of edits) {
      const doc0 = seedTwoSectionDoc();
      const priorTexts = bodySection(doc0).sentences.map((s) => s.text);

      const edited = sharedDoc.applyDocumentPatch({
        current: doc0,
        revisions: [],
        baseVersion: doc0.version,
        actor: "student",
        ops: [{ type: "replace_sentence", sectionId: "body", sentencePos: edit.slot, text: edit.text }],
        now: "2026-12-13T00:00:02.000Z",
      });
      expect(edited.ok).toBe(true);
      if (!edited.ok) continue;

      const currentTexts = bodySection(edited.document).sentences.map((s) => s.text);
      const undoOps = buildUndo!({
        sectionId: "body",
        priorSentences: priorTexts,
        currentSentences: currentTexts,
      });

      expect(undoOps).toEqual([
        {
          type: "replace_sentence",
          sectionId: "body",
          sentencePos: edit.slot,
          text: BODY_SENTENCES[edit.slot],
        },
      ]);
      expect(undoOps.some((op) => op.type === "restore_revision" || op.type === "set_section_prose")).toBe(
        false,
      );

      const undone = sharedDoc.applyDocumentPatch({
        current: edited.document,
        revisions: edited.revisions,
        baseVersion: edited.document.version,
        actor: "student",
        ops: undoOps,
        now: "2026-12-13T00:00:03.000Z",
      });
      expect(undone.ok).toBe(true);
      if (!undone.ok) continue;

      const sec = bodySection(undone.document);
      expect(sec.sentences.map((s) => s.text)).toEqual(BODY_SENTENCES);
      expect(sec.sentences.map((s) => s.id)).toEqual(BODY_SENTENCES.map((_, pos) => `body-s-${pos}`));
      expect(sec.sentences[edit.slot]?.sourceIdeaIds).toEqual([`body:idea-${edit.slot}`]);
      expect(introSection(undone.document).sentences.map((s) => s.text)).toEqual(INTRO_SENTENCES);
    }
  });

  it("buildSentenceUndoOps undoes add-mode inserts at start, middle, and end via delete_sentence", () => {
    const buildUndo = (sharedDoc as Record<string, unknown>).buildSentenceUndoOps as (input: {
      sectionId: string;
      priorSentences: readonly string[];
      currentSentences: readonly string[];
    }) => sharedDoc.SharedDocumentOp[];
    expect(typeof buildUndo).toBe("function");

    for (const insertAt of [0, 3, BODY_SENTENCES.length]) {
      const doc0 = seedTwoSectionDoc();
      const priorTexts = bodySection(doc0).sentences.map((s) => s.text);

      const inserted = sharedDoc.applyDocumentPatch({
        current: doc0,
        revisions: [],
        baseVersion: doc0.version,
        actor: "student",
        ops: [
          {
            type: "insert_sentence",
            sectionId: "body",
            insertAt,
            text: `Inserted sentence at ${insertAt}.`,
          },
        ],
        now: "2026-12-13T00:00:02.000Z",
      });
      expect(inserted.ok).toBe(true);
      if (!inserted.ok) continue;
      expect(bodySection(inserted.document).sentences).toHaveLength(BODY_SENTENCES.length + 1);

      const currentTexts = bodySection(inserted.document).sentences.map((s) => s.text);
      const undoOps = buildUndo({
        sectionId: "body",
        priorSentences: priorTexts,
        currentSentences: currentTexts,
      });

      expect(undoOps).toEqual([{ type: "delete_sentence", sectionId: "body", sentencePos: insertAt }]);

      const undone = sharedDoc.applyDocumentPatch({
        current: inserted.document,
        revisions: inserted.revisions,
        baseVersion: inserted.document.version,
        actor: "student",
        ops: undoOps,
        now: "2026-12-13T00:00:03.000Z",
      });
      expect(undone.ok).toBe(true);
      if (!undone.ok) continue;

      const sec = bodySection(undone.document);
      expect(sec.sentences.map((s) => s.text)).toEqual(BODY_SENTENCES);
      expect(sec.sentences.map((s) => s.id)).toEqual(BODY_SENTENCES.map((_, pos) => `body-s-${pos}`));
      expect(introSection(undone.document).sentences.map((s) => s.text)).toEqual(INTRO_SENTENCES);
    }
  });

  it("buildSentenceUndoOps collapses a multi-sentence split edit back to original slots without duplicating s4 or dropping s5", () => {
    const buildUndo = (sharedDoc as Record<string, unknown>).buildSentenceUndoOps as (input: {
      sectionId: string;
      priorSentences: readonly string[];
      currentSentences: readonly string[];
    }) => sharedDoc.SharedDocumentOp[];
    expect(typeof buildUndo).toBe("function");

    const doc0 = seedTwoSectionDoc();
    const priorTexts = bodySection(doc0).sentences.map((s) => s.text);

    const splitEdit = sharedDoc.applyDocumentPatch({
      current: doc0,
      revisions: [],
      baseVersion: doc0.version,
      actor: "student",
      ops: [
        {
          type: "replace_sentence",
          sectionId: "body",
          sentencePos: 3,
          text: "Sentence four split first half. And second half follows.",
        },
      ],
      now: "2026-12-13T00:00:02.000Z",
    });
    expect(splitEdit.ok).toBe(true);
    if (!splitEdit.ok) return;
    expect(bodySection(splitEdit.document).sentences).toHaveLength(BODY_SENTENCES.length + 1);

    const undoOps = buildUndo({
      sectionId: "body",
      priorSentences: priorTexts,
      currentSentences: bodySection(splitEdit.document).sentences.map((s) => s.text),
    });
    expect(undoOps.every((op) => op.type === "replace_sentence" || op.type === "delete_sentence")).toBe(
      true,
    );

    const undone = sharedDoc.applyDocumentPatch({
      current: splitEdit.document,
      revisions: splitEdit.revisions,
      baseVersion: splitEdit.document.version,
      actor: "student",
      ops: undoOps,
      now: "2026-12-13T00:00:03.000Z",
    });
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(bodySection(undone.document).sentences.map((s) => s.text)).toEqual(BODY_SENTENCES);
  });

  it("Flow Check fix by position followed by Undo keeps exact slots with zero duplicates or dropped slots", () => {
    const buildUndo = (sharedDoc as Record<string, unknown>).buildSentenceUndoOps as (input: {
      sectionId: string;
      priorSentences: readonly string[];
      currentSentences: readonly string[];
    }) => sharedDoc.SharedDocumentOp[];
    expect(typeof buildUndo).toBe("function");

    const doc0 = seedTwoSectionDoc();
    const flowFixText = "Sentence three tests fluoxetine. (Smith, 2020).";

    // Flow Check fixes slot 2
    const afterFlowFix = sharedDoc.applyDocumentPatch({
      current: doc0,
      revisions: [],
      baseVersion: doc0.version,
      actor: "student",
      ops: [{ type: "replace_sentence", sectionId: "body", sentencePos: 2, text: flowFixText }],
      now: "2026-12-13T00:00:02.000Z",
    });
    expect(afterFlowFix.ok).toBe(true);
    if (!afterFlowFix.ok) return;

    // Direct undo of the Flow Check fix restores all 6 slots cleanly
    const undoFlowFixOps = buildUndo({
      sectionId: "body",
      priorSentences: BODY_SENTENCES,
      currentSentences: bodySection(afterFlowFix.document).sentences.map((s) => s.text),
    });
    const undoneFlowFix = sharedDoc.applyDocumentPatch({
      current: afterFlowFix.document,
      revisions: afterFlowFix.revisions,
      baseVersion: afterFlowFix.document.version,
      actor: "student",
      ops: undoFlowFixOps,
      now: "2026-12-13T00:00:03.000Z",
    });
    expect(undoneFlowFix.ok).toBe(true);
    if (!undoneFlowFix.ok) return;
    expect(bodySection(undoneFlowFix.document).sentences.map((s) => s.text)).toEqual(BODY_SENTENCES);

    // Flow Check fix at slot 2 followed by Skeleton edit at slot 3 and Undo of slot 3 preserves slot 2's fix
    const priorBeforeSkeletonEdit = bodySection(afterFlowFix.document).sentences.map((s) => s.text);
    const afterSkeletonEdit = sharedDoc.applyDocumentPatch({
      current: afterFlowFix.document,
      revisions: afterFlowFix.revisions,
      baseVersion: afterFlowFix.document.version,
      actor: "student",
      ops: [{ type: "replace_sentence", sectionId: "body", sentencePos: 3, text: "Edited slot four." }],
      now: "2026-12-13T00:00:04.000Z",
    });
    expect(afterSkeletonEdit.ok).toBe(true);
    if (!afterSkeletonEdit.ok) return;

    const undoSkeletonOps = buildUndo({
      sectionId: "body",
      priorSentences: priorBeforeSkeletonEdit,
      currentSentences: bodySection(afterSkeletonEdit.document).sentences.map((s) => s.text),
    });
    const afterSkeletonUndo = sharedDoc.applyDocumentPatch({
      current: afterSkeletonEdit.document,
      revisions: afterSkeletonEdit.revisions,
      baseVersion: afterSkeletonEdit.document.version,
      actor: "student",
      ops: undoSkeletonOps,
      now: "2026-12-13T00:00:05.000Z",
    });
    expect(afterSkeletonUndo.ok).toBe(true);
    if (!afterSkeletonUndo.ok) return;

    const finalTexts = bodySection(afterSkeletonUndo.document).sentences.map((s) => s.text);
    expect(finalTexts).toEqual([
      BODY_SENTENCES[0],
      BODY_SENTENCES[1],
      flowFixText,
      BODY_SENTENCES[3],
      BODY_SENTENCES[4],
      BODY_SENTENCES[5],
    ]);
    expect(introSection(afterSkeletonUndo.document).sentences.map((s) => s.text)).toEqual(INTRO_SENTENCES);
  });

  it("SkeletonDock Undo dispatches sentence-level ops only (never restore_revision or set_section_prose) for edit and add modes", async () => {
    let serverDoc = seedTwoSectionDoc();
    const sentPatches: sharedDoc.SharedDocumentOp[][] = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("/document") && init?.method === "PATCH") {
          const parsed = JSON.parse(String(init.body ?? "{}")) as {
            baseVersion: number;
            ops: sharedDoc.SharedDocumentOp[];
          };
          sentPatches.push(parsed.ops);
          const applied = sharedDoc.applyDocumentPatch({
            current: serverDoc,
            revisions: [],
            baseVersion: parsed.baseVersion,
            actor: "student",
            ops: parsed.ops,
            now: "2026-12-13T00:01:00.000Z",
          });
          if (applied.ok) {
            serverDoc = applied.document;
            return new Response(JSON.stringify({ ok: true, document: serverDoc, version: serverDoc.version }), {
              status: 200,
            });
          }
          return new Response(JSON.stringify({ ok: false, reason: "rejected" }), { status: 400 });
        }
        if (url.includes("/document")) {
          return new Response(JSON.stringify({ ok: true, document: serverDoc, version: serverDoc.version }), {
            status: 200,
          });
        }
        if (url.includes("/autosave")) {
          return new Response(
            JSON.stringify({
              drafts: [
                { fieldKey: "draft:intro", text: INTRO_SENTENCES.join(" ") },
                { fieldKey: "draft:body", text: BODY_SENTENCES.join(" ") },
              ],
              resume: null,
              session: null,
              sentenceRecords: {},
            }),
            { status: 200 },
          );
        }
        if (url.includes("/skeleton")) {
          return new Response(JSON.stringify({ view: null, building: false }), { status: 200 });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }),
    );

    publishSkeleton(PAPER_ID, {
      view: null,
      words: {},
      rows: SECTIONS,
      drafts: { intro: INTRO_SENTENCES.join(" "), body: BODY_SENTENCES.join(" ") },
      sentenceRecords: {},
    });

    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);

    await act(async () => {
      root!.render(createElement(SkeletonDock, { paperId: PAPER_ID, stage: 2, paperStage: 2 }));
    });
    await flushUi();

    // Open Skeleton -> Body -> slot 2 -> Edit -> type trailing citation -> blur -> click Undo
    await act(async () => {
      host!.querySelector<HTMLButtonElement>("[data-skeleton-open]")!.click();
    });
    await flushUi();
    await act(async () => {
      document.querySelector<HTMLButtonElement>('[data-skeleton-block="body"]')!.click();
    });
    await act(async () => {
      document.querySelector<HTMLButtonElement>('[data-skeleton-sentence="2"]')!.click();
    });
    await act(async () => {
      document.querySelector<HTMLButtonElement>("[data-skeleton-edit-sentence]")!.click();
    });

    const editBox = document.querySelector<HTMLTextAreaElement>("[data-skeleton-hand-input]")!;
    await act(async () => {
      editBox.focus();
      setTextareaValue(editBox, "Sentence three tests fluoxetine. (Smith, 2020).");
    });
    await act(async () => {
      editBox.blur();
    });
    await flushUi();

    const patchesBeforeUndo = sentPatches.length;
    await act(async () => {
      document.querySelector<HTMLButtonElement>("[data-skeleton-undo]")!.click();
    });
    await flushUi();

    const undoPatches = sentPatches.slice(patchesBeforeUndo).flat();
    expect(undoPatches.length).toBeGreaterThan(0);
    expect(undoPatches.every((op) => op.type === "replace_sentence")).toBe(true);
    expect(undoPatches.some((op) => op.type === "restore_revision" || op.type === "set_section_prose")).toBe(
      false,
    );
    expect(bodySection(serverDoc).sentences.map((s) => s.text)).toEqual(BODY_SENTENCES);
    expect(introSection(serverDoc).sentences.map((s) => s.text)).toEqual(INTRO_SENTENCES);

    // Now test Add-mode insert + Undo via delete_sentence
    await act(async () => {
      document.querySelector<HTMLButtonElement>("[data-skeleton-back]")!.click();
    });
    await act(async () => {
      document.querySelector<HTMLButtonElement>("[data-skeleton-back]")!.click();
    });
    await act(async () => {
      document.querySelector<HTMLButtonElement>(`[data-skeleton-add-sentence="${BODY_SENTENCES.length}"]`)!.click();
    });

    const addBox = document.querySelector<HTMLTextAreaElement>("[data-skeleton-hand-input]")!;
    await act(async () => {
      addBox.focus();
      setTextareaValue(addBox, "Brand new inserted sentence.");
    });
    await act(async () => {
      addBox.blur();
    });
    await flushUi();
    expect(bodySection(serverDoc).sentences).toHaveLength(BODY_SENTENCES.length + 1);

    const patchesBeforeAddUndo = sentPatches.length;
    await act(async () => {
      document.querySelector<HTMLButtonElement>("[data-skeleton-undo]")!.click();
    });
    await flushUi();

    const addUndoPatches = sentPatches.slice(patchesBeforeAddUndo).flat();
    expect(addUndoPatches).toEqual([
      { type: "delete_sentence", sectionId: "body", sentencePos: BODY_SENTENCES.length },
    ]);
    expect(bodySection(serverDoc).sentences.map((s) => s.text)).toEqual(BODY_SENTENCES);
    expect(introSection(serverDoc).sentences.map((s) => s.text)).toEqual(INTRO_SENTENCES);
  });
});
