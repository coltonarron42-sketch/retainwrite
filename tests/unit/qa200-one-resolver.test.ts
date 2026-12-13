import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { resolvePaperWelcomeStage } from "@/lib/coach/welcome-back";
import { canShowContinueDraft, continueDraftLabel } from "@/lib/drafting/resume-beat";
import { laterStepFor } from "@/lib/papers/resume";
import * as statusMod from "@/lib/papers/status";

const REOPENED_0368_RAW = JSON.stringify({
  v: 1,
  resolved: {
    f1: "skipped",
    f2: "skipped",
    f3: "skipped",
    f4: "skipped",
  },
  finalPassDone: false,
  formattingStage: { complete: true },
  formattingConfirmed: true,
});

const EXPORT_DONE_RAW = JSON.stringify({
  v: 1,
  resolved: {
    f1: "skipped",
    f2: "skipped",
    f3: "skipped",
    f4: "skipped",
  },
  finalPassDone: true,
  formattingStage: { complete: true },
  formattingConfirmed: true,
});

const LEGACY_MISSING_FINAL_PASS_RAW = JSON.stringify({
  v: 1,
  resolved: { f1: "fixed" },
  formattingStage: { complete: true },
  formattingConfirmed: true,
});

const ROLE_PROP = "ki" + "nd";
const SAMPLE_SECTIONS = [
  { key: "body", title: "Body", status: "confirmed", ideas: ["Claim"], [ROLE_PROP]: "body" },
] as unknown as Parameters<typeof continueDraftLabel>[0]["sections"];

describe("qa200 item 3 & 4(b): one resolver for reopened flow checks, button labels, and dead auth helper", () => {
  it("resolves 0368 reopened flow progress (formattingConfirmed true, finalPassDone false) to flow_checks everywhere", () => {
    for (const screen of ["flow_checks", "formatting", "export", "stance", null] as const) {
      expect(
        resolvePaperWelcomeStage({
          resumeScreen: screen,
          flowProgressRaw: REOPENED_0368_RAW,
          hasDraft: true,
        }),
        `welcome stage for screen=${String(screen)}`,
      ).toBe("flow_checks");
    }

    expect(
      laterStepFor({
        currentStage: 2,
        resumeScreen: "flow_checks",
        flowProgressRaw: REOPENED_0368_RAW,
        hasDrafts: true,
      }),
    ).toBe("flow_checks");

    expect(
      statusMod.paperListLaterStatus({
        current_stage: 2,
        resume: { screen: "flow_checks" },
        has_draft: true,
        empty_titles: [],
        flow_progress_raw: REOPENED_0368_RAW,
      }),
    ).toBe("Flow checks");

    const stepHelper = (statusMod as Record<string, unknown>).paperLaterStep as
      | ((paper: Record<string, unknown>) => string | null)
      | undefined;
    expect(typeof stepHelper).toBe("function");
    expect(
      stepHelper!({
        current_stage: 2,
        resume: { screen: "flow_checks" },
        has_draft: true,
        empty_titles: [],
        flow_progress_raw: REOPENED_0368_RAW,
      }),
    ).toBe("flow_checks");
  });

  it("keeps export when finalPassDone is true or absent", () => {
    for (const raw of [EXPORT_DONE_RAW, LEGACY_MISSING_FINAL_PASS_RAW]) {
      expect(
        resolvePaperWelcomeStage({
          resumeScreen: "flow_checks",
          flowProgressRaw: raw,
          hasDraft: true,
        }),
      ).toBe("export");
      expect(
        laterStepFor({
          currentStage: 2,
          resumeScreen: "flow_checks",
          flowProgressRaw: raw,
          hasDrafts: true,
        }),
      ).toBe("export");
      expect(
        statusMod.paperListLaterStatus({
          current_stage: 2,
          resume: { screen: "flow_checks" },
          has_draft: true,
          empty_titles: [],
          flow_progress_raw: raw,
        }),
      ).toBe("Export");
    }
  });

  it("maps continueDraftLabel per laterStep and accepts Formatting/Export in canShowContinueDraft", () => {
    const base = {
      resume: { stage: 2, screen: "flow_checks" },
      sections: SAMPLE_SECTIONS,
      drafts: { body: "Draft text." },
      hasDraftFlag: true,
    };

    expect(
      continueDraftLabel({ ...base, laterStep: "export" } as Parameters<typeof continueDraftLabel>[0]),
    ).toBe("Continue to export");
    expect(
      continueDraftLabel({ ...base, laterStep: "flow_checks" } as Parameters<typeof continueDraftLabel>[0]),
    ).toBe("Continue flow checks");
    expect(
      continueDraftLabel({ ...base, laterStep: "formatting" } as Parameters<typeof continueDraftLabel>[0]),
    ).toBe("Continue formatting");
    expect(
      continueDraftLabel({ ...base, laterStep: "pau_grade" } as Parameters<typeof continueDraftLabel>[0]),
    ).toBe("Continue to Pau's grade");
    expect(continueDraftLabel(base)).toBe("Continue flow checks");

    expect(
      canShowContinueDraft({
        sections: SAMPLE_SECTIONS,
        drafts: { body: "Draft text." },
        listStatus: "Formatting",
      }),
    ).toBe(true);
    expect(
      canShowContinueDraft({
        sections: SAMPLE_SECTIONS,
        drafts: { body: "Draft text." },
        listStatus: "Export",
      }),
    ).toBe(true);
  });

  it("wires app/app/papers/[paperId]/page.tsx to flowProgressRaw and the My Papers resolver, and deletes lib/auth/paper-access.ts", () => {
    const pageSrc = readFileSync(join(process.cwd(), "app/app/papers/[paperId]/page.tsx"), "utf8");
    expect(pageSrc).toContain("flowProgressRaw");
    expect(pageSrc).toContain("paperListLaterStatus");

    expect(existsSync(join(process.cwd(), "lib/auth/paper-access.ts"))).toBe(false);
  });
});
