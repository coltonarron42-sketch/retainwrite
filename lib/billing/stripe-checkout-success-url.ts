/** Stripe replaces this literal token in success_url — must not be URL-encoded. */
export const STRIPE_CHECKOUT_SESSION_ID_PLACEHOLDER = "{CHECKOUT_SESSION_ID}";

/** Query string for billing success, with an unencoded Stripe session id placeholder. */
export function stripeCheckoutSuccessQuery(successReturn: string | null | undefined): string {
  const parts = [`session_id=${STRIPE_CHECKOUT_SESSION_ID_PLACEHOLDER}`];
  if (successReturn) {
    parts.push(`return=${encodeURIComponent(successReturn)}`);
  }
  return parts.join("&");
}