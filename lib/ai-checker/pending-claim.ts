import type { PauGradeSnapshot } from "@/lib/pau-grade/types";
import { AI_CHECKER_PENDING_CLAIM_STORAGE_KEY } from "@/lib/ai-checker/copy";
import { rememberAiCheckerLastClaimToken } from "@/lib/ai-checker/last-claim-token";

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

/** RFC-4122 v4-shaped id when crypto.randomUUID is unavailable. */
export function newAiCheckerClaimToken(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  const bytes = new Uint8Array(16);
  const webCrypto = globalThis.crypto as Crypto | undefined;
  if (webCrypto && typeof webCrypto.getRandomValues === "function") {
    webCrypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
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
  rememberAiCheckerLastClaimToken(claimToken);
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