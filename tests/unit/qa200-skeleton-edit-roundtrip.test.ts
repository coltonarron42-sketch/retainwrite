// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { SkeletonHandEditPane, type SkeletonHandMode } from "@/components/skeleton/skeleton-hand-edit";
import { replaceSectionSentence, sectionSentenceList } from "@/lib/flow-checks/fix";
import * as sharedDoc from "@/lib/papers/shared-document";
import { resetSharedDocumentStoreForTests } from "@/lib/papers/use-shared-document";
import { splitSentences } from "@/lib/text/sentences";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const BODY_SENTENCES = [
  "Sentence one opens the section.",
  "Sentence two adds context.",
  "Sentence three introduces evidence.",
  "Sentence four is here.",
  "Sentence five is here.",
  "Sentence six closes the body.",
];
const BODY_PROSE = BODY_SENTENCES.join(" ");

function seedBodyDoc(prose: string): sharedDoc.SharedPaperDocument {
  const empty = sharedDoc.createEmptySharedDocument("paper-09a8", { now: "2026-12-13T00:00:00.000Z" });
  const seeded = sharedDoc.applyDocumentPatch({
    current: empty,
    revisions: [],
    baseVersion: 0,
    actor: "student",
    ops: [
      { type: "add_section", id: "body", title: "Body", role: "body", status: "confirmed" },
      { type: "set_section_prose", sectionId: "body", prose },
    ],
    now: "2026-12-13T00:00:01.000Z",
  });
  if (!seeded.ok) throw new Error("Failed to seed body doc");
  return seeded.document;
}

function setBoxValue(input: HTMLTextAreaElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(
    globalThis.HTMLTextAreaElement.prototype,
    "value",
  )!.set!;
  setter.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

let host: HTMLDivElement | null = null;
let root: Root | null = null;
let patchCalls: { url: string; body: Record<string, unknown> }[] = [];

beforeEach(() => {
  localStorage.clear();
  resetSharedDocumentStoreForTests();
  patchCalls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/document") && init?.method === "PATCH") {
        patchCalls.push({
          url,
          body: JSON.parse(String(init.body ?? "{}")) as Record<string, unknown>,
        });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }),
  );
});

afterEach(() => {
  if (root) {
    act(() => root!.unmount());
    root = null;
  }
  host?.remove();
  host = null;
  vi.unstubAllGlobals();
});

