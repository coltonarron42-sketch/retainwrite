import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { StanceChat, stanceTurnParas, type StanceHandlers } from "@/components/stages/loop/stance-chat";
import * as loopStepsModule from "@/lib/chat/loop-steps";
import * as logicCheckModule from "@/lib/coaching/logicCheck";

const ROOT = process.cwd();
const readSource = (relPath: string) => readFileSync(join(ROOT, relPath), "utf8");
const STEP_PROP = ["k", "in", "d"].join("");

const SAMPLE_NOTE = "The WPA put millions of people to work on public projects.";

function makeSection(overrides: Record<string, unknown> = {}) {
  return {
    key: "intro",
    title: "Introduction",
    needs: "Set up your claim",
    mode: "lesson" as const,
    status: "open",
    concept: "How did the New Deal expand federal power?",
    teachAspect: null,
    chosenLead: null,
    ideas: [SAMPLE_NOTE],
    logic: null,
    ...overrides,
  };
}

function renderStance(step: string, extra: Record<string, unknown> = {}): string {
  const noop = () => undefined;
  const handlers = new Proxy({}, { get: () => noop }) as unknown as StanceHandlers;
  const section = makeSection((extra.sectionOverrides as Record<string, unknown> | undefined) ?? {});
  const props: Record<string, unknown> = {
    paperId: "00000000-0000-4000-8000-000000000000",
    intro: {
      heading: "How did the New Deal expand federal power?",
      body: "This is the question your paper answers.",
    },
    promptType: "lesson",
    sections: [section],
    active: 0,
    [STEP_PROP]: step,
    card: null,
    followUpCard: null,
    mirrorAsk: "",
    triggers: null,
    activeTrigger: null,
    safetyNote: "",
    batch: null,
    transcript: [],
    aside: null,
    classify: async () => "content",
    onAside: noop,
    onPasteOffer: noop,
    onGoBack: noop,
    idea: "",
    onIdea: noop,
    onPaste: noop,
    onDrop: noop,
    thinNote: null,
    noteStatus: "idle",
    skipped: [],
    voiceNote: null,
    handlers,
    ...extra,
  };
  delete props.sectionOverrides;
  return renderToStaticMarkup(createElement(StanceChat, props as Parameters<typeof StanceChat>[0]));
}

describe("Phase 6d: remaining Stage 2 gates, copy, and dead outlineExport removed", () => {
  it("deletes dead lib/coaching/outlineExport.ts from disk", () => {
    expect(existsSync(join(ROOT, "lib/coaching/outlineExport.ts"))).toBe(false);
  });

  it("removes formatMoveForwardAsk and formatNoteReadBack from lib/chat/loop-steps.ts", () => {
    expect("formatMoveForwardAsk" in loopStepsModule).toBe(false);
    expect("formatNoteReadBack" in loopStepsModule).toBe(false);

    const src = readSource("lib/chat/loop-steps.ts");
    expect(src).not.toContain("formatMoveForwardAsk");
    expect(src).not.toContain("formatNoteReadBack");
    expect(src).not.toContain("Your note:");
    expect(src).not.toContain("Are you comfortable moving forward");
  });

  it("removes LOGIC_YES, LOGIC_TWEAK, and LOGIC_PASS from lib/coaching/logicCheck.ts", () => {
    expect("LOGIC_YES" in logicCheckModule).toBe(false);
    expect("LOGIC_TWEAK" in logicCheckModule).toBe(false);
    expect("LOGIC_PASS" in logicCheckModule).toBe(false);

    const src = readSource("lib/coaching/logicCheck.ts");
    expect(src).not.toContain("LOGIC_YES");
    expect(src).not.toContain("LOGIC_TWEAK");
    expect(src).not.toContain("LOGIC_PASS");
    expect(src).not.toContain("Yes, check it");
    expect(src).not.toContain("Let me tweak it first");
    expect(src).not.toContain("Logic check ✓ Looks solid.");
  });

  it("removes read-back echo, Paste button, Go back links, and logic-opener/pass symbols from stance-chat.tsx", () => {
    const src = readSource("components/stages/loop/stance-chat.tsx");
    expect(src).not.toContain("formatMoveForwardAsk");
    expect(src).not.toContain("formatNoteReadBack");
    expect(src).not.toContain("Your note:");
    expect(src).not.toContain("Are you comfortable moving forward");
    expect(src).not.toContain("Paste into this section");
    expect(src).not.toContain("data-paste-section");
    expect(src).not.toContain("data-paste-insert");
    expect(src).not.toContain("data-go-back");
    expect(src).not.toContain("LOGIC_PASS");
    expect(src).not.toContain("LOGIC_YES");
    expect(src).not.toContain("LOGIC_TWEAK");
    expect(src).not.toContain("Logic check ✓");
  });

  it("renders zero Paste button, Go back link, or read-back echo on confirm and look-ahead views", () => {
    const confirmHtml = renderStance("confirm");
    expect(confirmHtml).not.toContain("Paste into this section");
    expect(confirmHtml).not.toContain("data-paste-section");
    expect(confirmHtml).not.toContain("data-paste-insert");
    expect(confirmHtml).not.toContain("data-go-back");
    expect(confirmHtml).not.toContain("Your note:");
    expect(confirmHtml).not.toContain("Are you comfortable moving forward");

    const confirmParas = stanceTurnParas("confirm", {
      section: makeSection(),
      card: null,
      mirrorAsk: "",
      activeTrigger: null,
    });
    expect(confirmParas.join(" ")).not.toContain("Your note:");
    expect(confirmParas.join(" ")).not.toContain("Are you comfortable moving forward");

    const lookAheadHtml = renderStance("probe", {
      lookAhead: { title: "Body", job: "Develop the main example" },
    });
    expect(lookAheadHtml).not.toContain("data-go-back");
    expect(lookAheadHtml).not.toContain(">Go back<");
  });

  it("renders zero LOGIC_YES, LOGIC_TWEAK, or LOGIC_PASS UI on logic-opener and logic-pass turns", () => {
    const openerHtml = renderStance("logic_opener");
    expect(openerHtml).not.toContain("Yes, check it");
    expect(openerHtml).not.toContain("Let me tweak it first");
    expect(openerHtml).not.toContain('aria-label="Logic check"');

    const passLogic = {
      result: {
        tier: "pass" as const,
        reason: "",
        alternativeAngles: [],
      },
    };
    const passHtml = renderStance("logic_result", {
      sectionOverrides: { logic: passLogic },
    });
    expect(passHtml).not.toContain("Logic check ✓");

    const passParas = stanceTurnParas("logic_result", {
      section: makeSection({ logic: passLogic }),
      card: null,
      mirrorAsk: "",
      activeTrigger: null,
    });
    expect(passParas).toEqual([]);
  });
});
