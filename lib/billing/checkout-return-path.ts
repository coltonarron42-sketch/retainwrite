/** Internal post-checkout destinations (no open redirects). */
export const CHECKOUT_RETURN_ALLOWLIST = [
  "/ai-checker/claim",
  "/app/papers/new",
  "/app",
] as const;

export type CheckoutReturnPath = (typeof CHECKOUT_RETURN_ALLOWLIST)[number];

function isSafeInternalPath(raw: string): boolean {
  const trimmed = raw.trim();
  return trimmed.startsWith("/") && !trimmed.startsWith("//") && !trimmed.includes("\\");
}

/** Stripe cancel_url: any same-origin path (not an open redirect). */
export function parseCheckoutCancelPath(raw: string | undefined | null): string {
  if (!raw || typeof raw !== "string") return "/pricing";
  const trimmed = raw.trim();
  if (!isSafeInternalPath(trimmed)) return "/pricing";
  return trimmed;
}

export function parseCheckoutReturnPath(raw: string | undefined | null): CheckoutReturnPath | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!isSafeInternalPath(trimmed)) return null;
  if (!(CHECKOUT_RETURN_ALLOWLIST as readonly string[]).includes(trimmed)) return null;
  return trimmed as CheckoutReturnPath;
}