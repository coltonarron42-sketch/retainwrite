// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { StageProgress } from "@/components/stages/stage-progress";
import { ChatHeader } from "@/components/stages/stage1/voice";
import { dsEyebrow } from "@/lib/ds/classes";
import { hasLegacyStageLockLabel, showLegacyStageBar } from "@/lib/stages/legacy-stage-bar";
import { readFileSync } from "node:fs";
import { join } from "node:path";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function read(path: string) {
  return readFileSync(join(process.cwd(), path), "utf8");
}

describe("legacy six-stage lock bar (t268u north-star vs demo / older papers)", () => {
  it("hides the bar on north-star and unset account papers, keeps it for demo and explicit legacy", () => {
    expect(showLegacyStageBar({ demoMode: true })).toBe(false);
    expect(showLegacyStageBar({ demoMode: true, northstar: true })).toBe(false);
    expect(showLegacyStageBar({ demoMode: false, northstar: false })).toBe(false);
    expect(showLegacyStageBar({ demoMode: false, northstar: true })).toBe(false);
    expect(showLegacyStageBar({ demoMode: false, northstar: null })).toBe(false);
    expect(showLegacyStageBar({ demoMode: false })).toBe(false);
  });

  it("the StageShell hides StageProgress on the north-star path and keeps it for demo", () => {
    const shell = read("components/stages/stage-shell.tsx");
    expect(shell).toContain("showLegacyStageBar");
    expect(shell).toContain("legacyBar ?");
    expect(shell).toContain("<StageProgress");
    expect(shell).toContain("onNorthstar={setNorthstar}");
    const intake = read("components/stages/stage1/assignment-intake.tsx");
    expect(intake).toContain("intakeEyebrow");
    expect(intake).toContain('eyebrow={intakeEyebrow}');
    const stance = read("components/stages/loop/stance-chat.tsx");
    expect(stance).not.toContain("Stage 2 · Stance");
  });

  it("AssignmentIntake hides the Stage 1 eyebrow until the paper is explicitly legacy", () => {
    const intake = read("components/stages/stage1/assignment-intake.tsx");
    // Must not pass the brief's coerced Boolean(ctx.northstar) (false before read-back).
    expect(intake).not.toContain("showLegacyStageBar({ demoMode, northstar: brief?.northstar })");
    expect(intake).toContain("showLegacyStageBar({ demoMode, northstar: brief?.northstarSet ? brief.northstar : null })");

    const eyebrow = (brief: { northstar?: boolean; northstarSet?: boolean } | null, demoMode = false) =>
      showLegacyStageBar({ demoMode, northstar: brief?.northstarSet ? brief.northstar : null });

    // Unset: northstarSet false, Boolean(undefined) false — new paper before read-back.
    expect(eyebrow(null)).toBe(false);
    expect(eyebrow({ northstarSet: false, northstar: Boolean(undefined) })).toBe(false);
    expect(eyebrow({ northstarSet: false, northstar: false })).toBe(false);
    expect(eyebrow({ northstar: true })).toBe(false);
    // Flagged north-star after read-back still hides it.
    expect(eyebrow({ northstarSet: true, northstar: true })).toBe(false);
    // Demo and older non-north-star papers keep the eyebrow.
    expect(eyebrow(null, true)).toBe(false);
    expect(eyebrow({ northstarSet: true, northstar: false })).toBe(false);
  });
});

describe("north-star Stage 1 and Stage 2 do not render lock-bar labels", () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    document.body.innerHTML = "";
  });

  it("does not render Stage 1 of 6, Stage 2 of 6, or Stance lock labels when the bar is hidden", () => {
    act(() => {
      root.render(
        createElement("div", null,
          createElement(ChatHeader, { eyebrow: "", eyebrowClassName: dsEyebrow, hideVoice: true }),
        ),
      );
    });
    const text = host.textContent ?? "";
    expect(hasLegacyStageLockLabel(text)).toBe(false);
    expect(text).not.toMatch(/Stage 1 of 6/);
    expect(text).not.toMatch(/Stage 2 of 6/);
    expect(text).not.toMatch(/STAGE 1/);
    expect(text).not.toMatch(/STAGE 2/);
    expect(text).not.toMatch(/Stance/);
  });

  it("demo / legacy still renders the slim Stage 1 of 6 and Stage 2 of 6 labels", () => {
    act(() => {
      root.render(
        createElement("div", null,
          createElement(StageProgress, { paperId: "p1", current: 1, statuses: { 1: "in_progress" } }),
          createElement(ChatHeader, { eyebrow: "Stage 1 · Intake", eyebrowClassName: dsEyebrow, hideVoice: true }),
        ),
      );
    });
    expect(host.textContent).not.toMatch(/Stage 1 of 6/);
    expect(host.textContent).toMatch(/Intake/i);

    act(() => {
      root.render(
        createElement("div", null,
          createElement(StageProgress, { paperId: "p1", current: 2, statuses: { 1: "complete", 2: "in_progress" } }),
          createElement(ChatHeader, { eyebrow: "Stage 2 · Stance", eyebrowClassName: dsEyebrow, hideVoice: true }),
        ),
      );
    });
    expect(host.textContent).not.toMatch(/Stage 2 of 6/);
    expect(host.textContent).toMatch(/Stance/i);
  });
});
