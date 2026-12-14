import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { StanceChat, type StanceHandlers } from "@/components/stages/loop/stance-chat";
import * as logicCheckModule from "@/lib/coaching/logicCheck";
import * as pauHandoffModule from "@/lib/skeleton/pau-handoff";

const ROOT = process.cwd();
const readSource = (relPath: string) => readFileSync(join(ROOT, relPath), "utf8");
const STEP_PROP = ["k", "in", "d"].join("");

function renderOffTaskStance(): string {
  const noop = () => undefined;
  const handlers = new Proxy({}, { get: () => noop }) as unknown as StanceHandlers;
  const props: Record<string, unknown> = {
    paperId: "00000000-0000-4000-8000-000000000000",
    intro: {
      heading: "How did the New Deal expand federal power?",
      body: "This is the question your paper answers.",
    },
    promptType: "lesson",
    sections: [
      {
        key: "intro",
        title: "Introduction",
        needs: "Set up your claim",
        mode: "lesson",
        status: "open",
        concept: "How did the New Deal expand federal power?",
        teachAspect: null,
        chosenLead: null,
        logic: null,
      },
    ],
    active: 0,
    [STEP_PROP]: "probe",
    card: null,
    followUpCard: null,
    mirrorAsk: "",
    triggers: null,
    activeTrigger: null,
    safetyNote: "",
    batch: null,
    transcript: [],
    aside: {
      k: "intro",
      at: 0,
      paras: ["This doesn't yet speak to what the assignment asks."],
      offTask: true,
    },
    classify: async () => "content",
    onAside: noop,
    idea: "",
    onIdea: noop,
    onPaste: noop,
    onDrop: noop,
    thinNote: null,
    noteStatus: "idle",
    skipped: [],
    voiceNote: null,
    handlers,
  };
  return renderToStaticMarkup(createElement(StanceChat, props as Parameters<typeof StanceChat>[0]));
}

describe("Phase 6c: all three Phase 6 LEGACY_DEBT surfaces cleared", () => {
  it("deletes obsolete skeleton handoff chat, replacement-sentence helper, and their sole test from disk", () => {
    expect(existsSync(join(ROOT, "components/stages/loop/skeleton-pau-handoff-chat.tsx"))).toBe(false);
    expect(existsSync(join(ROOT, "lib/skeleton/replacement-sentence.ts"))).toBe(false);
    expect(existsSync(join(ROOT, "tests/unit/skeleton-pau-handoff.test.ts"))).toBe(false);
  });

  it("trims dead event/hook exports from lib/skeleton/pau-handoff.ts while keeping skeletonHandSectionHref", () => {
    const exportedKeys = Object.keys(pauHandoffModule).sort();
    expect(exportedKeys).toEqual(["skeletonHandSectionHref"]);
    expect(pauHandoffModule.skeletonHandSectionHref("paper-1", "intro", 2)).toBe(
      "/app/papers/paper-1/chat?skeletonSection=intro",
    );
  });

  it("removes 'This looks right', SkeletonPauHandoffChat, and 'Your note:' from coaching-loop.tsx", () => {
    const src = readSource("components/stages/loop/coaching-loop.tsx");
    expect(src).not.toContain("This looks right");
    expect(src).not.toContain("onRoadmapConfirm");
    expect(src).not.toContain("SkeletonPauHandoffChat");
    expect(src).not.toContain("useSkeletonPauHandoff");
    expect(src).not.toContain("Your note:");
  });

  it("removes LOGIC_CONTINUE and 'Continue anyway' from logicCheck.ts, stance-chat.tsx, and drafting-stage.tsx", () => {
    expect("LOGIC_CONTINUE" in logicCheckModule).toBe(false);
    for (const val of Object.values(logicCheckModule)) {
      if (typeof val === "string") {
        expect(val).not.toBe("Continue anyway");
      }
    }

    const logicSrc = readSource("lib/coaching/logicCheck.ts");
    const stanceSrc = readSource("components/stages/loop/stance-chat.tsx");
    const draftSrc = readSource("components/stages/drafting/drafting-stage.tsx");

    expect(logicSrc).not.toContain("LOGIC_CONTINUE");
    expect(logicSrc).not.toContain("Continue anyway");
    expect(stanceSrc).not.toContain("LOGIC_CONTINUE");
    expect(stanceSrc).not.toContain("data-off-task-continue");
    expect(stanceSrc).not.toContain("Continue anyway");
    expect(draftSrc).not.toContain("LOGIC_CONTINUE");
    expect(draftSrc).not.toContain("data-continue-anyway");
    expect(draftSrc).not.toContain("Continue anyway");
  });

  it("renders zero 'Continue anyway' or data-off-task-continue button on an off-task StanceChat aside", () => {
    const html = renderOffTaskStance();
    expect(html).not.toContain("data-off-task-continue");
    expect(html).not.toContain("Continue anyway");
  });

  it("shrinks LEGACY_DEBT in legacy-guard.test.ts from 5 to 2 (Phase 10 Grade/Export only) with zero hits on cleared files", () => {
    const guardSrc = readSource("tests/unit/legacy-guard.test.ts");
    const blockMatch = /const LEGACY_DEBT: Record<string, string\[\]> = \{([\s\S]*?)\};/.exec(guardSrc);
    expect(blockMatch).not.toBeNull();
    const keys = [...(blockMatch?.[1] ?? "").matchAll(/"([^"]+)"\s*:/g)].map((m) => m[1]).sort();
    const phase10 = ["components/papers/export-actions.tsx", "components/stages/chat/pau-grade-report-card.tsx"];
    expect(keys.length).toBeLessThanOrEqual(2);
    expect(keys.every((k) => phase10.includes(k))).toBe(true);
    expect(guardSrc).not.toContain('"components/stages/loop/coaching-loop.tsx"');
    expect(guardSrc).not.toContain('"components/stages/loop/skeleton-pau-handoff-chat.tsx"');
    expect(guardSrc).not.toContain('"lib/coaching/logicCheck.ts"');
  });
});
