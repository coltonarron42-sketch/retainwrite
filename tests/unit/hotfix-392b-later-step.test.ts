import { describe, expect, it } from "vitest";
import { resolvePaperWelcomeStage } from "@/lib/coach/welcome-back";
import * as resumeMod from "@/lib/papers/resume";

type LaterStepFn = (input: {
  currentStage?: number | null;
  resumeScreen?: string | null;
  flowProgressRaw?: string | null;
  hasDrafts?: boolean;
  emptySection?: boolean;
}) => string | null;

function getLaterStepHelper(): LaterStepFn {
  const fn = (resumeMod as Record<string, unknown>).laterStepFor as LaterStepFn | undefined;
  expect(typeof fn).toBe("function");
  return fn!;
}

describe("hotfix 392b: laterStepFor matches real post-lock step", () => {
  it("matches resolvePaperWelcomeStage for the 0368 current_stage 2 row (screen stance + drafts + flow_checks row)", () => {
    const laterStepFor = getLaterStepHelper();

    const flowFormattingRaw = JSON.stringify({
      v: 1,
      resolved: { f1: "skipped", f2: "skipped", f3: "skipped" },
      finalPassDone: true,
    });
    const formattingWelcome = resolvePaperWelcomeStage({
      resumeScreen: "stance",
      flowProgressRaw: flowFormattingRaw,
      hasDraft: true,
    });
    expect(formattingWelcome).toBe("formatting");
    expect(
      laterStepFor({
        currentStage: 2,
        resumeScreen: "stance",
        flowProgressRaw: flowFormattingRaw,
        hasDrafts: true,
      }),
    ).toBe(formattingWelcome);

    const flowOnlyRaw = JSON.stringify({
      v: 1,
      resolved: { f1: "skipped", f2: "skipped" },
    });
    const flowWelcome = resolvePaperWelcomeStage({
      resumeScreen: "stance",
      flowProgressRaw: flowOnlyRaw,
      hasDraft: true,
    });
    expect(flowWelcome).toBe("flow_checks");
    expect(
      laterStepFor({
        currentStage: 2,
        resumeScreen: "stance",
        flowProgressRaw: flowOnlyRaw,
        hasDrafts: true,
      }),
    ).toBe(flowWelcome);
  });

  it("matches resolvePaperWelcomeStage for the 09a8 current_stage 2 row (screen flow_checks + drafts + flow_checks row)", () => {
    const laterStepFor = getLaterStepHelper();

    const exportReadyRaw = JSON.stringify({
      v: 1,
      resolved: { f1: "fixed", f2: "skipped" },
      finalPassDone: true,
      formattingConfirmed: true,
      formattingStage: { style: "APA 7", complete: true },
    });
    const exportWelcome = resolvePaperWelcomeStage({
      resumeScreen: "flow_checks",
      flowProgressRaw: exportReadyRaw,
      hasDraft: true,
    });
    expect(exportWelcome).toBe("export");
    expect(
      laterStepFor({
        currentStage: 2,
        resumeScreen: "flow_checks",
        flowProgressRaw: exportReadyRaw,
        hasDrafts: true,
      }),
    ).toBe(exportWelcome);

    const openFlowRaw = JSON.stringify({
      v: 1,
      resolved: { f1: "fixed" },
    });
    const openFlowWelcome = resolvePaperWelcomeStage({
      resumeScreen: "flow_checks",
      flowProgressRaw: openFlowRaw,
      hasDraft: true,
    });
    expect(openFlowWelcome).toBe("flow_checks");
    expect(
      laterStepFor({
        currentStage: 2,
        resumeScreen: "flow_checks",
        flowProgressRaw: openFlowRaw,
        hasDrafts: true,
      }),
    ).toBe(openFlowWelcome);
  });

  it("returns null for a genuine stage-2 paper with no drafts and no flow row", () => {
    const laterStepFor = getLaterStepHelper();

    expect(
      laterStepFor({
        currentStage: 2,
        resumeScreen: "stance",
        flowProgressRaw: null,
        hasDrafts: false,
      }),
    ).toBeNull();
    expect(
      laterStepFor({
        currentStage: 2,
        resumeScreen: "ready",
        flowProgressRaw: null,
        hasDrafts: false,
      }),
    ).toBeNull();
    expect(
      laterStepFor({
        currentStage: 2,
        resumeScreen: null,
        flowProgressRaw: null,
        hasDrafts: false,
      }),
    ).toBeNull();
  });

  it("treats saved drafts, post-lock screens, and current_stage >= 3 as later steps even with stance or ready screen", () => {
    const laterStepFor = getLaterStepHelper();

    expect(
      laterStepFor({
        currentStage: 2,
        resumeScreen: "ready",
        flowProgressRaw: null,
        hasDrafts: true,
      }),
    ).toBe("drafting");
    expect(
      laterStepFor({
        currentStage: 2,
        resumeScreen: "pau_grade",
        flowProgressRaw: null,
        hasDrafts: false,
      }),
    ).toBe("pau_grade");
    expect(
      laterStepFor({
        currentStage: 5,
        resumeScreen: null,
        flowProgressRaw: null,
        hasDrafts: false,
      }),
    ).toBe("drafting");
  });
});
