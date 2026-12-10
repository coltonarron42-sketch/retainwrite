export const AI_CHECKER_CLAIM_STAGE_FLAG = "aiCheckerClaim";

export function loopSessionMarksAiCheckerClaim(raw: string | null | undefined): boolean {
  if (!raw) return false;
  try {
    const parsed = JSON.parse(raw) as { aiCheckerClaim?: boolean };
    return parsed.aiCheckerClaim === true;
  } catch {
    return false;
  }
}