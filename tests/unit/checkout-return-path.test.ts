import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseCheckoutCancelPath, parseCheckoutReturnPath } from "@/lib/billing/checkout-return-path";

describe("checkout return path", () => {
  it("allows the AI checker claim return path", () => {
    expect(parseCheckoutReturnPath("/ai-checker/claim")).toBe("/ai-checker/claim");
  });

  it("preserves internal cancel paths outside the success allowlist", () => {
    expect(parseCheckoutCancelPath("/app/checkout")).toBe("/app/checkout");
    expect(parseCheckoutReturnPath("/app/checkout")).toBeNull();
    const checkout = readFileSync("app/api/checkout/route.ts", "utf8");
    expect(checkout).toContain("parseCheckoutCancelPath(body.cancelPath)");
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
    expect(readFileSync("components/billing/billing-success-continue.tsx", "utf8")).not.toContain(
      "AI_CHECKER_PENDING_CLAIM_STORAGE_KEY",
    );
    expect(readFileSync("components/ai-checker/ai-checker-claim-client.tsx", "utf8")).toContain(
      "AI_CHECKER_CLAIM_402_MAX_ATTEMPTS",
    );
  });
});