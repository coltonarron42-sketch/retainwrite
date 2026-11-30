/**
 * The slim “Stage n of 6” lock bar (and STAGE n · NAME eyebrow) is the
 * legacy six-stage path. t268u north-star papers do not show it. Demo mode
 * and older non-north-star papers keep it. SOP: coaching only.
 */

export function showLegacyStageBar(input: { demoMode?: boolean; northstar?: boolean | null }): boolean {
  if (input.demoMode) return true;
  // Explicit legacy papers keep the bar. Unset on an account paper is the
  // t268u path (the flag is written on first read-back), so hide it.
  return input.northstar === false;
}

const LEGACY_STAGE_LABEL = /\bStage\s+[1-6]\s+of\s+6\b|STAGE\s+[1-6]\s*·\s*(INTAKE|STANCE)|Stance \(locked\)|Intake · Stage|Stance · Stage/i;

/** North-star Stage 1 / Stage 2 chrome must not include these lock-bar labels. */
export function hasLegacyStageLockLabel(text: string): boolean {
  return LEGACY_STAGE_LABEL.test(text);
}
