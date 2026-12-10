/** Wait for Stripe webhook credits after returning from checkout. */
export const AI_CHECKER_CLAIM_402_MAX_ATTEMPTS = 5;
export const AI_CHECKER_CLAIM_402_RETRY_MS = 2_500;

export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}