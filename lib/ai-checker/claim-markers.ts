export const AI_CHECKER_CLAIM_STAGE_FLAG = "aiCheckerClaim";

export const AI_CHECKER_CLAIM_MARKER_KEY = "server:ai_checker_claim";

export type AiCheckerClaimMarker = {
  v: 1;
  claimToken: string;
  snapshotSource: "ai_checker";
};

export function encodeAiCheckerClaimMarker(claimToken: string): string {
  const record: AiCheckerClaimMarker = { v: 1, claimToken, snapshotSource: "ai_checker" };
  return JSON.stringify(record);
}

export function parseAiCheckerClaimMarker(raw: string | null | undefined): AiCheckerClaimMarker | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as AiCheckerClaimMarker;
    if (parsed?.v !== 1 || parsed.snapshotSource !== "ai_checker" || typeof parsed.claimToken !== "string") {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function loopSessionMarksAiCheckerClaim(raw: string | null | undefined): boolean {
  if (!raw) return false;
  try {
    const parsed = JSON.parse(raw) as { aiCheckerClaim?: boolean };
    return parsed.aiCheckerClaim === true;
  } catch {
    return false;
  }
}