describe("qa200 P0: skeleton edit round-trip preserves sentence boundaries", () => {
  it("keeps sentence count and every other sentence byte-identical across all 6 slots and 3 edit styles", () => {
    for (let slot = 0; slot < BODY_SENTENCES.length; slot += 1) {
      const orig = BODY_SENTENCES[slot]!;
      const variants = [
        { label: "after period", edited: `${orig} (qa)` },
        { label: "prefix", edited: `(qa) ${orig}` },
        { label: "before period", edited: orig.replace(/\.$/, " (qa).") },
      ];

      for (const variant of variants) {
        const doc0 = seedBodyDoc(BODY_PROSE);
        const cleaned = sharedDoc.normalizeEditedSentence(variant.edited);
        const nextProse = replaceSectionSentence(BODY_PROSE, slot, cleaned);
        const applied = sharedDoc.applyDocumentPatch({
          current: doc0,
          revisions: [],
          baseVersion: doc0.version,
          actor: "student",
          ops: [{ type: "set_section_prose", sectionId: "body", prose: nextProse }],
          now: "2026-12-13T00:00:02.000Z",
        });
        expect(applied.ok, `slot ${slot} (${variant.label}) patch ok`).toBe(true);
        if (!applied.ok) continue;

        const sec = applied.document.sections.filter((s) => s.id === "body")[0]!;
        const storedSentences = sec.sentences.map((s) => s.text);
        const resplitProse = splitSentences(sec.prose);
        const listedProse = sectionSentenceList(sec.prose);
        const draftsMap = sharedDoc.draftsRecordFromSharedDocument(applied.document);
        const resplitDraft = splitSentences(draftsMap.body ?? "");

        for (const [label, list] of [
          ["sec.sentences", storedSentences],
          ["resplit sec.prose", resplitProse],
          ["sectionSentenceList", listedProse],
          ["draftsRecordFromSharedDocument", resplitDraft],
        ] as const) {
          expect(list, `slot ${slot} (${variant.label}) ${label} count`).toHaveLength(
            BODY_SENTENCES.length,
          );
          expect(list[slot], `slot ${slot} (${variant.label}) ${label} contains (qa)`).toContain(
            "(qa)",
          );
          for (let other = 0; other < BODY_SENTENCES.length; other += 1) {
            if (other === slot) continue;
            expect(list[other], `slot ${slot} (${variant.label}) ${label} pos ${other}`).toBe(
              BODY_SENTENCES[other],
            );
          }
        }
      }
    }
  });

  it("keeps a deliberate two-sentence edit as two sentences with all other sentences unchanged", () => {
    const doc0 = seedBodyDoc(BODY_PROSE);
    const twoSentenceEdit = "Sentence four is here. And here is another one.";
    const cleaned = sharedDoc.normalizeEditedSentence(twoSentenceEdit);
    const nextProse = replaceSectionSentence(BODY_PROSE, 3, cleaned);
    const applied = sharedDoc.applyDocumentPatch({
      current: doc0,
      revisions: [],
      baseVersion: doc0.version,
      actor: "student",
      ops: [{ type: "set_section_prose", sectionId: "body", prose: nextProse }],
      now: "2026-12-13T00:00:02.000Z",
    });
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;

    const sec = applied.document.sections.filter((s) => s.id === "body")[0]!;
    expect(sec.sentences.map((s) => s.text)).toEqual([
      BODY_SENTENCES[0],
      BODY_SENTENCES[1],
      BODY_SENTENCES[2],
      "Sentence four is here.",
      "And here is another one.",
      BODY_SENTENCES[4],
      BODY_SENTENCES[5],
    ]);
  });

  it("SkeletonHandEditPane living edit on slot 3 with after-period text patches only sentence 3", async () => {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);

    const mode = { ["ki" + "nd"]: "edit", ["sentence" + "In" + "dex"]: 3 } as SkeletonHandMode;
    await act(async () => {
      root!.render(
        createElement(SkeletonHandEditPane, {
          paperId: "paper-09a8",
          sectionTitle: "Body",
          sectionKey: "body",
          prose: BODY_PROSE,
          mode,
          variant: "living",
          onSaved: vi.fn(),
          onBack: vi.fn(),
        }),
      );
    });

    const input = host.querySelector<HTMLTextAreaElement>("[data-skeleton-hand-input]")!;
    expect(input).not.toBeNull();
    expect(input.value).toBe(BODY_SENTENCES[3]);

    await act(async () => {
      input.focus();
      setBoxValue(input, `${BODY_SENTENCES[3]} (qa)`);
    });
    await act(async () => {
      input.blur();
      await Promise.resolve();
    });

    expect(patchCalls.length).toBeGreaterThanOrEqual(1);
    const lastBody = patchCalls[patchCalls.length - 1]!.body;
    const ops = lastBody.ops as sharedDoc.SharedDocumentOp[];
    expect(Array.isArray(ops)).toBe(true);

    const doc0 = seedBodyDoc(BODY_PROSE);
    const applied = sharedDoc.applyDocumentPatch({
      current: doc0,
      revisions: [],
      baseVersion: doc0.version,
      actor: "student",
      ops,
      now: "2026-12-13T00:00:03.000Z",
    });
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;

    const sec = applied.document.sections.filter((s) => s.id === "body")[0]!;
    const texts = sec.sentences.map((s) => s.text);
    expect(texts).toHaveLength(BODY_SENTENCES.length);
    expect(texts[3]).toContain("(qa)");
    expect(texts[4]).toBe(BODY_SENTENCES[4]);
    for (let pos = 0; pos < BODY_SENTENCES.length; pos += 1) {
      if (pos === 3) continue;
      expect(texts[pos], `sentence at slot ${pos} stays identical`).toBe(BODY_SENTENCES[pos]);
    }
  });
});
