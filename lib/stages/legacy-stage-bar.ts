/**
 * The slim “Stage n of 6” lock bar is not the current product (t301u).
 * Demo papers and older papers use the same open path. SOP: coaching only.
 */

export function showLegacyStageBar(_input: { demoMode?: boolean; northstar?: boolean | null }): boolean {
  return false;
}

const LEGACY_STAGE_LABEL = /\bStage\s+[1-6]\s+of\s+6\b|STAGE\s+[1-6]\s*·\s*(INTAKE|STANCE)|Stance \(locked\)|Intake · Stage|Stance · Stage/i;

/** North-star Stage 1 / Stage 2 chrome must not include these lock-bar labels. */
export function hasLegacyStageLockLabel(text: string): boolean {
  return LEGACY_STAGE_LABEL.test(text);
}
