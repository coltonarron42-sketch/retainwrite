// SOP: coaching only, never generate submission text.
//
// The live probe-submit path (onProbeSave) used to take afterProbe's loopStep
// straight to "search" for body sections, so a logic warning that only ran on
// Yes, lock it in never appeared. These helpers are what that handler calls.

import { afterProbe } from "@/lib/stages/stance-turn";

export type ProbeLogicResult = { result: { tier: "pass" | "moderate" | "strong" } };

export type ProbeSubmitStep = {
  ideas: string[];
  loopStep: "confirm" | "search" | "logic_check" | "probe";
  logicRevealed: boolean;
  showWarning: boolean;
};

/**
 * After the student submits their own-words idea: if the logic check is not a
 * pass, stay on this turn and reveal the two-tier panel. Never skip ahead to
 * numbered leads. A clean pass keeps the usual confirm / search step.
 * An empty or unsure reply stays on the probe. It is not a lock.
 */
export function applyProbeLogic(
  step: { ideas: string[]; loopStep: "confirm" | "search" | "probe" },
  logic: ProbeLogicResult | null,
): ProbeSubmitStep {
  if (step.loopStep === "probe") {
    return { ideas: step.ideas, loopStep: "probe", logicRevealed: false, showWarning: false };
  }
  const tier = logic?.result.tier ?? "pass";
  if (tier !== "pass") {
    return { ideas: step.ideas, loopStep: "logic_check", logicRevealed: true, showWarning: true };
  }
  return { ideas: step.ideas, loopStep: step.loopStep, logicRevealed: false, showWarning: false };
}

/** onProbeSave: afterProbe, then the logic gate, in that order. */
export function probeSubmitTransition(
  section: { ideas: string[]; searchStatus: "required" | "not_needed" },
  idea: string,
  replacing: boolean,
  logic: ProbeLogicResult | null,
): ProbeSubmitStep {
  return applyProbeLogic(afterProbe(section, idea, replacing), logic);
}

/**
 * Continue anyway does not lock and does not replace Yes, lock it in / Not yet.
 * The student goes on to confirm and can still lock or step back.
 */
export function afterContinueAnyway(): { loopStep: "confirm"; continued: true; status: "open"; logicRevealed: true; showWarning: true } {
  return { loopStep: "confirm", continued: true, status: "open", logicRevealed: true, showWarning: true };
}

/**
 * A later moderate check must not replace a red alert already on the section.
 * A new strong result, or a pass, still updates the saved check.
 */
export function keepRedAlert<T extends { result: { tier: string } }>(
  existing: T | null | undefined,
  next: T | null | undefined,
): T | null {
  if (existing?.result.tier === "strong" && next?.result.tier === "moderate") return existing;
  return next ?? null;
}

/** The confirm read-back is not written onto a section that has or had a Logic alert. */
export function withoutAlertReadBack<T extends { who: string; text: string }>(lines: T[], hadAlert: boolean): T[] {
  if (!hadAlert) return lines;
  return lines.filter((line) => line.who !== "pau" || (!line.text.startsWith("Your note:") && !/comfortable moving forward/i.test(line.text)));
}

/** The Pattern 9 card stays up after Continue anyway, while Yes / Not yet are shown (QA #103). */
export function keepLogicWarningCard(section: {
  loopStep?: string;
  continued?: boolean;
  logic?: { result?: { tier?: string } } | null;
}): boolean {
  const tier = section.logic?.result?.tier;
  if (tier !== "moderate" && tier !== "strong") return false;
  if (section.loopStep === "logic_check") return true;
  return section.loopStep === "confirm" && Boolean(section.continued);
}
