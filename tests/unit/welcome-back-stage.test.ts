import { describe, expect, it } from "vitest";
import {
  isWelcomeLine,
  PAPER_STAGE_WELCOMES,
  READY_PAPER_WELCOME,
  resolvePaperWelcomeStage,
  stageWelcomeLine,
  welcomeBackLine,
  type PaperWelcomeStage,
} from "@/lib/coach/welcome-back";
import { focusFill } from "@/components/stages/loop/stance-chat";

const LOCKED_SECTIONS = [
  { title: "Introduction", status: "confirmed" },
  { title: "Body Paragraph 1", status: "confirmed" },
  { title: "Conclusion", status: "confirmed" },
];

describe("welcome-back copy matches real post-lock paper stage", () => {
  it("resolves ready, drafting, flow checks, formatting, export, and Pau's grade accurately", () => {
    expect(resolvePaperWelcomeStage({ resumeScreen: "ready", hasDraft: false })).toBe("ready");
    expect(resolvePaperWelcomeStage({ resumeScreen: null, hasDraft: false })).toBe("ready");

    expect(resolvePaperWelcomeStage({ resumeScreen: "drafting", hasDraft: true })).toBe("drafting");
    expect(resolvePaperWelcomeStage({ resumeScreen: "ready", emptySection: true })).toBe("drafting");
    expect(resolvePaperWelcomeStage({ resumeScreen: null, hasDraft: true })).toBe("drafting");

    expect(
      resolvePaperWelcomeStage({
        resumeScreen: "flow_checks",
        flowProgressRaw: JSON.stringify({ v: 1, resolved: { f1: "fixed" } }),
        hasDraft: true,
      }),
    ).toBe("flow_checks");

    expect(
      resolvePaperWelcomeStage({
        resumeScreen: "flow_checks",
        flowProgressRaw: JSON.stringify({ v: 1, resolved: { f1: "fixed" }, finalPassDone: true }),
        hasDraft: true,
      }),
    ).toBe("formatting");

    expect(
      resolvePaperWelcomeStage({
        resumeScreen: "flow_checks",
        flowProgressRaw: JSON.stringify({
          v: 1,
          resolved: { f1: "fixed" },
          finalPassDone: true,
          formattingConfirmed: true,
          formattingStage: { style: "APA 7", complete: true },
        }),
        hasDraft: true,
      }),
    ).toBe("export");

    expect(resolvePaperWelcomeStage({ resumeScreen: "pau_grade", hasDraft: true })).toBe("pau_grade");
  });

  it("never says ready on My Papers while the paper is in Flow checks, Formatting, Export, Drafting, or Pau's grade", () => {
    const flowLine = welcomeBackLine(focusFill(LOCKED_SECTIONS, 2, "flow_checks"), 3).line;
    expect(flowLine).not.toMatch(/locked|Stage \d/i);
    expect(flowLine).not.toContain("ready on My Papers");

    const fmtLine = welcomeBackLine(focusFill(LOCKED_SECTIONS, 2, "formatting"), 3).line;
    expect(fmtLine).not.toMatch(/locked|Stage \d/i);
    expect(fmtLine).not.toContain("ready on My Papers");

    const exportLine = welcomeBackLine(focusFill(LOCKED_SECTIONS, 2, "export"), 3).line;
    expect(exportLine).not.toMatch(/locked|Stage \d/i);
    expect(exportLine).not.toContain("ready on My Papers");

    const draftLine = welcomeBackLine(focusFill(LOCKED_SECTIONS, 2, "drafting"), 3).line;
    expect(draftLine).not.toMatch(/locked|Stage \d/i);
    expect(draftLine).not.toContain("ready on My Papers");

    const gradeLine = welcomeBackLine(focusFill(LOCKED_SECTIONS, 2, "pau_grade"), 3).line;
    expect(gradeLine).not.toMatch(/locked|Stage \d/i);
    expect(gradeLine).not.toContain("ready on My Papers");

    const readyLine = welcomeBackLine(focusFill(LOCKED_SECTIONS, 2, "ready"), 3).line;
    expect(readyLine).toBe(READY_PAPER_WELCOME);
  });

  it("registers every post-lock stage welcome line with isWelcomeLine and keeps statements only", () => {
    const stages: PaperWelcomeStage[] = [
      "ready",
      "drafting",
      "flow_checks",
      "formatting",
      "export",
      "pau_grade",
    ];
    for (const stage of stages) {
      const line = stageWelcomeLine(stage);
      expect(line).toBe(PAPER_STAGE_WELCOMES[stage]);
      expect(isWelcomeLine(line)).toBe(true);
      expect(line).not.toMatch(/\?/);
      expect(line).not.toMatch(/up next|is up/i);
    }
  });
});
