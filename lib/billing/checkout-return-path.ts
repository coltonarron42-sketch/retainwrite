/** Internal post-checkout destinations (no open redirects). */
export const CHECKOUT_RETURN_ALLOWLIST = [
  "/ai-checker/claim",
  "/app/papers/new",
  "/app",
] as const;

export type CheckoutReturnPath = (typeof CHECKOUT_RETURN_ALLOWLIST)[number];

export function parseCheckoutReturnPath(raw: string | undefined | null): CheckoutReturnPath | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) return null;
  if (!(CHECKOUT_RETURN_ALLOWLIST as readonly string[]).includes(trimmed)) return null;
  return trimmed as CheckoutReturnPath;
}