import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseCheckoutReturnPath } from "@/lib/billing/checkout-return-path";

describe("checkout return path", () => {
  it("allows the AI checker claim return path", () => {
    expect(parseCheckoutReturnPath("/ai-checker/claim")).toBe("/ai-checker/claim");
  });

  it("rejects open redirects", () => {
    expect(parseCheckoutReturnPath("//evil.test")).toBeNull();
    expect(parseCheckoutReturnPath("https://evil.test")).toBeNull();
    expect(parseCheckoutReturnPath("/ai-checker/claim\\extra")).toBeNull();
    expect(parseCheckoutReturnPath("/not-allowed")).toBeNull();
  });

  it("threads successReturnPath through live checkout and success UI", () => {
    const checkout = readFileSync("app/api/checkout/route.ts", "utf8");
    expect(checkout).toContain("successReturnPath");
    expect(checkout).toContain('successQuery.set("return", successReturn)');
    expect(readFileSync("components/billing/checkout-options.tsx", "utf8")).toContain("successReturnPath: afterCheckoutPath");
    expect(readFileSync("components/billing/billing-success-continue.tsx", "utf8")).toContain("AI_CHECKER_PENDING_CLAIM_STORAGE_KEY");
  });
});