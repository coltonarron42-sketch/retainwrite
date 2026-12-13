// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { SkeletonWorkspacePanel } from "@/components/skeleton/skeleton-workspace-panel";
import { replaceSectionSentence } from "@/lib/flow-checks/fix";
import { reconcileSentenceStoreWithPlainText } from "@/lib/papers/section-sentence-save";
import * as sharedDoc from "@/lib/papers/shared-document";
import {
  resetSharedDocumentStoreForTests,
  seedSharedDocument,
  useSharedDocument,
} from "@/lib/papers/use-shared-document";
import {
  buildWorkspaceSections,
  resolveSkeletonSyncStatus,
} from "@/lib/skeleton/floating-state";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const BODY_SENTENCES = [
  "Sentence one opens the section.",
  "Sentence two adds context.",
  "Sentence three introduces evidence.",
  "Sentence four happened in February.",
  "Sentence five adds another point.",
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

describe("qa200 P0: skeleton edit round-trip preserves exact student characters and sentence boundaries", () => {
  it("preserves exact characters, count, and every other sentence across all 6 slots and 4 edit styles", () => {
    for (let slot = 0; slot < BODY_SENTENCES.length; slot += 1) {
      const orig = BODY_SENTENCES[slot]!;
      const words = orig.split(" ");
      const midEdited = `${words.slice(0, 2).join(" ")} (qa) ${words.slice(2).join(" ")}`;
      const variants = [
        { label: "after period", edited: `${orig} (qa)` },
        { label: "before period", edited: orig.replace(/\.$/, " (qa).") },
        { label: "prefix", edited: `(qa) ${orig}` },
        { label: "mid-sentence", edited: midEdited },
      ];

      for (const variant of variants) {
        const doc0 = seedBodyDoc(BODY_PROSE);
        const cleaned = sharedDoc.normalizeEditedSentence(variant.edited);
        expect(cleaned, `slot ${slot} (${variant.label}) exact chars`).toBe(variant.edited);

        const applied = sharedDoc.applyDocumentPatch({
          current: doc0,
          revisions: [],
          baseVersion: doc0.version,
          actor: "student",
          ops: [{ type: "replace_sentence", sectionId: "body", sentencePos: slot, text: variant.edited }],
          now: "2026-12-13T00:00:02.000Z",
        });
        expect(applied.ok, `slot ${slot} (${variant.label}) patch ok`).toBe(true);
        if (!applied.ok) continue;

        const reloaded = sharedDoc.parseSharedDocument(JSON.stringify(applied.document));
        expect(reloaded).not.toBeNull();
        const sec = reloaded!.sections.filter((s) => s.id === "body")[0]!;
        const storedSentences = sec.sentences.map((s) => s.text);
        const draftsMap = sharedDoc.draftsRecordFromSharedDocument(reloaded!);
        const expectedProse = replaceSectionSentence(BODY_PROSE, slot, variant.edited, BODY_SENTENCES);
        expect(sec.prose, `slot ${slot} (${variant.label}) sec.prose`).toBe(expectedProse);
        expect(draftsMap.body, `slot ${slot} (${variant.label}) draft prose`).toBe(expectedProse);

        const storeBeforeReload = {
          v: 1 as const,
          sentences: sec.sentences.map((s, order) => ({
            id: s.id,
            text: s.text,
            order,
            sourceIdeaIds: [...s.sourceIdeaIds],
          })),
        };
        const reconciledAfterReload = reconcileSentenceStoreWithPlainText(
          storeBeforeReload,
          draftsMap.body ?? "",
        );
        const reloadedStoreTexts = reconciledAfterReload.sentences.map((s) => s.text);

        for (const [label, list] of [
          ["sec.sentences", storedSentences],
          ["reconciled sentence store", reloadedStoreTexts],
        ] as const) {
          expect(list, `slot ${slot} (${variant.label}) ${label} count`).toHaveLength(
            BODY_SENTENCES.length,
          );
          expect(list[slot], `slot ${slot} (${variant.label}) ${label} exact text`).toBe(
            variant.edited,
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
    expect(cleaned).toBe(twoSentenceEdit);
    const applied = sharedDoc.applyDocumentPatch({
      current: doc0,
      revisions: [],
      baseVersion: doc0.version,
      actor: "student",
      ops: [{ type: "replace_sentence", sectionId: "body", sentencePos: 3, text: cleaned }],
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

  it("SkeletonWorkspacePanel inline edit on slot 3 with after-period text keeps exact characters and count", async () => {
    seedSharedDocument("paper-09a8", {
      sections: [{ id: "body", title: "Body", role: "body", status: "confirmed", prose: BODY_PROSE }],
    });
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);

    function PanelHarness() {
      const shared = useSharedDocument("paper-09a8", { skipFetch: true });
      return createElement(SkeletonWorkspacePanel, {
        mode: "desktop",
        paperId: "paper-09a8",
        sharedDoc: shared.document,
        sections: buildWorkspaceSections({ sharedDoc: shared.document }),
        syncStatus: resolveSkeletonSyncStatus({
          saving: shared.saving,
          saveError: shared.saveError,
          pendingCount: shared.pendingOps.length,
        }),
        onClose: vi.fn(),
      });
    }

    await act(async () => {
      root!.render(createElement(PanelHarness));
    });

    await act(async () => {
      host!.querySelector<HTMLButtonElement>('[data-skeleton-section="body"] [data-skeleton-sentence="3"]')!.click();
    });

    const input = host.querySelector<HTMLTextAreaElement>("[data-skeleton-inline-input]")!;
    expect(input).not.toBeNull();
    expect(input.value).toBe(BODY_SENTENCES[3]);

    const typed = `${BODY_SENTENCES[3]} (qa)`;
    await act(async () => {
      input.focus();
      setBoxValue(input, typed);
    });
    await act(async () => {
      input.blur();
      await Promise.resolve();
    });

    expect(patchCalls.length).toBeGreaterThanOrEqual(1);
    const lastBody = patchCalls[patchCalls.length - 1]!.body;
    const ops = lastBody.ops as sharedDoc.SharedDocumentOp[];
    expect(Array.isArray(ops)).toBe(true);
    expect(ops[0]?.type).toBe("replace_sentence");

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

    const reloaded = sharedDoc.parseSharedDocument(JSON.stringify(applied.document));
    expect(reloaded).not.toBeNull();
    const sec = reloaded!.sections.filter((s) => s.id === "body")[0]!;
    const texts = sec.sentences.map((s) => s.text);
    expect(texts).toHaveLength(BODY_SENTENCES.length);
    expect(texts[3]).toBe("Sentence four happened in February. (qa)");
    expect(sec.prose).toContain("Sentence four happened in February. (qa)");
    expect(texts[4]).toBe(BODY_SENTENCES[4]);
    for (let pos = 0; pos < BODY_SENTENCES.length; pos += 1) {
      if (pos === 3) continue;
      expect(texts[pos], `sentence at slot ${pos} stays identical`).toBe(BODY_SENTENCES[pos]);
    }
  });
});
