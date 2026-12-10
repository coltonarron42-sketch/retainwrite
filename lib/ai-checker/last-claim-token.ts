import { AI_CHECKER_LAST_CLAIM_TOKEN_STORAGE_KEY } from "@/lib/ai-checker/copy";

function storage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function rememberAiCheckerLastClaimToken(claimToken: string): void {
  const token = claimToken.trim();
  if (!token) return;
  storage()?.setItem(AI_CHECKER_LAST_CLAIM_TOKEN_STORAGE_KEY, token);
}

export function readAiCheckerLastClaimToken(): string | null {
  const raw = storage()?.getItem(AI_CHECKER_LAST_CLAIM_TOKEN_STORAGE_KEY)?.trim();
  return raw || null;
}