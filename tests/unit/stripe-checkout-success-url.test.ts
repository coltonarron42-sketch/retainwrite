import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  STRIPE_CHECKOUT_SESSION_ID_PLACEHOLDER,
  stripeCheckoutSuccessQuery,
} from "@/lib/billing/stripe-checkout-success-url";

describe("stripe checkout success_url query", () => {
  it("keeps the literal Stripe session placeholder unencoded", () => {
    const query = stripeCheckoutSuccessQuery(null);
    expect(query).toContain(`session_id=${STRIPE_CHECKOUT_SESSION_ID_PLACEHOLDER}`);
    expect(query).not.toContain("%7B");
    expect(query).not.toContain("%7D");
  });

  it("encodes optional return path only", () => {
    const query = stripeCheckoutSuccessQuery("/ai-checker/claim");
    expect(query).toContain("return=%2Fai-checker%2Fclaim");
    expect(query).toContain(`session_id=${STRIPE_CHECKOUT_SESSION_ID_PLACEHOLDER}`);
  });

  it("checkout route does not URLSearchParams-encode the session placeholder", () => {
    const src = readFileSync("app/api/checkout/route.ts", "utf8");
    expect(src).toContain("stripeCheckoutSuccessQuery");
    expect(src).not.toMatch(/URLSearchParams\(\{[^}]*CHECKOUT_SESSION_ID/);
    expect(src).toContain("getStripeProductTaxCode");
    expect(src).toContain("tax_code");
    expect(src).toContain("Stripe.errors.StripeError");
  });
});