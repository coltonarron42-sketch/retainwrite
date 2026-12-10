import type { PauGradeSnapshot } from "@/lib/pau-grade/types";
import { AI_CHECKER_PENDING_CLAIM_STORAGE_KEY } from "@/lib/ai-checker/copy";

export type AiCheckerPendingClaim = {
  v: 1;
  claimToken: string;
  draftText: string;
  rubricText: string;
  snapshot: PauGradeSnapshot;
  rubricGradeNotice?: string;
};

function storage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function newAiCheckerClaimToken(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `claim_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function writeAiCheckerPendingClaim(payload: Omit<AiCheckerPendingClaim, "v" | "claimToken"> & { claimToken?: string }): AiCheckerPendingClaim {
  const claimToken = payload.claimToken ?? newAiCheckerClaimToken();
  const record: AiCheckerPendingClaim = {
    v: 1,
    claimToken,
    draftText: payload.draftText,
    rubricText: payload.rubricText,
    snapshot: payload.snapshot,
    rubricGradeNotice: payload.rubricGradeNotice,
  };
  const store = storage();
  store?.setItem(AI_CHECKER_PENDING_CLAIM_STORAGE_KEY, JSON.stringify(record));
  return record;
}

export function readAiCheckerPendingClaim(): AiCheckerPendingClaim | null {
  const store = storage();
  const raw = store?.getItem(AI_CHECKER_PENDING_CLAIM_STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as AiCheckerPendingClaim;
    if (parsed?.v !== 1 || typeof parsed.claimToken !== "string" || !parsed.snapshot) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearAiCheckerPendingClaim(): void {
  storage()?.removeItem(AI_CHECKER_PENDING_CLAIM_STORAGE_KEY);
}