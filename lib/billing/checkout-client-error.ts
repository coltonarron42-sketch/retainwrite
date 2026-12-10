import Stripe from "stripe";

export const CHECKOUT_UNAVAILABLE_MESSAGE =
  "Checkout isn't available right now. Please try again in a few minutes.";

/** User-safe checkout error; log the raw Stripe message server-side only. */
export function checkoutErrorForClient(err: unknown, log?: (detail: string) => void): string {
  if (err instanceof Stripe.errors.StripeError) {
    log?.(err.message);
    return CHECKOUT_UNAVAILABLE_MESSAGE;
  }
  if (err instanceof Error) {
    if (/^Invalid `/i.test(err.message) || err.message.includes("req_")) {
      log?.(err.message);
      return CHECKOUT_UNAVAILABLE_MESSAGE;
    }
    return err.message;
  }
  return CHECKOUT_UNAVAILABLE_MESSAGE;
}

/** Defensive mapping when an older API still returns a raw Stripe string. */
export function sanitizeCheckoutErrorFromApi(raw: string | undefined | null): string {
  if (!raw?.trim()) return CHECKOUT_UNAVAILABLE_MESSAGE;
  if (raw.includes("req_") || /Invalid line_items/i.test(raw) || /product tax code/i.test(raw)) {
    return CHECKOUT_UNAVAILABLE_MESSAGE;
  }
  return raw;
}