/**
 * @vitest-environment jsdom
 * QA n=153: the Stage 1 page mounts StageShell, which mounts AssignmentIntake
 * with Begin coaching (short Stage 1). These tests use that same import.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { emptyRequirements } from "@/lib/assignment/schema";
import { StageShell } from "@/components/stages/stage-shell";
import { PauPauConfirm } from "@/components/stages/stage1/pau-pau-confirm";
import { BEGIN_COACHING } from "@/lib/stage1/chat-copy";
import { formattingSourceDropdownTitles } from "@/lib/flow-checks/formatting";
import { clientFormattingSummary } from "@/lib/flow-checks/session-view";
import { coachDisplayTitleForReading } from "@/lib/coaching/citation-coaching";
import { sourceDisplayTitle } from "@/lib/intake/source-check-label";
import { pasteOffers, stage1Log } from "@/lib/coaching/chat-log";
import { summaryCardFacts } from "@/lib/stage1/summary-card";
import { initialStageProgress } from "@/lib/stages/assert";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/app/papers/paper-n153/stage/1",
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({ paperId: "paper-n153", n: "1" }),
}));

const paper = {
  id: "paper-n153",
  title: null,
  course: null,
  due_date: null,
  assignment_prompt: "Discuss placebo ethics.",
  required_length: null,
  citation_style: null,
  is_free_paper: true,
  funded_by: "single" as const,
  audio_unlocked: false,
  current_stage: 1,
  stage_progress: initialStageProgress().map((row) => ({ ...row, data: {} })),
};

function requirements() {
  const req = emptyRequirements();
  req.topic = { value: "Placebo ethics", confidence: 1, source: "student_entered", confirmed: true };
  req.providedReadings = {
    value: [{ title: "are placebo-controlled studies ethical in psychiatric research?", url: "https://example.com/cadesky", origin: "manual" }],
    confidence: 1,
    source: "student_entered",
    confirmed: true,
  };
  return req;
}

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  Element.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, drafts: [], checks: [] }),
      text: async () => "{}",
    })),
  );
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const wait = (ms = 30) => act(() => new Promise((resolve) => setTimeout(resolve, ms)));

describe("QA n=153 real intake render path", () => {
  it("Stage 1 page mounts StageShell, and that shell shows Upload another source on the confirm card", async () => {
    const page = readFileSync("app/app/papers/[paperId]/stage/[n]/page.tsx", "utf8");
    expect(page).toContain('import { StageShell } from "@/components/stages/stage-shell"');
    expect(page).toContain("<StageShell");

    const renderShell = () => {
      act(() => {
        root.render(
          createElement(StageShell, {
            paperId: "paper-n153",
            stage: 1,
            demoMode: false,
            initialPaper: paper,
            initialRequirements: requirements(),
            initialRawText: "Discuss placebo ethics.",
          }),
        );
      });
    };
    renderShell();
    await wait(80);
    expect(host.textContent).toContain("Upload another source");
    expect(host.querySelector("[data-generic-source-upload]")).toBeTruthy();

    act(() => root.unmount());
    root = createRoot(host);
    renderShell();
    await wait(80);
    expect(host.textContent).toContain("Upload another source");
  });

  it("short approvals on the Begin coaching confirm card confirm and do not paste-hold", async () => {
    const onConfirm = vi.fn();
    const sendRef: { current: ((text: string) => Promise<void>) | null } = { current: null };
    act(() => {
      root.render(
        createElement(PauPauConfirm, {
          paperId: "paper-n153",
          requirements: requirements(),
          onChange: () => undefined,
          onConfirm,
          confirmLabel: BEGIN_COACHING,
          onStartOver: () => undefined,
          confirming: false,
          error: null,
          turns: [{ role: "pau", paras: ["In plain words, here's what it's asking."] }],
          onTurns: () => undefined,
          sheetText: "Discuss placebo ethics.",
          sendRef,
        }),
      );
    });
    await wait(0);
    expect(host.textContent).toContain("Upload another source");
    for (const line of ["looks good", "yes", "ok", "correct", "sounds good", "perfect"]) {
      onConfirm.mockClear();
      await act(async () => {
        await sendRef.current?.(line);
      });
      expect(onConfirm).toHaveBeenCalled();
      expect(host.textContent).not.toContain("Paste is in the conversation");
      expect(host.textContent).not.toContain("Paste into the assignment");
    }
  });
});

describe("QA n=153 titles and dropdown", () => {
  it("proper-cases an all-lowercase scholarly title and leaves a host label alone", () => {
    expect(
      sourceDisplayTitle({
        title: "are placebo-controlled studies ethical in psychiatric research?",
        cacheTitle: "Are Placebo-Controlled Studies Ethical in Psychiatric Research?",
        url: "https://example.com/cadesky",
      }),
    ).toBe("Are Placebo-Controlled Studies Ethical in Psychiatric Research?");
    expect(
      coachDisplayTitleForReading(
        { title: "are placebo-controlled studies ethical in psychiatric research?", url: "https://example.com/cadesky" },
        {
          "https://example.com/cadesky": {
            url: "https://example.com/cadesky",
            cacheTitle: "Are Placebo-Controlled Studies Ethical in Psychiatric Research?",
          },
        },
      ),
    ).toBe("Are Placebo-Controlled Studies Ethical in Psychiatric Research?");
    expect(sourceDisplayTitle({ title: "example.com/nope-404-xyz", url: "https://example.com/nope-404-xyz" })).toBe(
      "example.com/nope-404-xyz",
    );
    const facts = summaryCardFacts(
      requirements(),
      "",
      null,
      [
        {
          url: "https://example.com/cadesky",
          status: "readable_full",
          via: "upload",
          charCount: 80,
          cacheTitle: "Are Placebo-Controlled Studies Ethical in Psychiatric Research?",
          checkedAt: "2026-01-01T00:00:00.000Z",
        },
      ],
    );
    expect(facts.sources[0]?.title).toBe("Are Placebo-Controlled Studies Ethical in Psychiatric Research?");
  });

  it("lists only the student's saved sources, not sheet bibliography titles", () => {
    const readings = [
      { title: "Are placebo-controlled studies ethical in psychiatric research?", url: "https://a.test/1", origin: "manual" as const },
      { title: "The ethical use of placebo controls in clinical research: the Declaration of Helsinki.", url: "https://b.test/2", origin: "manual" as const },
      { title: "example.com/nope-404-xyz", url: "https://example.com/nope-404-xyz", origin: "manual" as const },
      { title: "Cruel and unusual treatment", origin: "extracted_title" as const },
      { title: "A Comment on La Vaque and Rossiter", origin: "extracted_title" as const },
    ];
    const titles = formattingSourceDropdownTitles(readings, {
      "https://a.test/1": {
        url: "https://a.test/1",
        cacheTitle: "Are Placebo-Controlled Studies Ethical in Psychiatric Research?",
      },
    });
    expect(titles).toHaveLength(3);
    expect(titles).not.toContain("Cruel and unusual treatment");
    expect(titles).not.toContain("A Comment on La Vaque and Rossiter");
    expect(titles[0]).toBe("Are Placebo-Controlled Studies Ethical in Psychiatric Research?");
    expect(titles[2]).toBe("example.com/nope-404-xyz");
    const summary = clientFormattingSummary({
      v: 1,
      at: 0,
      sectionHashes: {},
      paper: {} as never,
      bibliography: [
        { readingTitle: "Cruel and unusual treatment", line: "x", needsDetails: false },
        ...readings.map((row) => ({ readingTitle: row.title, line: "y", needsDetails: false })),
      ],
      missingDetails: ["Cruel and unusual treatment", "A Comment on La Vaque and Rossiter"],
      insertedCitations: [],
      readingTitles: titles,
      savedReadings: readings,
    });
    expect(summary.readingTitles).toEqual(titles);
  });

  it("does not offer Paste into the assignment for a short confirm", () => {
    const log = stage1Log({
      assignment: "Discuss whether placebo controls are ethical in psychiatric research today.",
      turns: [
        { role: "pau", paras: ["In plain words, here's what it's asking. If anything's off, just tell me."] },
        { role: "student", text: "looks good" },
      ],
    });
    expect(pasteOffers(log, 1).some((offer) => offer.field === "assignment")).toBe(false);
  });
});
